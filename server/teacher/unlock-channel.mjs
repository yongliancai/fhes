// 解鎖通道：只有主機本機、同一個系統帳號連得到（Unix socket，權限 600），不經過網路連接埠與 nginx。
import { createServer, connect } from 'node:net';
import { chmodSync, existsSync, lstatSync, realpathSync, unlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { KeyError } from './crypto.mjs';

const isPipe = (p) => p.startsWith('\\\\.\\pipe\\');           // Windows 開發機用具名管道

/**
 * 通道所在的資料夾只能由服務帳號寫入（建議 /run/fhes-teacher，權限 0700）；否則別的帳號可以放一個假的 socket 騙走金鑰。
 * 上層資料夾也要檢查：能改名上層的人就能換掉整個資料夾（/tmp 這種有 sticky bit 的除外）。
 * 回傳解析過符號連結的路徑，之後都用這個路徑。uid、fs 只有測試會換掉。
 */
export const checkUnlockFolder = (path, { uid = process.getuid?.(), lstat = lstatSync, realpath = realpathSync } = {}) => {
    if (isPipe(path) || uid === undefined) return path;
    const folder = realpath(dirname(path)); const own = lstat(folder);
    if (!own.isDirectory() || own.uid !== uid || (own.mode & 0o022)) throw new Error('解鎖通道的資料夾必須屬於目前的系統帳號，而且只有它能寫入（權限 0700）');
    for (let dir = dirname(folder); ; dir = dirname(dir)) {
        const s = lstat(dir);
        if ((s.uid !== 0 && s.uid !== uid) || ((s.mode & 0o022) && !(s.mode & 0o1000))) throw new Error('解鎖通道的上層資料夾可以被其他帳號修改');
        if (dir === dirname(dir)) break;
    }
    return join(folder, basename(path));
};
/** 送出金鑰之前確認：真的是 socket、屬於目前的系統帳號、別人沒有任何權限 */
export const checkUnlockSocket = (path, opts = {}) => {
    const { uid = process.getuid?.(), lstat = lstatSync } = opts;
    const real = checkUnlockFolder(path, opts);
    if (isPipe(path) || uid === undefined) return real;
    let s; try { s = lstat(real); } catch { throw new Error('連不到老師端程式，請先確認它正在執行'); }
    if (!s.isSocket() || s.uid !== uid || (s.mode & 0o077)) throw new Error('解鎖通道的擁有者或權限不對，沒有送出金鑰。請用執行服務的系統帳號操作，並檢查是否有人動過這個檔案');
    return real;
};

/** 收到一行金鑰 → 嘗試解鎖 → 回一行 JSON。金鑰不寫入記錄 */
export const listenForUnlock = async (where, keyring) => {
    const path = checkUnlockFolder(where);
    if (!isPipe(path) && existsSync(path)) {
        const alive = await new Promise(done => { const c = connect(path); c.once('connect', () => { c.destroy(); done(true); }); c.once('error', () => done(false)); });
        if (alive) throw new Error('解鎖通道已被另一個程式使用');
        unlinkSync(path);                                       // 上次沒有正常關閉留下的
    }
    const server = createServer((c) => {
        let text = '';
        c.setTimeout(10_000, () => c.destroy()); c.on('error', () => {});
        c.on('data', (d) => {
            text += d.toString('utf8');
            if (text.length > 256) return c.destroy();
            if (!text.includes('\n')) return;
            let r;
            try { r = { ok: true, ...keyring.unlock(text.split('\n')[0]) }; } catch (e) { r = { ok: false, message: e instanceof KeyError ? e.message : '解鎖失敗' }; }
            text = '';
            c.end(JSON.stringify(r) + '\n');
        });
    });
    const mask = isPipe(path) ? null : process.umask(0o177);    // 建立的瞬間就是 600，沒有空窗
    try { await new Promise((ok, no) => { server.once('error', no); server.listen(path, ok); }); } finally { if (mask !== null) process.umask(mask); }
    if (!isPipe(path)) chmodSync(path, 0o600);
    return server;
};

export const sendUnlock = async (path, key) => {
    const real = checkUnlockSocket(path);
    return new Promise((ok, no) => {
        const c = connect(real); let text = '';
        c.once('connect', () => c.write(`${key}\n`));
        c.on('data', d => { text += d; });
        c.once('error', () => no(new Error('連不到老師端程式，請先確認它正在執行')));
        c.once('close', () => { try { ok(JSON.parse(text)); } catch { no(new Error('老師端程式沒有回應')); } });
    });
};
