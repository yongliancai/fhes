// 老師端主機演練：在「實際要用的機器」上量速度、演練備份還原。只用合成資料與臨時金鑰，不會讀寫任何正式資料。
//   node scripts/teacher-store-drill.mjs [--rows=10000] [--rounds=3]
// 做法：在暫存資料夾開兩個獨立程式（學生端、老師端，只聽 127.0.0.1），結束後全部刪除。
//   1. 上傳合成資料並逐筆核對   2. 30 人同時登入學生端時，量老師同步一筆修改的時間（目標 2 秒內）
//   3. 加密備份 → 還原 → 用同一把金鑰逐筆核對；錯的金鑰必須被拒絕
// 會短暫用滿 CPU，請在放學後執行。全部通過結束代碼 0，否則 1。
import { fork } from 'node:child_process';
import { mkdtempSync, rmSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, cpus, totalmem, freemem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createTestKeys, signJwt, basePayload, TEST_CLIENT_ID, TEACHER_A } from '../tests/helpers/fake-google.mjs';
import { createMemoryLocal } from '../tests/helpers/sheets-emulator.mjs';
import { createHostApi, createHostAdapter, createLoginProof, copyToHost, verifyHost, withoutLocalNames } from '../src/sync/host-adapter.js';
import { createSyncEngine } from '../src/sync/engine.js';
import { SYNC_TABLES } from '../src/sync/schema.js';

const SELF = fileURLToPath(import.meta.url); const PAGE = 'http://localhost:8765'; const STUDENT_PAGE = 'http://localhost:8790';
const STUDENTS = 30; const TARGET_MS = 2000;
const arg = (name, fallback, max) => { const v = Number(process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback); if (!Number.isInteger(v) || v < 1 || v > max) throw new Error(`--${name} 要是 1 到 ${max} 的整數`); return v; };

// ------------------------------------------------------------ 子程式：和正式環境一樣是兩個獨立程序
const runChild = async (role) => {
    const cfg = await new Promise(ok => process.once('message', ok)); let app; let refused = null; let db;
    const common = { clientId: TEST_CLIENT_ID, ipSalt: 'drill-only-salt-not-secret' };
    if (role === 'student') {
        const [{ buildApp }, { openDb }] = await Promise.all([import('../server/src/app.mjs'), import('../server/src/db.mjs')]); db = openDb(cfg.file);
        app = buildApp({ db, jwks: async () => cfg.jwks, config: { ...common, teacherAllow: [TEACHER_A.email], teacherOrigins: [PAGE], studentOrigins: [STUDENT_PAGE], staticRoot: cfg.dir } });
    } else {
        const [{ buildTeacherApp }, { openTeacherDb }, { createKeyring, newKey }] = await Promise.all([import('../server/teacher/app.mjs'), import('../server/teacher/db.mjs'), import('../server/teacher/crypto.mjs')]);
        db = openTeacherDb(cfg.file); const keyring = createKeyring(db);
        if (cfg.tryWrongKey) try { keyring.unlock(newKey()); refused = false; } catch { refused = true; }
        keyring.unlock(cfg.key);
        app = buildTeacherApp({ db, keyring, jwks: async () => cfg.jwks, config: { ...common, origins: [PAGE], allow: [TEACHER_A.email] } });
    }
    await app.listen({ host: '127.0.0.1', port: 0 });
    process.on('message', async (m) => { if (m === 'memory') process.send({ mb: Math.round(process.memoryUsage().rss / 1048576) }); if (m === 'stop') { await app.close(); db.close(); process.exit(0); } });
    process.once('disconnect', () => process.exit(0));          // 主程式中斷時不留下背景程式
    process.send({ base: `http://127.0.0.1:${app.server.address().port}`, refused });
};

const children = new Set();
const start = async (role, cfg, env = {}) => {
    // 不把正式環境的 FHES_* 設定帶進演練
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('FHES_') && k !== 'UV_THREADPOOL_SIZE'));
    const child = fork(SELF, [`--role=${role}`], { env: { ...clean, ...env }, execArgv: [] }); children.add(child);
    const answer = () => new Promise((ok, no) => { const end = (code) => no(new Error(`${role} 程式意外結束（${code}）`)); child.once('exit', end); child.once('message', (m) => { child.off('exit', end); ok(m); }); });
    const ready = answer(); child.send(cfg); const info = await ready;
    return { ...info, memory: async () => { const p = answer(); child.send('memory'); return (await p).mb; }, stop: () => new Promise(ok => { child.once('exit', () => { children.delete(child); ok(); }); child.send('stop'); }) };
};

const buildData = (total) => ({
    classes: [{ id: 'c1', name: '合成班', groupCount: 5, updatedAt: 1, deleted: false }],
    students: Array.from({ length: STUDENTS }, (_, i) => ({ id: `s${i + 1}`, classId: 'c1', seat: i + 1, name: `合成姓名${i + 1}`, group: i % 5 + 1, removed: false })),
    events: Array.from({ length: Math.max(1, total - STUDENTS - 1) }, (_, i) => ({ id: `e${i}`, classId: 'c1', targetType: 'student', targetId: `s${i % STUDENTS + 1}`, kind: 'score', delta: i % 5 + 1, reason: '回答問題', date: '2026-12-01', ts: 1790000000000 + i })),
});

const main = async () => {
    const rows = arg('rows', 10_000, 100_000); const rounds = arg('rounds', 3, 10);
    const { backup, restore } = await import('../server/backup.mjs'); const { newKey } = await import('../server/teacher/crypto.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'fhes-drill-')); chmodSync(dir, 0o700); const results = []; const t0 = Date.now();
    const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}：${detail}`); };
    try {
        console.log(`老師端主機演練（合成資料 ${rows} 筆；${cpus().length} 核心，記憶體 ${Math.round(totalmem() / 1048576)} MB，可用 ${Math.round(freemem() / 1048576)} MB；Node ${process.version}）`);
        const keys = await createTestKeys(); const key = newKey(); const file = join(dir, 'teacher.db'); const studentFile = join(dir, 'student.db');
        const json = async (r) => { const d = await r.json(); if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(d)}`); return d; };
        let host = await start('teacher', { file, key, jwks: keys.jwks });
        const signIn = async (base, deviceId) => { const { verifier, nonce } = await createLoginProof(); const api = createHostApi({ base, fetchFn: (u, o) => fetch(u, { ...o, headers: { ...o.headers, origin: PAGE } }) }); await api.connect({ credential: await signJwt(keys.good.privateKey, basePayload({ nonce })), verifier, deviceId }); return api; };

        // ---- 1. 上傳與逐筆核對
        const raw = createMemoryLocal(buildData(rows)); const local = withoutLocalNames(raw); const api = await signIn(host.base, 'drill-a');
        const engine = createSyncEngine({ local, remote: createHostAdapter({ api, local }), deviceId: 'drill-a' });
        let t = performance.now(); const first = await engine.sync(); const upload = performance.now() - t;
        const { expected } = await copyToHost({ api, local, tables: SYNC_TABLES }); const v = await verifyHost({ api, expected });
        check('上傳並逐筆核對', first.appended === expected.size && v.different === 0, `${first.appended} 筆，${(upload / 1000).toFixed(1)} 秒；不同 ${v.different} 筆`);

        // ---- 2. 30 人同時登入
        const accounts = await (async () => {
            const s = await start('student', { file: studentFile, dir, jwks: keys.jwks }); const nonce = 'drill-nonce-000001';
            const post = async (path, body, token) => json(await fetch(s.base + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: PAGE, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }));
            const { token } = await post('/api/teacher/session', { credential: await signJwt(keys.good.privateKey, basePayload({ nonce })), nonce });
            const { classKey } = await post('/api/teacher/classes', { localClassId: 'c1', name: '合成班' }, token);
            const { created } = await post(`/api/teacher/classes/${classKey}/accounts`, { students: Array.from({ length: STUDENTS }, (_, i) => ({ localStudentId: `s${i + 1}` })) }, token);
            await s.stop(); return created;
        })();
        const rush = async (label, env, judged) => {
            const s = await start('student', { file: studentFile, dir, jwks: keys.jwks }, env); const sync = []; const logins = []; let failed = 0;
            for (let i = 0; i < rounds; i++) {
                const at = performance.now();
                const all = Promise.all(accounts.map(async (a) => {
                    const r = await fetch(`${s.base}/api/student/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: STUDENT_PAGE }, body: JSON.stringify({ username: a.username, password: a.initialPassword }) });
                    await r.arrayBuffer(); logins.push(performance.now() - at); if (!r.ok) failed++;
                }));
                await new Promise(r => setTimeout(r, 20));      // 登入已經開始計算，老師這時按加分
                raw.put('events', { ...raw.get('events', `e${i}`), delta: 100 + sync.length, reason: label });
                const at2 = performance.now(); const r = await engine.sync(); sync.push(performance.now() - at2);
                if (r.updated !== 1) failed++;
                await all;
            }
            const worst = Math.max(...sync); const text = `老師同步最慢 ${Math.round(worst)} 毫秒；學生登入最慢 ${Math.round(Math.max(...logins))} 毫秒；失敗 ${failed}；學生端記憶體 ${await s.memory()} MB`;
            if (judged) check(`${STUDENTS} 人同時登入 ×${rounds}（${label}）`, worst < TARGET_MS && failed === 0, text); else console.log(`參考  ${STUDENTS} 人同時登入 ×${rounds}（${label}）：${text}`);
            await s.stop();
        };
        await rush('目前的學生端設定', {}, true);
        await rush('學生端最多同時驗證 2 個密碼，UV_THREADPOOL_SIZE=2', { UV_THREADPOOL_SIZE: '2' }, false);
        console.log(`參考  老師端程式記憶體 ${await host.memory()} MB`);

        // ---- 3. 備份與還原
        const backupKey = Buffer.from(newKey(), 'hex'); t = performance.now();
        const b = await backup({ dbPath: file, dir: join(dir, 'backups'), key: backupKey, prefix: 'fhes-teacher' });
        const want = (await copyToHost({ api, local, tables: SYNC_TABLES })).expected; await host.stop();
        let badKey = false; try { restore({ file: b.file, target: join(dir, 'bad.db'), key: Buffer.from(newKey(), 'hex') }); } catch { badKey = true; }
        const restored = join(dir, 'restored.db'); restore({ file: b.file, target: restored, key: backupKey });
        host = await start('teacher', { file: restored, key, tryWrongKey: true, jwks: keys.jwks }); const again = await verifyHost({ api: await signIn(host.base, 'drill-b'), expected: want });
        check('加密備份 → 還原 → 逐筆核對', again.different === 0, `${again.checked} 筆，不同 ${again.different} 筆，${((performance.now() - t) / 1000).toFixed(1)} 秒`);
        check('錯的備份金鑰、錯的資料金鑰都被拒絕', badKey && host.refused === true, `備份金鑰 ${badKey ? '已拒絕' : '沒有拒絕'}、資料金鑰 ${host.refused ? '已拒絕' : '沒有拒絕'}`);
        await host.stop();
    } finally {
        for (const c of children) c.kill('SIGKILL');
        await new Promise(r => setTimeout(r, 100)); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    const ok = results.length === 4 && results.every(Boolean);
    console.log(`${ok ? '全部通過' : '有項目沒有通過'}（${Math.round((Date.now() - t0) / 1000)} 秒）；暫存資料已刪除。`); process.exitCode = ok ? 0 : 1;
};
const role = process.argv.find(a => a.startsWith('--role='))?.slice(7);
if (role) await runChild(role); else await main();
