// 老師端主機 API：權限、登入、加密、版本把關、永久刪除、備份（全部合成資料）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { makeStore, TEACHER_A, TEACHER_B, TEACHER_ORIGIN } from './helpers/teacher-store-harness.mjs';
import { ADMIN, signJwt, basePayload, OTHER_CLIENT_ID } from './helpers/fake-google.mjs';
import { testKeys } from './helpers/server-harness.mjs';
import { TEACHER_LIMITS, WIPE_CONFIRM, REOPEN_CONFIRM, buildTeacherApp } from '../server/teacher/app.mjs';
import { createKeyring, newKey } from '../server/teacher/crypto.mjs';
import { openTeacherDb } from '../server/teacher/db.mjs';
import { teacherConfigFromEnv } from '../server/teacher/main.mjs';
import { listTeachers, setTeacherStatus } from '../server/teacher/admin.mjs';
import { listenForUnlock, sendUnlock, checkUnlockSocket, checkUnlockFolder } from '../server/teacher/unlock-channel.mjs';
import { backup, restore, prune, backupRe } from '../server/backup.mjs';
import { entityHash } from '../src/core/ids.js';
import { parseBackup } from '../src/core/backup.js';

const row = (entity, expectRev = 0) => ({ id: String(entity.id), expectRev, hash: entityHash(entity), updatedAt: 1, deleted: false, entity });
const tomb = (id, expectRev) => ({ id, expectRev, hash: '', updatedAt: 2, deleted: true });
const tokenOf = async (H, account, device) => { const r = await H.login(await H.proof({ account }), device); assert.equal(r.statusCode, 200, r.body); return r.json().token; };
const as = (H, token) => (method, path, payload) => H.app.inject({ method, url: `/api/store/${path}`, headers: { origin: TEACHER_ORIGIN, ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(payload !== undefined ? { payload } : {}) });
const SECRET = '合成機密原因甲';
const seedA = async (call) => {
    const r = await call('PUT', 'rows', { table: 'events', rows: [row({ id: 'e1', reason: SECRET, delta: 5 }), row({ id: 'e2', reason: 'x', delta: 1 })] });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await call('PUT', 'rows', { table: 'events', rows: [row({ id: 'e1', reason: SECRET, delta: 6 }, 1)] })).statusCode, 200);
};

test('cross-teacher: every way for B to reach A\'s data is refused, and looks the same as data that does not exist', async () => {
    const H = await makeStore();
    try {
        const a = as(H, await tokenOf(H, TEACHER_A, 'dev-aaaa')); const b = as(H, await tokenOf(H, TEACHER_B, 'dev-bbbb'));
        await seedA(a);
        const before = H.db.prepare('SELECT * FROM teacher_rows ORDER BY id').all();
        assert.deepEqual((await b('GET', 'manifest')).json(), { tables: {} });
        const pairs = [
            (id) => b('POST', 'rows/read', { table: 'events', ids: [id], content: true }),
            (id) => b('POST', 'rows/read', { table: 'events', ids: [id], content: false }),
            (id) => b('POST', 'history', { table: 'events', id }),
            (id) => b('PUT', 'rows', { table: 'events', rows: [row({ id, delta: 99 }, 2)] }),
            (id) => b('PUT', 'rows', { table: 'events', rows: [tomb(id, 2)] }),
        ];
        for (const [i, f] of pairs.entries()) {
            const real = await f('e1'); const none = await f('no-such-row');
            assert.equal(real.statusCode, 404, `case ${i}`); assert.equal(real.body, none.body, `case ${i} reveals that the row exists`);
        }
        const mixed = await b('PUT', 'rows', { table: 'events', rows: [row({ id: 'mine', delta: 1 }), row({ id: 'e1', delta: 99 }, 2)] });
        assert.equal(mixed.statusCode, 404); assert.deepEqual((await b('GET', 'manifest')).json(), { tables: {} }, 'nothing of a refused batch is kept');
        for (const act of ['revoke', 'restore']) assert.equal((await b('POST', `devices/dev-aaaa/${act}`, {})).statusCode, 404);
        assert.deepEqual((await b('GET', 'devices')).json().devices.map(d => d.deviceId), ['dev-bbbb']);
        assert.ok((await b('GET', 'activity')).json().entries.every(e => e.deviceId === 'dev-bbbb'));
        assert.deepEqual((await b('GET', 'export')).json().events, []);
        // 同樣的編號各自獨立；B 全部刪掉也不影響 A
        assert.equal((await b('PUT', 'rows', { table: 'events', rows: [row({ id: 'e1', reason: 'B 的', delta: 1 })] })).statusCode, 200);
        assert.equal((await b('POST', 'wipe', { confirm: WIPE_CONFIRM })).json().removed, 1);
        assert.deepEqual(H.db.prepare('SELECT * FROM teacher_rows ORDER BY id').all(), before);
        assert.equal((await a('POST', 'rows/read', { table: 'events', ids: ['e1'], content: true })).json().rows[0].entity.reason, SECRET);
    } finally { await H.close(); }
});

test('cross-teacher: naming another teacher anywhere in a request is rejected, never honoured', async () => {
    const H = await makeStore();
    try {
        const a = as(H, await tokenOf(H, TEACHER_A, 'dev-aaaa')); const b = as(H, await tokenOf(H, TEACHER_B, 'dev-bbbb')); await seedA(a);
        const idA = H.db.prepare("SELECT teacher_id FROM teacher_rows WHERE id = 'e1'").get().teacher_id;
        for (const k of ['teacherId', 'teacher', 'teacher_id']) {
            for (const path of ['manifest', 'export', 'devices', 'activity']) assert.equal((await b('GET', `${path}?${k}=${idA}`)).statusCode, 400, `${path} ${k}`);
            assert.equal((await b('POST', 'rows/read', { table: 'events', ids: ['e1'], content: true, [k]: idA })).statusCode, 400);
            assert.equal((await b('POST', 'history', { table: 'events', id: 'e1', [k]: idA })).statusCode, 400);
            assert.equal((await b('PUT', 'rows', { table: 'events', rows: [{ ...row({ id: 'z' }), [k]: idA }] })).statusCode, 400);
            assert.equal((await b('POST', 'wipe', { confirm: WIPE_CONFIRM, [k]: idA })).statusCode, 400);
        }
        for (const table of ['teachers', 'access_log', 'teacher_rows', '__proto__']) assert.equal((await b('POST', 'rows/read', { table, ids: ['e1'], content: true })).statusCode, 400);
    } finally { await H.close(); }
});

test('every route except sign-in and health needs a live session (routes are read from the app itself)', async () => {
    const H = await makeStore();
    try {
        await tokenOf(H, TEACHER_A);
        const routes = []; const probe = H.app.printRoutes({ commonPrefix: false, includeHooks: false });
        const stack = [];
        for (const line of probe.split('\n')) {
            const m = /^(.*?)(?:├── |└── )(\S+)(?: \(([^)]*)\))?/.exec(line); if (!m) continue;
            const depth = m[1].length / 4; stack.length = depth; stack[depth] = m[2];
            for (const method of (m[3] || '').split(', ')) if (['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) routes.push([method, stack.join('')]);
        }
        const names = routes.map(r => r.join(' '));
        for (const must of ['GET /api/store/manifest', 'PUT /api/store/rows', 'GET /api/store/export', 'POST /api/store/devices/:deviceId/revoke']) assert.ok(names.includes(must), `${must} missing from ${names.join(', ')}`);
        const open = [];
        for (const [method, url] of routes) for (const authorization of [undefined, 'Bearer ' + 'x'.repeat(43)]) {
            const r = await H.app.inject({ method, url: url.replace(':deviceId', 'dev-aaaa'), headers: { origin: TEACHER_ORIGIN, ...(authorization ? { authorization } : {}) }, ...(method === 'GET' ? {} : { payload: {} }) });
            if (r.statusCode !== 401) open.push(`${method} ${url} ${r.statusCode}`);
        }
        assert.deepEqual([...new Set(open)].sort(), ['GET /api/health 200', 'POST /api/store/session 400']);
        const none = as(H, null);
        for (const [m, p, body] of [['GET', 'manifest'], ['GET', 'export'], ['GET', 'devices'], ['GET', 'activity'], ['POST', 'rows/read', { table: 'events', ids: ['e1'], content: true }], ['PUT', 'rows', { table: 'events', rows: [row({ id: 'e1' })] }],
            ['POST', 'history', { table: 'events', id: 'e1' }], ['POST', 'wipe', { confirm: WIPE_CONFIRM }], ['POST', 'reopen', { confirm: REOPEN_CONFIRM }], ['POST', 'devices/dev-aaaa/revoke', {}]]) assert.equal((await none(m, p, body)).statusCode, 401, p);
    } finally { await H.close(); }
});

test('sign-in: forged, expired, other-app, unlisted, unverified, replayed and wrong-verifier credentials are refused', async () => {
    const H = await makeStore(); const keys = await testKeys();
    try {
        const bad = async (p, status, error) => { const r = await H.login(p); assert.deepEqual([r.statusCode, r.json().error], [status, error]); };
        await bad(await H.proof({ signKey: keys.rogue.privateKey }), 401, 'invalid_token');
        await bad(await H.proof({ mutate: p => ({ ...p, aud: OTHER_CLIENT_ID, azp: OTHER_CLIENT_ID }) }), 401, 'invalid_token');
        await bad(await H.proof({ mutate: p => ({ ...p, iat: p.iat - 700 }) }), 401, 'invalid_token');
        await bad(await H.proof({ mutate: p => ({ ...p, exp: p.iat - 600 }) }), 401, 'invalid_token');
        await bad(await H.proof({ account: ADMIN }), 403, 'not_allowed');
        await bad(await H.proof({ mutate: p => ({ ...p, email_verified: false }) }), 403, 'not_allowed');
        // 學生系統拿得到的只有憑證與 nonce：不論拿 nonce 當 verifier 或自己編，都登入不了
        const seen = await H.proof();
        await bad({ credential: seen.credential, verifier: seen.nonce }, 401, 'invalid_token');
        await bad({ credential: seen.credential, verifier: 'A'.repeat(43) }, 401, 'invalid_token');
        const plain = { credential: await signJwt(keys.good.privateKey, basePayload({ nonce: 'nonce-from-the-student-flow-0000000', nowS: Math.floor(H.clock.t / 1000) })), verifier: 'nonce-from-the-student-flow-0000000' };
        await bad(plain, 401, 'invalid_token');
        assert.equal((await H.login(seen)).statusCode, 200);
        await bad(seen, 401, 'replayed');
        const origin = await H.app.inject({ method: 'POST', url: '/api/store/session', headers: { origin: 'https://evil.example.test' }, payload: {} });
        assert.equal(origin.statusCode, 403); assert.equal(origin.headers['access-control-allow-origin'], undefined);
    } finally { await H.close(); }
});

test('sign-in failures are limited per address; an outage at Google is not counted as a failure', async () => {
    const H = await makeStore();
    try {
        for (let i = 0; i < TEACHER_LIMITS.loginFailures; i++) assert.equal((await H.login({ credential: 'a.b.c', verifier: 'A'.repeat(43) })).statusCode, 401);
        assert.equal((await H.login(await H.proof())).statusCode, 429);
        H.clock.t += TEACHER_LIMITS.loginWindowMs;
        assert.equal((await H.login(await H.proof())).statusCode, 200);
        const db = openTeacherDb(); const keyring = createKeyring(db); keyring.unlock(newKey());
        const app = buildTeacherApp({ db, keyring, jwks: async () => { throw new Error('offline'); }, now: () => H.clock.t, config: { clientId: 'x', origins: [], allow: [TEACHER_A.email], ipSalt: '0123456789abcdef' } });
        const p = await H.proof();
        assert.equal((await app.inject({ method: 'POST', url: '/api/store/session', payload: { credential: p.credential, verifier: p.verifier, deviceId: 'dev-aaaa' } })).statusCode, 500);
        assert.equal(db.prepare('SELECT COUNT(*) n FROM login_failures').get().n, 0);
        await app.close(); db.close();
    } finally { await H.close(); }
});

test('sessions end after 8 hours, on sign-out, on device revoke and on suspension', async () => {
    const H = await makeStore();
    try {
        const t1 = as(H, await tokenOf(H, TEACHER_A, 'dev-aaaa')); const t2 = as(H, await tokenOf(H, TEACHER_A, 'dev-cccc')); const b = as(H, await tokenOf(H, TEACHER_B, 'dev-aaaa'));
        assert.equal((await t1('POST', 'devices/dev-cccc/revoke', {})).statusCode, 200);
        assert.equal((await t2('GET', 'manifest')).statusCode, 401);
        assert.equal((await H.login(await H.proof(), 'dev-cccc')).json().error, 'device_revoked');
        assert.equal((await t1('POST', 'devices/dev-cccc/restore', {})).statusCode, 200);
        assert.equal((await H.login(await H.proof(), 'dev-cccc')).statusCode, 200);
        const id = H.db.prepare("SELECT teacher_id t FROM access_log WHERE action = 'device.revoke'").get().t;
        // 直接在資料庫撤銷（例如主機維護）：已登入的下一次請求就失效
        const t4 = as(H, await tokenOf(H, TEACHER_A, 'dev-eeee')); assert.equal((await t4('GET', 'manifest')).statusCode, 200);
        H.db.prepare("UPDATE teacher_devices SET revoked_at = 1 WHERE device_id = 'dev-eeee'").run(); assert.equal((await t4('GET', 'manifest')).statusCode, 401);
        setTeacherStatus(H.db, id, 'suspended', H.clock.t);
        assert.equal((await t1('GET', 'manifest')).statusCode, 401);
        assert.equal((await H.login(await H.proof())).json().error, 'suspended');
        assert.equal((await b('GET', 'manifest')).statusCode, 200, 'other teachers (same device id) are not affected');
        setTeacherStatus(H.db, id, 'active', H.clock.t);
        const t3 = as(H, await tokenOf(H, TEACHER_A, 'dev-aaaa'));
        assert.equal((await t3('POST', 'logout')).statusCode, 200); assert.equal((await t3('GET', 'manifest')).statusCode, 401);
        H.clock.t += TEACHER_LIMITS.sessionMs; assert.equal((await b('GET', 'manifest')).statusCode, 401);
        assert.deepEqual(Object.keys(listTeachers(H.db)[0]).sort(), ['devices', 'id', 'rows', 'status', 'wipedAt'], 'the operator list has counts only');
    } finally { await H.close(); }
});

test('writes: version check is all-or-nothing, resending is safe, tampered or named rows are refused', async () => {
    const H = await makeStore();
    try {
        const one = as(H, await tokenOf(H, TEACHER_A, 'dev-aaaa')); const two = as(H, await tokenOf(H, TEACHER_A, 'dev-cccc'));
        const put = (c, table, ...rows) => c('PUT', 'rows', { table, rows });
        assert.deepEqual((await put(one, 'events', row({ id: 'e1', delta: 1 }))).json(), { ok: true, written: 1 });
        assert.deepEqual((await put(one, 'events', row({ id: 'e1', delta: 1 }))).json(), { ok: true, written: 0 }, 'lost response, sent again');
        assert.equal((await put(two, 'events', row({ id: 'e1', delta: 2 }))).statusCode, 409, 'another device may not recreate the row');
        const r = await put(two, 'events', row({ id: 'e9', delta: 1 }), row({ id: 'e1', delta: 3 }, 0));
        assert.deepEqual([r.statusCode, r.json().ids], [409, ['e1']]);
        assert.deepEqual((await one('GET', 'manifest')).json().tables.events.map(x => x[0]), ['e1'], 'the valid half was not written either');
        assert.equal((await put(two, 'events', row({ id: 'e1', delta: 3 }, 1))).statusCode, 200);
        assert.equal((await put(one, 'events', row({ id: 'e1', delta: 4 }, 1))).statusCode, 409, 'stale write');
        assert.equal((await put(one, 'events', { ...row({ id: 'e1', delta: 4 }, 2), hash: '0'.repeat(16) })).statusCode, 400);
        assert.equal((await put(one, 'events', { ...row({ id: 'other' }), id: 'e5' })).statusCode, 400);
        assert.equal((await put(one, 'students', row({ id: 's1', seat: 1, name: '合成姓名' }))).json().message, '主機不接受學生姓名或不認得的欄位');
        assert.equal((await put(one, 'students', row({ id: 's1', seat: 1, name: '' }))).statusCode, 400);
        assert.equal((await put(one, 'dailySnapshots', row({ id: 'c|d', students: { s1: { seat: 1, name: '合成姓名' } } }))).statusCode, 400);
        const named = [['students', { id: 'n', fullName: '合成' }], ['students', { id: 'n', Name: '合成' }], ['students', { id: 'n', nickname: '合成' }], ['students', { id: 'n', label: '合成' }], ['students', { id: 'n', seat: '合成姓名' }],
            ['dailySnapshots', { id: 'n', students: { s1: { seat: 1, studentName: '合成' } } }], ['dailySnapshots', { id: 'n', students: { s1: '合成' } }], ['dailySnapshots', { id: 'n', names: ['合成'] }],
            ['events', { id: 'n', studentName: '合成' }], ['events', { id: 'n', name: '合成' }], ['hwEvents', { id: 'n', 姓名: '合成' }], ['classes', { id: 'n', name: '班', teacherName: '合成' }]];
        for (const [t, e] of named) assert.equal((await put(one, t, row(e))).statusCode, 400, JSON.stringify(e));
        assert.equal((await put(one, 'classes', row({ id: 'c1', name: '合成班' }))).statusCode, 200);
        // 刪除：主機上不留內容；舊版本 30 天內找得回來，之後消失
        assert.equal((await put(one, 'events', tomb('e1', 2))).statusCode, 200);
        assert.deepEqual((await one('POST', 'rows/read', { table: 'events', ids: ['e1'], content: true })).json().rows[0], { id: 'e1', rev: 3, updatedAt: 2, deleted: true, device: 'dev-aaaa', hash: '' });
        assert.deepEqual((await one('POST', 'history', { table: 'events', id: 'e1' })).json().versions.map(v => [v.rev, v.entity.delta]), [[2, 3], [1, 1]]);
        H.clock.t += (TEACHER_LIMITS.historyDays + 1) * 86400_000;
        const later = as(H, await tokenOf(H, TEACHER_A, 'dev-aaaa'));
        assert.deepEqual((await later('POST', 'history', { table: 'events', id: 'e1' })).json().versions, []);
        assert.equal(H.db.prepare('SELECT COUNT(*) n FROM row_history').get().n, 0);
    } finally { await H.close(); }
});

test('encryption: nothing readable on disk, ciphertext cannot be moved, wrong key refused, locked until the key is typed in', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fhes-ts-')); const file = join(dir, 'teacher.db');
    try {
        const H = await makeStore({ file });
        const a = as(H, await tokenOf(H, TEACHER_A, 'dev-aaaa')); const b = as(H, await tokenOf(H, TEACHER_B, 'dev-bbbb'));
        await seedA(a); await b('PUT', 'rows', { table: 'events', rows: [row({ id: 'e1', delta: 7 }), row({ id: 'e2', delta: 8 })] });
        const hashes = [entityHash({ id: 'e1', reason: SECRET, delta: 6 }), entityHash({ id: 'e1', reason: SECRET, delta: 5 })];
        const disk = Buffer.concat(readdirSync(dir).map(f => readFileSync(join(dir, f))));
        for (const s of [SECRET, ...hashes, H.key, TEACHER_A.email, TEACHER_A.sub]) assert.ok(!disk.includes(Buffer.from(s)), `readable on disk: ${s}`);
        assert.ok(!disk.includes(Buffer.from(H.key, 'hex')));
        const readOne = async (c, id = 'e1') => (await c('POST', 'rows/read', { table: 'events', ids: [id], content: true })).json().rows[0];
        const idB = H.db.prepare('SELECT teacher_id t FROM access_log WHERE device_id = ?').get('dev-bbbb').t;
        const rowA = H.db.prepare("SELECT * FROM teacher_rows WHERE id = 'e1' AND teacher_id != ?").get(idB);
        const move = (id) => H.db.prepare('UPDATE teacher_rows SET content = ?, hash = ?, rev = ? WHERE teacher_id = ? AND id = ?').run(rowA.content, rowA.hash, rowA.rev, idB, id);
        move('e1'); assert.equal((await readOne(b)).bad, true, 'moved to another teacher');
        const old = H.db.prepare("SELECT content FROM row_history WHERE id = 'e1'").get().content;
        H.db.prepare("UPDATE teacher_rows SET content = ? WHERE id = 'e1' AND teacher_id = ?").run(old, rowA.teacher_id);
        assert.equal((await readOne(a)).bad, true, 'an older version put back');
        assert.equal((await a('GET', 'export')).statusCode, 500, 'export refuses to hand out an incomplete copy');
        await H.close();

        const again = await makeStore({ file, unlock: false });
        try {
            for (const [m, p, body] of [['GET', 'manifest'], ['POST', 'session', {}], ['GET', 'export']]) assert.deepEqual([(await as(again, null)(m, p, body)).statusCode, (await as(again, null)(m, p, body)).json().error], [503, 'locked']);
            assert.throws(() => again.keyring.unlock(newKey()), /金鑰不正確/); assert.equal(again.keyring.unlocked, false);
            assert.throws(() => again.keyring.unlock('short'), /格式錯誤/);
            again.keyring.unlock(H.key);
            assert.equal((await readOne(as(again, await tokenOf(again, TEACHER_A)), 'e2')).entity.delta, 1);
        } finally { await again.close(); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('locked and origin checks follow the matched route: encoded, upper-case and doubled-slash addresses do not get past them', async () => {
    const H = await makeStore();
    try {
        const token = await tokenOf(H, TEACHER_A); await seedA(as(H, token));
        const paths = ['/api/store/manifest', '/api/%73tore/manifest', '/%61pi/store/manifest', '/api/%73%74%6f%72%65/%6danifest', '/api/store/%6Danifest?', '/api%2Fstore%2Fmanifest', '/api/store%2fmanifest', '/api/%2573tore/manifest',
            '/API/STORE/manifest', '/api/Store/Manifest', '/api/%53tore/manifest', '//api/store/manifest', '/api//store/manifest', '/api/store//manifest', '/api/store/manifest/', '/api/./store/manifest', '/api/health/../store/manifest', '/api/%68ealth/../%73tore/manifest', '/api/store/manifest;x', '/nothing'];
        const go = (url, origin, method = 'GET') => H.app.inject({ method, url, headers: { authorization: `Bearer ${token}`, ...(origin ? { origin } : {}) } });
        for (const method of ['GET', 'HEAD', 'OPTIONS']) for (const url of paths) {
            const r = await go(url, 'https://evil.example.test', method);
            assert.equal(r.statusCode, 403, `${method} ${url}`); assert.equal(r.headers['access-control-allow-origin'], undefined);
        }
        assert.equal((await go('/api/%73tore/manifest', TEACHER_ORIGIN)).statusCode, 200, 'the encoded address really is the same route');
        H.keyring.lock();
        for (const url of paths) assert.deepEqual([(await go(url, TEACHER_ORIGIN)).statusCode, (await go(url)).json().error], [503, 'locked'], url);
        assert.equal((await H.app.inject({ method: 'POST', url: '/api/%73tore/session', payload: {} })).statusCode, 503);
        assert.equal((await go('/api/health')).statusCode, 200);
    } finally { await H.close(); }
});

test('unlock channel: the key is only sent to a socket and folder that nobody else could have put there', () => {
    const at = (uid, mode, kind = 'dir') => ({ uid, mode, isDirectory: () => kind === 'dir', isSocket: () => kind === 'socket' });
    const check = (change = {}, f = checkUnlockSocket) => {
        const files = { '/': at(0, 0o755), '/run': at(0, 0o755), '/run/fhes-teacher': at(900, 0o700), '/run/fhes-teacher/u.sock': at(900, 0o600, 'socket'), ...change };
        const norm = (p) => p.replaceAll('\\', '/');
        return f('/run/fhes-teacher/u.sock', { uid: 900, realpath: norm, lstat: (p) => { const s = files[norm(p)]; if (!s) throw new Error('ENOENT'); return s; } });
    };
    assert.match(check(), /u\.sock$/);
    assert.match(check({ '/run': at(0, 0o1777) }), /u\.sock$/, 'sticky folder such as /tmp above our own folder');
    for (const [why, change] of Object.entries({
        'someone else\'s socket': { '/run/fhes-teacher/u.sock': at(901, 0o600, 'socket') }, 'socket open to others': { '/run/fhes-teacher/u.sock': at(900, 0o666, 'socket') },
        'ordinary file': { '/run/fhes-teacher/u.sock': at(900, 0o600, 'file') }, 'missing': { '/run/fhes-teacher/u.sock': undefined },
        'folder of another account': { '/run/fhes-teacher': at(901, 0o700) }, 'folder others can write': { '/run/fhes-teacher': at(900, 0o770) }, 'folder like /tmp': { '/run/fhes-teacher': at(0, 0o1777) },
        'parent others can write': { '/run': at(0, 0o777) }, 'parent of another account': { '/run': at(901, 0o755) },
    })) assert.throws(() => check(change), /解鎖通道|連不到/, why);
    assert.throws(() => check({ '/run/fhes-teacher': at(900, 0o777) }, checkUnlockFolder), /資料夾/, 'the program refuses to start there too');
});

test('unlock channel: right key opens, wrong key does not, and the key is never echoed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fhes-ul-')); const db = openTeacherDb(); const key = newKey(); createKeyring(db).unlock(key);
    const keyring = createKeyring(db); const path = process.platform === 'win32' ? `\\\\.\\pipe\\fhes-${randomBytes(6).toString('hex')}` : join(dir, 'u.sock');
    const server = await listenForUnlock(path, keyring);
    try {
        const no = await sendUnlock(path, newKey()); assert.deepEqual(no, { ok: false, message: '金鑰不正確' }); assert.equal(keyring.unlocked, false);
        assert.deepEqual(await sendUnlock(path, key), { ok: true, first: false }); assert.equal(keyring.unlocked, true);
        if (process.platform !== 'win32') { const { statSync } = await import('node:fs'); assert.equal(statSync(path).mode & 0o777, 0o600);
            const { chmodSync } = await import('node:fs'); chmodSync(path, 0o666); await assert.rejects(sendUnlock(path, key), /沒有送出金鑰/);
            chmodSync(path, 0o600); chmodSync(dir, 0o777); await assert.rejects(sendUnlock(path, key), /資料夾/); await assert.rejects(listenForUnlock(join(dir, 'v.sock'), keyring), /資料夾/); chmodSync(dir, 0o700); }
    } finally { server.close(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('access log: records who/when/device/action/count, never content or ids; notices for a new device and a heavy download; kept 180 days', async () => {
    const H = await makeStore();
    try {
        const a = as(H, await tokenOf(H, TEACHER_A, 'dev-aaaa')); await seedA(a);
        await a('PUT', 'rows', { table: 'events', rows: [tomb('e2', 1)] }); await a('GET', 'export');
        assert.equal((await H.login(await H.proof(), 'dev-cccc')).json().newDevice, true);
        assert.equal((await H.login(await H.proof(), 'dev-cccc')).json().newDevice, false);
        const many = Array(500).fill('e1');
        for (let i = 0; i <= TEACHER_LIMITS.heavyRows / 500; i++) await a('POST', 'rows/read', { table: 'events', ids: many, content: true });
        const entries = (await a('GET', 'activity')).json().entries; const count = (x) => entries.filter(e => e.action === x).length;
        assert.deepEqual([count('notice.new_device'), count('notice.heavy_download'), count('login'), count('export')], [1, 1, 3, 1]);
        assert.ok(entries.some(e => e.action === 'rows.delete' && e.count === 1));
        const all = JSON.stringify(H.db.prepare('SELECT * FROM access_log').all());
        for (const s of [SECRET, '"e1"', TEACHER_A.email, '127.0.0.1']) assert.ok(!all.includes(s), s);
        H.clock.t += (TEACHER_LIMITS.logDays + 1) * 86400_000; await tokenOf(H, TEACHER_A);
        assert.deepEqual(H.db.prepare('SELECT action FROM access_log').all().map(r => r.action), ['login']);
    } finally { await H.close(); }
});

test('export is an importable v6 backup without names; wipe removes everything and stays closed until reopened', async () => {
    const H = await makeStore();
    try {
        const a = as(H, await tokenOf(H, TEACHER_A)); await seedA(a);
        await a('PUT', 'rows', { table: 'students', rows: [row({ id: 's1', classId: 'c', seat: 3 })] });
        await a('PUT', 'rows', { table: 'settings', rows: [row({ id: 'lastSettledDate', value: { c: '2026-12-22' } })] });
        const p = parseBackup((await a('GET', 'export')).json(), { dataVersion: 6 });
        assert.deepEqual([p.events.length, p.students, p.meta], [2, [{ id: 's1', classId: 'c', seat: 3, name: '3號' }], { lastSettledDate: { c: '2026-12-22' } }]);
        assert.equal((await a('POST', 'wipe', { confirm: 'yes' })).statusCode, 400);
        assert.equal((await a('POST', 'wipe', { confirm: WIPE_CONFIRM })).json().removed, 4);
        for (const t of ['teacher_rows', 'row_history']) assert.equal(H.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, 0);
        for (const [m, path, body] of [['GET', 'manifest'], ['PUT', 'rows', { table: 'events', rows: [row({ id: 'e1' })] }]]) assert.equal((await a(m, path, body)).statusCode, 410);
        assert.equal((await a('POST', 'reopen', { confirm: REOPEN_CONFIRM })).statusCode, 200);
        assert.deepEqual((await a('GET', 'manifest')).json(), { tables: {} });
    } finally { await H.close(); }
});

test('backup and restore: encrypted twice, own file name, never prunes the student system\'s files, restored data opens with the data key', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fhes-tb-')); const file = join(dir, 'teacher.db'); const bk = join(dir, 'bk');
    try {
        const H = await makeStore({ file }); await seedA(as(H, await tokenOf(H, TEACHER_A)));
        const key = randomBytes(32); const r = await backup({ dbPath: file, dir: bk, key, prefix: 'fhes-teacher' });
        assert.match(r.file, /fhes-teacher-\d{8}-\d{6}\.db\.enc$/); await H.close();
        const target = join(dir, 'restored.db'); assert.equal(restore({ file: r.file, target, key }).ok, true);
        assert.ok(!readFileSync(target).includes(Buffer.from(SECRET)), 'someone with only the backup key still cannot read the content');
        const R = await makeStore({ file: target, key: H.key });
        assert.equal((await as(R, await tokenOf(R, TEACHER_A))('POST', 'rows/read', { table: 'events', ids: ['e1'], content: true })).json().rows[0].entity.reason, SECRET);
        await R.close();
        for (let i = 1; i <= 5; i++) writeFileSync(join(bk, `fhes-student-2026010${i}-000000.db.enc`), 'x');
        assert.deepEqual(prune({ dir: bk, keepDays: 0, now: new Date(Date.now() + 9e8), prefix: 'fhes-teacher' }), []);
        assert.throws(() => backupRe('../x'));
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('configuration: refuses a key in the environment, open sign-up, a public address or the student database', () => {
    const ok = { FHES_TEACHER_ORIGINS: 'http://localhost:8765', FHES_TEACHER_STORE_ALLOW: 'a@example.test', FHES_IP_SALT: '0123456789abcdef', FHES_TEACHER_DB_PATH: 't.db', FHES_TEACHER_UNLOCK_PATH: 'u.sock' };
    assert.equal(teacherConfigFromEnv(ok).host, '127.0.0.1');
    for (const k of Object.keys(ok)) assert.throws(() => teacherConfigFromEnv({ ...ok, [k]: '' }), new RegExp(k));
    assert.throws(() => teacherConfigFromEnv({ ...ok, FHES_TEACHER_DATA_KEY: 'x' }), /不可以放在設定檔/);
    assert.throws(() => teacherConfigFromEnv({ ...ok, FHES_HOST: '0.0.0.0' }), /本機位址/);
    assert.throws(() => teacherConfigFromEnv({ ...ok, FHES_DB_PATH: 't.db' }), /同一個資料庫/);
    for (const allow of [[], ['@example.test'], ['*']]) assert.throws(() => buildTeacherApp({ config: { clientId: 'x', ipSalt: '0123456789abcdef', allow } }), /完整的 Email/);
});
