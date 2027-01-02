// 老師端 API 入口（獨立程式）。階段 1 只在本機或測試環境執行；上主機要主人另外核准（ADR-031）。
// 啟動後是上鎖狀態：用 server/teacher/admin.mjs unlock 輸入金鑰後才會提供資料。
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTeacherApp } from './app.mjs';
import { openTeacherDb } from './db.mjs';
import { createKeyring } from './crypto.mjs';
import { listenForUnlock } from './unlock-channel.mjs';
import { googleJwks } from '../src/google-jwks.mjs';
import { GOOGLE_CLIENT_ID } from '../../src/config.js';

const list = (v) => String(v || '').split(',').map(s => s.trim()).filter(Boolean);
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export const teacherConfigFromEnv = (env = process.env) => {
    // 金鑰放進環境變數就會留在硬碟的設定檔裡：看到就拒絕啟動
    const leaked = Object.keys(env).filter(k => /^FHES_TEACHER_.*KEY/.test(k));
    if (leaked.length) throw new Error(`資料金鑰不可以放在設定檔或環境變數（${leaked.join('、')}），請移除並用 admin.mjs unlock 輸入`);
    const cfg = {
        clientId: env.FHES_GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID,
        origins: list(env.FHES_TEACHER_ORIGINS), allow: list(env.FHES_TEACHER_STORE_ALLOW), ipSalt: env.FHES_IP_SALT || '',
        dbPath: env.FHES_TEACHER_DB_PATH || '', unlockPath: env.FHES_TEACHER_UNLOCK_PATH || '',
        host: env.FHES_HOST || '127.0.0.1', port: Number(env.FHES_PORT || 8791),
        trustProxy: env.FHES_TRUST_PROXY === '1' ? 1 : false, logger: env.FHES_LOG === '1',
    };
    const missing = [];
    if (!cfg.dbPath) missing.push('FHES_TEACHER_DB_PATH');
    if (!cfg.unlockPath) missing.push('FHES_TEACHER_UNLOCK_PATH');
    if (cfg.ipSalt.length < 16) missing.push('FHES_IP_SALT（至少 16 個字元的亂數）');
    if (!cfg.origins.length) missing.push('FHES_TEACHER_ORIGINS');
    if (!cfg.allow.length) missing.push('FHES_TEACHER_STORE_ALLOW（老師的完整 Email）');
    if (!cfg.origins.every(o => LOCAL.test(o)) && !['0', '1'].includes(env.FHES_TRUST_PROXY)) missing.push('FHES_TRUST_PROXY（在 nginx 後面請設 1，直接對外請設 0）');
    if (missing.length) throw new Error(`缺少設定：${missing.join('、')}`);
    if (!['127.0.0.1', '::1', 'localhost'].includes(cfg.host)) throw new Error('FHES_HOST 只能是本機位址，對外一律經過 nginx');
    if (cfg.dbPath === env.FHES_DB_PATH) throw new Error('老師端與學生端不可以用同一個資料庫');
    return cfg;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const cfg = teacherConfigFromEnv();
    process.umask(0o077);
    const db = openTeacherDb(cfg.dbPath); const keyring = createKeyring(db);
    const app = buildTeacherApp({ db, keyring, config: cfg, jwks: googleJwks() });
    const channel = await listenForUnlock(cfg.unlockPath, keyring);
    await app.listen({ host: cfg.host, port: cfg.port });
    console.log(`FHES teacher store on http://${cfg.host}:${cfg.port} (locked; run admin.mjs unlock)`);
    const stop = async () => { channel.close(); await app.close(); keyring.lock(); db.close(); process.exit(0); };
    process.once('SIGTERM', stop); process.once('SIGINT', stop);
}
