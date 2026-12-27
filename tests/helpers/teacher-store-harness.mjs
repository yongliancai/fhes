// 老師端主機測試工具（不隨 App 出貨）：真的 API（app.inject）＋真的 SQLite＋測試金鑰簽的 Google 憑證。
import { buildTeacherApp, nonceOf } from '../../server/teacher/app.mjs';
import { openTeacherDb } from '../../server/teacher/db.mjs';
import { createKeyring, newKey } from '../../server/teacher/crypto.mjs';
import { createHostApi, createLoginProof } from '../../src/sync/host-adapter.js';
import { signJwt, basePayload, TEST_CLIENT_ID, TEACHER_A, TEACHER_B } from './fake-google.mjs';
import { testKeys, TEACHER_ORIGIN } from './server-harness.mjs';

export { TEACHER_A, TEACHER_B, TEACHER_ORIGIN };
export const makeStore = async ({ file = ':memory:', key = newKey(), unlock = true, start = Date.parse('2026-12-23T09:00:00+08:00'), config = {} } = {}) => {
    const keys = await testKeys(); const clock = { t: start };
    const db = openTeacherDb(file); const keyring = createKeyring(db);
    if (unlock) keyring.unlock(key);
    const app = buildTeacherApp({ db, keyring, jwks: async () => keys.jwks, now: () => clock.t,
        config: { clientId: TEST_CLIENT_ID, origins: [TEACHER_ORIGIN], allow: [TEACHER_A.email, TEACHER_B.email], ipSalt: 'test-salt-0123456789', ...config } });
    await app.ready();
    const requests = []; const faults = [];
    const H = {
        app, db, keyring, key, clock, requests, faults,
        proof: async ({ account = TEACHER_A, mutate = (p) => p, signKey = keys.good.privateKey } = {}) => {
            const { verifier, nonce } = await createLoginProof();
            const credential = await signJwt(signKey, mutate(basePayload({ account, nonce, nowS: Math.floor(clock.t / 1000) })));
            return { credential, verifier, nonce };
        },
        login: async (p, deviceId = 'dev-aaaa') => app.inject({ method: 'POST', url: '/api/store/session', headers: { origin: TEACHER_ORIGIN }, payload: { credential: p.credential, verifier: p.verifier, deviceId } }),
        /** 給前端轉接器用的 fetch；faults：{ match, afterApply } 可模擬斷線與「成功但回應遺失」 */
        fetch: async (url, init = {}) => {
            const { pathname: path, search } = new URL(url); requests.push({ method: init.method, path, search, body: init.body || '' });
            const i = faults.findIndex(f => f.match.test(`${init.method} ${path}`)); const f = i >= 0 ? faults.splice(i, 1)[0] : null;
            if (f && !f.afterApply) throw new TypeError('Failed to fetch');
            const r = await app.inject({ method: init.method, url: path + search, headers: { ...init.headers, origin: TEACHER_ORIGIN }, ...(init.body ? { payload: init.body } : {}) });
            if (f) throw new TypeError('Failed to fetch');
            return { ok: r.statusCode < 300, status: r.statusCode, json: async () => r.json() };
        },
        /** 登入並回傳前端 API */
        client: async (account = TEACHER_A, deviceId = 'dev-aaaa') => {
            const api = createHostApi({ base: 'https://store.example.test', fetchFn: H.fetch, now: () => clock.t });
            await api.connect({ ...(await H.proof({ account })), deviceId });
            return api;
        },
        close: async () => { await app.close(); keyring.lock(); db.close(); },
    };
    return H;
};
export { nonceOf };
