// 解鎖通道：只有主機本機、同一個系統帳號連得到（Unix socket，權限 600），不經過網路連接埠與 nginx。
import { createServer, connect } from 'node:net';
import { chmodSync, existsSync, unlinkSync } from 'node:fs';
import { KeyError } from './crypto.mjs';

const isPipe = (p) => p.startsWith('\\\\.\\pipe\\');           // Windows 開發機用具名管道

/** 收到一行金鑰 → 嘗試解鎖 → 回一行 JSON。金鑰不寫入記錄 */
export const listenForUnlock = async (path, keyring) => {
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

export const sendUnlock = (path, key) => new Promise((ok, no) => {
    const c = connect(path); let text = '';
    c.once('connect', () => c.write(`${key}\n`));
    c.on('data', d => { text += d; });
    c.once('error', () => no(new Error('連不到老師端程式，請先確認它正在執行')));
    c.once('close', () => { try { ok(JSON.parse(text)); } catch { no(new Error('老師端程式沒有回應')); } });
});
