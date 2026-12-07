// v6.2 多班級 P5：壓力與安全測試（合成資料、記憶體或暫存資料庫）。
// 100 次以上的教師端／學生端 IDOR、100 次並發照顧（3 個班、2 台裝置）、邀請的並發上限、兩位老師的班名相同、
// 有多班資料的備份還原、SQL injection、每一個會改資料的路由都要驗證。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { makeHarness, seedClass, TEACHER_A, TEACHER_B, TEACHER_ORIGIN, STUDENT_ORIGIN, testKeys } from './helpers/server-harness.mjs';
import { buildFixture } from './helpers/v62-fixture.mjs';
import { TEST_CLIENT_ID, ADMIN } from './helpers/fake-google.mjs';
import { buildApp } from '../server/src/app.mjs';
import { openDb, SCHEMA_VERSION } from '../server/src/db.mjs';
import { backup, restore } from '../server/backup.mjs';

const key = (tag) => `${tag}-${Math.random().toString(36).slice(2, 12)}`;
const mid = (C, local) => C.accounts.get(local).accountId;
const TABLES = ['users', 'password_credentials', 'auth_identities', 'teachers', 'classes', 'student_accounts', 'student_projections', 'group_projections',
    'group_care_events', 'hw_registrations', 'class_invitations', 'join_requests', 'claim_codes', 'password_reset_requests', 'teacher_allow'];
/** 整個資料庫（除了 sessions、audit、限流這些「記錄」表）的快照：用來證明攻擊沒有改到任何資料 */
const snapshot = (db) => JSON.stringify(Object.fromEntries(TABLES.map(t => [t, db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()])));

/** 甲老師甲班（X＝cls-a-s1）、甲老師乙班（X 用綁定碼成為 cls-b-s1）、乙老師甲班（X 用綁定碼成為 cls-a-s4） */
const xInThree = async () => {
    const H = await makeHarness();
    const A = await seedClass(H);
    const fxB = buildFixture(); fxB.classes[0].name = '合成乙老師班';
    const B = await seedClass(H, { account: TEACHER_B, fixture: fxB });
    const C = await seedClass(H, { classId: 'cls-b' });
    const X = await H.activate(A.accounts.get('cls-a-s1'));
    const claim = async (cls, local) => {
        assert.equal((await H.t(cls.token, 'POST', `/api/teacher/classes/${cls.classKey}/accounts/${mid(cls, local)}/remove`, {})).statusCode, 200);
        const cc = (await H.t(cls.token, 'POST', `/api/teacher/classes/${cls.classKey}/claim-codes`, { students: [{ localStudentId: local }] })).json().codes[0];
        const r = await H.s(X, 'POST', '/api/student/redeem', { code: cc.code });
        assert.equal(r.statusCode, 200, r.body);
        return r.json().id;
    };
    const M = { A: mid(A, 'cls-a-s1'), B: await claim(B, 'cls-a-s4'), C: await claim(C, 'cls-b-s1') };
    return { H, A, B, C, X, M };
};

test('P5 IDOR (teacher): 100+ tampered requests from teacher A against teacher B’s accounts, invitations, join requests and class never succeed or change anything', async () => {
    const H = await makeHarness();
    const A = await seedClass(H);
    const B = await seedClass(H, { account: TEACHER_B });
    // 乙老師班上：一張邀請碼、一筆待審申請（甲班的 Y 申請加入）
    const inv = (await H.t(B.token, 'POST', `/api/teacher/classes/${B.classKey}/invitations`, {})).json();
    const Y = await H.activate(A.accounts.get('cls-a-s2'));
    assert.equal((await H.s(Y, 'POST', '/api/student/redeem', { code: inv.code, displayName: '合成申請人' })).statusCode, 200);
    const reqId = (await H.t(B.token, 'GET', `/api/teacher/classes/${B.classKey}/join-requests`)).json().requests[0].id;
    const bAccounts = [...B.accounts.values()].map(a => a.accountId);
    const before = snapshot(H.db);

    const keys = [B.classKey, A.classKey, B.classKey.toUpperCase(), `${B.classKey}%`, `${B.classKey}'--`, '*', encodeURIComponent('../' + B.classKey)];
    const calls = [];
    for (const k of keys) {
        for (const id of bAccounts.slice(0, 3)) {
            for (const p of ['reset', 'reset-request', 'remove', 'disable', 'enable']) calls.push(['POST', `/api/teacher/classes/${k}/accounts/${id}/${p}`, {}]);
            calls.push(['POST', `/api/teacher/classes/${k}/accounts/${id}/helper`, { helper: true }]);
        }
        calls.push(['POST', `/api/teacher/classes/${k}/invitations/${inv.id}/revoke`, {}]);
        calls.push(['POST', `/api/teacher/classes/${k}/join-requests/${reqId}/approve`, { localStudentId: 'cls-a-s3' }]);
        calls.push(['POST', `/api/teacher/classes/${k}/join-requests/${reqId}/reject`, {}]);
        if (k !== A.classKey) {
            calls.push(['GET', `/api/teacher/classes/${k}/accounts`], ['GET', `/api/teacher/classes/${k}/invitations`], ['GET', `/api/teacher/classes/${k}/join-requests`],
                ['GET', `/api/teacher/classes/${k}/homework-registrations`], ['GET', `/api/teacher/classes/${k}/care-summary`],
                ['POST', `/api/teacher/classes/${k}/invitations`, {}], ['POST', `/api/teacher/classes/${k}/claim-codes`, { students: [{ localStudentId: 'cls-a-s7' }] }],
                ['POST', `/api/teacher/classes/${k}/accounts`, { students: [{ localStudentId: 'cls-a-s7' }] }],
                ['PUT', `/api/teacher/classes/${k}/projection`, { version: 99, hash: 'x'.repeat(64), projection: A.projection }]);
        }
    }
    assert.ok(calls.length >= 100, `only ${calls.length} requests`);
    const bNames = B.projection.students.map(s => s.name);
    for (const [method, url, body] of calls) {
        const r = await H.t(A.token, method, url, body);
        assert.ok(r.statusCode >= 400 && r.statusCode < 500, `${method} ${url} → ${r.statusCode} ${r.body}`);
        for (const w of [...bNames, '合成申請人', inv.id, reqId, ...bAccounts, ...[...B.accounts.values()].map(a => a.username)]) if (!url.includes(w)) assert.ok(!r.body.includes(w), `${url} leaked ${w}`);
    }
    assert.equal(snapshot(H.db), before, 'teacher B’s class, accounts, invitations and requests are unchanged');
    // 對照：乙老師自己做同樣的事會成功（證明上面的 404 不是路由寫錯）
    assert.equal((await H.t(B.token, 'POST', `/api/teacher/classes/${B.classKey}/invitations/${inv.id}/revoke`, {})).statusCode, 200);
    assert.equal((await H.t(B.token, 'POST', `/api/teacher/classes/${B.classKey}/join-requests/${reqId}/reject`, {})).statusCode, 200);
});

test('P5 IDOR (student): 100+ requests using other students’ member ids, the student’s own ids in tampered forms, or ids of classes they left, never reach other data', async () => {
    const { H, A, B, C, X, M } = await xInThree();
    const Y = await H.activate(A.accounts.get('cls-a-s2'));
    const others = [mid(A, 'cls-a-s2'), mid(A, 'cls-a-s4'), mid(B, 'cls-a-s1'), mid(B, 'cls-a-s2'), mid(C, 'cls-b-s2'), mid(C, 'cls-b-s3')];
    const tampered = [M.A.toUpperCase(), `${M.A}%`, `${M.A}'--`, ` ${M.A}`, B.classKey, A.classKey, 'cls-a-s1', '*'];
    // 先讓 X 退出 C 班：退出的班級和別人的班級一樣
    assert.equal((await H.s(X, 'POST', `/api/student/classes/${M.C}/leave`, {})).statusCode, 200);
    const ids = [...others, ...tampered.map(encodeURIComponent), M.C];
    const before = snapshot(H.db);
    let n = 0;
    const forbidden = ['測試李小華', '測試林小強', '測試錢小乙', '合成乙班', 'cls-a-s2', 'cls-b-s2', A.classKey, B.classKey, C.classKey];
    for (const id of ids) {
        for (const [method, sub, body] of [['GET', 'dashboard'], ['GET', 'homework'], ['GET', 'zoo'], ['GET', 'helper'],
            ['POST', 'care', { itemId: 'land-01', action: 'feed', idempotencyKey: key('idor') }],
            ['POST', 'helper/register', { assignmentId: 'hw-a2', studentIds: ['cls-a-s3'], state: 'missing', idempotencyKey: key('idor') }],
            ['POST', 'leave', {}]]) {
            const r = await H.s(X, method, `/api/student/classes/${id}/${sub}`, body); n++;
            assert.ok([400, 404].includes(r.statusCode), `${method} ${id}/${sub} → ${r.statusCode}`);
            for (const w of forbidden) assert.ok(!r.body.includes(w), `${id}/${sub} leaked ${w}`);
        }
    }
    assert.ok(n >= 100, `only ${n} requests`);
    assert.equal(snapshot(H.db), before, 'nothing written: no care, no registration, nobody left a class');
    // Y 的班級一切照舊；X 的 A、B 兩班也照舊
    assert.equal((await H.s(Y, 'GET', `/api/student/classes/${mid(A, 'cls-a-s2')}/dashboard`)).statusCode, 200);
    for (const k of ['A', 'B']) assert.equal((await H.s(X, 'GET', `/api/student/classes/${M[k]}/dashboard`)).statusCode, 200);
});

test('P5 concurrency: 100 simultaneous care requests from two devices across three classes count exactly 3 per class; replays never add a row', async () => {
    const { H, X, M } = await xInThree();
    const X2 = await H.login(X.username, X.password);                         // 第二台裝置
    assert.equal(X2.res.statusCode, 200);
    const animal = { A: 'land-01', B: 'ocean-01', C: 'sky-01' };
    const shared = { A: key('dup'), B: key('dup'), C: key('dup') };
    const jobs = [];
    for (let i = 0; i < 100; i++) {
        const k = ['A', 'B', 'C'][i % 3];
        const dev = i % 2 ? X2 : X;
        const idem = i % 10 === 0 ? shared[k] : key('c');                      // 每 10 個裡有 1 個是同一把 key 的重送
        jobs.push(H.s(dev, 'POST', `/api/student/classes/${M[k]}/care`, { itemId: animal[k], action: 'feed', idempotencyKey: idem }).then(r => ({ k, r })));
    }
    const out = await Promise.all(jobs);
    assert.deepEqual(out.filter(o => o.r.statusCode !== 200).map(o => o.r.statusCode), [], 'no errors under load');
    for (const k of ['A', 'B', 'C']) {
        const a = H.db.prepare('SELECT slot IS NOT NULL AS counted, idempotency_key FROM group_care_events WHERE account_id = ?').all(M[k]);
        assert.equal(a.filter(r => r.counted).length, 3, `class ${k}: exactly 3 counted`);
        assert.equal(new Set(a.map(r => r.idempotency_key)).size, a.length, `class ${k}: one row per key`);
        assert.deepEqual((await H.s(X, 'GET', `/api/student/classes/${M[k]}/zoo`)).json().myToday, { used: 3, limit: 3 });
    }
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM group_care_events WHERE slot IS NOT NULL').get().n, 9);
});

test('P5 invitations: 100 simultaneous creates leave exactly 3 live codes; a 3-use code redeemed by 7 students at once makes exactly 3 requests', async () => {
    const H = await makeHarness();
    const A = await seedClass(H);
    const B = await seedClass(H, { account: TEACHER_B });
    const made = await Promise.all(Array.from({ length: 100 }, () => H.t(B.token, 'POST', `/api/teacher/classes/${B.classKey}/invitations`, { maxUses: 3 })));
    assert.equal(made.filter(r => r.statusCode === 200).length, 3);
    assert.deepEqual([...new Set(made.filter(r => r.statusCode !== 200).map(r => r.statusCode))], [409]);
    const code = made.find(r => r.statusCode === 200).json().code;
    const students = await Promise.all(['cls-a-s1', 'cls-a-s2', 'cls-a-s3', 'cls-a-s4', 'cls-a-s5', 'cls-a-s6', 'cls-a-s7'].map(l => H.activate(A.accounts.get(l))));
    const res = await Promise.all(students.map((s, i) => H.s(s, 'POST', '/api/student/redeem', { code, displayName: `合成申請${i}` })));
    assert.equal(res.filter(r => r.statusCode === 200).length, 3, res.map(r => r.statusCode).join());
    assert.equal((await H.t(B.token, 'GET', `/api/teacher/classes/${B.classKey}/join-requests`)).json().requests.length, 3);
    assert.equal(H.db.prepare('SELECT used_count FROM class_invitations WHERE code_hash IS NOT NULL AND used_count > 0').get().used_count, 3);
});

test('P5 same class name: two teachers both call their class 三年甲班 — the student sees two separate classes with different ids and data; neither teacher sees the other', async () => {
    const H = await makeHarness();
    const fx1 = buildFixture(); fx1.classes[0].name = '三年甲班';
    const fx2 = buildFixture(); fx2.classes[0].name = '三年甲班';
    fx2.students.find(s => s.id === 'cls-a-s4').name = '測試另一班的學生';
    const A = await seedClass(H, { fixture: fx1 });
    const B = await seedClass(H, { account: TEACHER_B, fixture: fx2 });
    assert.notEqual(A.classKey, B.classKey);
    const X = await H.activate(A.accounts.get('cls-a-s1'));
    assert.equal((await H.t(B.token, 'POST', `/api/teacher/classes/${B.classKey}/accounts/${mid(B, 'cls-a-s4')}/remove`, {})).statusCode, 200);
    const cc = (await H.t(B.token, 'POST', `/api/teacher/classes/${B.classKey}/claim-codes`, { students: [{ localStudentId: 'cls-a-s4' }] })).json().codes[0];
    const mB = (await H.s(X, 'POST', '/api/student/redeem', { code: cc.code })).json().id;
    const me = (await H.s(X, 'GET', '/api/student/me')).json();
    assert.deepEqual(me.classes.map(c => c.className), ['三年甲班', '三年甲班']);
    assert.equal(new Set(me.classes.map(c => c.id)).size, 2);
    const dA = (await H.s(X, 'GET', `/api/student/classes/${mid(A, 'cls-a-s1')}/dashboard`)).json();
    const dB = (await H.s(X, 'GET', `/api/student/classes/${mB}/dashboard`)).json();
    assert.deepEqual([dA.me.name, dB.me.name], ['測試王小明', '測試另一班的學生']);
    // 同名不會讓老師的列表混在一起
    const listA = (await H.t(A.token, 'GET', `/api/teacher/classes/${A.classKey}/accounts`)).json();
    assert.ok(!JSON.stringify(listA).includes(mB), 'teacher A does not see the membership in teacher B’s class');
});

test('P5 backup: a v5 database with multi-class data (memberships, invitations, requests, claim codes, care) restores row for row, and the restored copy signs in and serves the same classes', async () => {
    const { H, X, M } = await xInThree();
    const C2 = await H.t((await H.teacherSession()), 'POST', '/api/teacher/classes', { localClassId: 'cls-extra', name: '合成備份班' });
    const k2 = C2.json().classKey;
    const tA = await H.teacherSession();
    await H.t(tA, 'POST', `/api/teacher/classes/${k2}/invitations`, {});
    await H.t(tA, 'POST', `/api/teacher/classes/${k2}/claim-codes`, { students: [{ localStudentId: 'x-1' }] });
    await H.s(X, 'POST', `/api/student/classes/${M.A}/care`, { itemId: 'land-01', action: 'feed', idempotencyKey: key('bk') });
    const dir = mkdtempSync(join(tmpdir(), 'fhes-p5-'));
    try {
        const live = join(dir, 'live.db');
        writeFileSync(live, H.db.serialize());
        const bkKey = randomBytes(32);
        const r = await backup({ dbPath: live, dir: join(dir, 'bk'), key: bkKey });
        const target = join(dir, 'restored.db');
        const chk = restore({ file: r.file, target, key: bkKey });
        assert.deepEqual([chk.ok, chk.version], [true, SCHEMA_VERSION]);
        for (const s of ['測試王小明', '合成備份班', 'argon2id']) assert.ok(!readFileSync(r.file).includes(Buffer.from(s)), `backup leaks ${s}`);
        const db2 = openDb(target);
        assert.equal(snapshot(db2), snapshot(H.db), 'every table comes back row for row');
        // 還原的資料庫可以直接上線：X 用同一組密碼登入，看到同樣三個班
        const keys = await testKeys();
        const app2 = buildApp({ db: db2, now: () => H.clock.t, jwks: async () => keys.jwks,
            config: { clientId: TEST_CLIENT_ID, teacherOrigins: [TEACHER_ORIGIN], teacherAllow: [TEACHER_A.email, '@example.test'], studentOrigins: [STUDENT_ORIGIN], ipSalt: 'test-salt-0123456789', cookieSecure: true, adminEmails: [ADMIN.email] } });
        await app2.ready();
        const lr = await app2.inject({ method: 'POST', url: '/api/student/login', headers: { origin: STUDENT_ORIGIN }, payload: { username: X.username, password: X.password } });
        assert.equal(lr.statusCode, 200);
        const c = lr.cookies.find(x => x.name === '__Host-fhes_sid');
        const me = (await app2.inject({ method: 'GET', url: '/api/student/me', headers: { cookie: `${c.name}=${c.value}` } })).json();
        assert.deepEqual(me.classes.map(x => x.id).sort(), Object.values(M).sort());
        await app2.close(); db2.close();
    } finally { try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows 檔案鎖 */ } }
});

test('P5 SQL injection: SQL-looking input in every free-text field and path is stored or refused as plain data; the database stays intact', async () => {
    const H = await makeHarness();
    const A = await seedClass(H);
    const X = await H.activate(A.accounts.get('cls-a-s1'));
    const evil = ["' OR '1'='1", "x'); DROP TABLE users;--", '"; DELETE FROM student_accounts; --', "1 UNION SELECT password_hash FROM password_credentials--", '%', '_'];
    const counts = () => TABLES.map(t => H.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n).join();
    const before = counts();
    const statuses = [];
    for (const e of evil) {
        statuses.push((await H.login(e, e)).res.statusCode);
        statuses.push((await H.s(X, 'POST', '/api/student/redeem', { code: e, displayName: e })).statusCode);
        statuses.push((await H.s(X, 'GET', `/api/student/classes/${encodeURIComponent(e)}/dashboard`)).statusCode);
        statuses.push((await H.s(X, 'POST', `/api/student/classes/${mid(A, 'cls-a-s1')}/care`, { itemId: e, action: 'feed', idempotencyKey: key('sqli') })).statusCode);
        statuses.push((await H.t(A.token, 'GET', `/api/teacher/classes/${encodeURIComponent(e)}/accounts`)).statusCode);
        statuses.push((await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/claim-codes`, { students: [{ localStudentId: e }] })).statusCode);
    }
    assert.ok(statuses.every(s => s < 500), `server errors: ${statuses.join()}`);
    assert.ok(statuses.filter(s => s === 200).length >= evil.length, 'claim codes for an odd local id are just data');
    assert.equal(counts().split(',').slice(0, 7).join(), before.split(',').slice(0, 7).join(), 'no users, accounts or classes appeared or vanished');
    // 班級名稱照原樣存、照原樣回傳
    const name = "三年'甲'班\"; DROP TABLE classes;--";
    const cr = await H.t(A.token, 'POST', '/api/teacher/classes', { localClassId: "cls-'x", name });
    assert.equal(cr.statusCode, 200, cr.body);
    assert.equal(H.db.prepare('SELECT name FROM classes WHERE id = ?').get(cr.json().classId ?? H.db.prepare("SELECT id FROM classes WHERE local_class_id = ?").get("cls-'x").id).name, name);
    assert.equal(H.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal((await H.s(X, 'GET', '/api/student/me')).statusCode, 200);
});

test('P5 SQL guard: every SQL statement in the server is a fixed string; the only interpolations are named constants (never request data)', () => {
    // MEMBER_SELECT：固定的 SELECT 開頭。db.mjs 的 q、m.sql：遷移程式裡寫死的 SQL（對帳用的 COUNT、各版本的遷移腳本）
    const ALLOWED = new Set(['server/src/app.mjs: MEMBER_SELECT', 'server/src/db.mjs: non-literal q', 'server/src/db.mjs: non-literal m.sql']);
    const files = ['server/src/app.mjs', 'server/src/db.mjs', 'server/admin.mjs', 'server/backup.mjs', 'server/main.mjs'];
    const found = [];
    for (const f of files) {
        const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
        for (const m of src.matchAll(/db\.(prepare|exec)\(\s*`([^`]*)`/g)) {
            for (const v of m[2].matchAll(/\$\{([^}]*)\}/g)) found.push(`${f}: ${v[1].trim()}`);
        }
        // prepare/exec 的參數不是字面字串（例如變數或字串相加）也要列出來
        for (const m of src.matchAll(/db\.(prepare|exec)\(\s*([^`'"\s)][^,)]*)/g)) found.push(`${f}: non-literal ${m[2].trim()}`);
    }
    const bad = found.filter(x => !ALLOWED.has(x));
    assert.ok(found.length >= 2, 'the scan sees the known constants (it is reading the files)');
    assert.deepEqual(bad, [], 'string-built SQL found');
});

test('P5 route sweep: every state-changing route refuses a request without the right credentials (no Bearer / no CSRF / wrong Origin)', async () => {
    const H = await makeHarness();
    const A = await seedClass(H);
    const X = await H.activate(A.accounts.get('cls-a-s1'));
    const m = mid(A, 'cls-a-s1');
    const src = readFileSync(new URL('../server/src/app.mjs', import.meta.url), 'utf8');
    const routes = new Set();
    for (const r of src.matchAll(/app\.(post|put|delete|patch)\(\s*[`'](\/api\/[^`']+)[`']/g)) routes.add(`${r[1].toUpperCase()} ${r[2]}`);
    for (const r of src.matchAll(/method: '(POST|PUT|DELETE|PATCH)', url: [`'](\/api\/[^`']+)[`']/g)) routes.add(`${r[1]} ${r[2]}`);
    for (const r of src.matchAll(/studentRoute\('(POST|PUT|DELETE)', '([^']+)'/g)) { routes.add(`${r[1]} /api/student/${r[2]}`); routes.add(`${r[1]} /api/student/classes/:memberId/${r[2]}`); }
    for (const p of ['disable', 'enable']) routes.add(`POST /api/teacher/classes/:classKey/accounts/:accountId/${p}`);
    for (const p of ['suspend', 'unsuspend']) routes.add(`POST /api/admin/teachers/:teacherId/${p}`);
    const teacherId = H.db.prepare('SELECT id FROM teachers').get().id;
    const fill = (u) => u.replace(':classKey', A.classKey).replace(':memberId', m).replace(':accountId', m).replace(':teacherId', teacherId).replace(/:\w+/g, 'x-1');
    const before = snapshot(H.db);
    const tested = [];
    for (const r of routes) {
        if (r.includes('${')) continue;
        const [method, path] = r.split(' ');
        const url = fill(path);
        const tries = path.startsWith('/api/student/')
            ? [{ cookie: X.cookie, origin: STUDENT_ORIGIN }, { cookie: X.cookie, origin: 'https://evil.example.test', 'x-fhes-csrf': X.csrf }]          // 沒有 CSRF；別的網站
            : [{ origin: TEACHER_ORIGIN }, { authorization: `Bearer ${A.token}`, origin: 'https://evil.example.test' },                             // 沒有 Bearer；別的網站
                ...(path.startsWith('/api/admin/') ? [{ authorization: `Bearer ${A.token}`, origin: TEACHER_ORIGIN }] : [])];                     // 老師的 token 不是管理員
        for (const headers of tries) {
            const x = await H.app.inject({ method, url, headers, payload: {} });
            assert.ok(x.statusCode >= 400 && x.statusCode < 500, `${r} ${JSON.stringify(Object.keys(headers))} → ${x.statusCode} ${x.body}`);
        }
        tested.push(r);
    }
    assert.equal(snapshot(H.db), before, 'no route changed any data');
    assert.equal(H.db.prepare('SELECT status FROM teachers WHERE id = ?').get(teacherId).status, 'active');
    assert.ok(tested.length >= 35, `only ${tested.length} routes found: the sweep is not seeing the server’s routes`);
    // 沒有被打斷：X 還能照常使用
    assert.equal((await H.s(X, 'GET', `/api/student/classes/${m}/dashboard`)).statusCode, 200);
});

test('P5 rollback drill (synthetic, temp files): back up a v2 database, upgrade to v5, the old program refuses the upgraded file, restoring the backup gives the exact v2 data, and upgrading the restored copy again still signs in', async () => {
    const { hashPassword } = await import('../server/src/passwords.mjs');
    const { migrate, migrationsUpTo, SchemaTooNewError } = await import('../server/src/db.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'fhes-p5rb-'));
    const T0 = Date.parse('2026-11-20T09:00:00+08:00');
    try {
        // 1. 目前正式版本的資料庫格式（v2）＋合成資料
        const live = join(dir, 'live.db');
        const v2 = openDb(live, { upTo: 2 });
        v2.prepare("INSERT INTO teachers VALUES ('t_aaaa', 'acct-hash-a', ?)").run(T0);
        v2.prepare("INSERT INTO classes (id, teacher_id, local_class_id, name, created_at) VALUES ('c_aaaaaaaaaa', 't_aaaa', 'cls-1', '合成回滾班', ?)").run(T0);
        v2.prepare('INSERT INTO student_accounts (id, class_id, local_student_id, username, password_hash, must_change, status, created_at, updated_at, is_helper) VALUES (?,?,?,?,?,?,?,?,?,?)')
            .run('s_a1xxxxxxxx', 'c_aaaaaaaaaa', 'st-1', 'aaa1111', await hashPassword('Old-Password-77'), 0, 'active', T0, T0, 1);
        v2.prepare("INSERT INTO student_projections VALUES ('c_aaaaaaaaaa', 'st-1', 1, '{\"name\":\"合成一號\",\"seat\":1}', 1)").run();
        const dumpV2 = (db) => JSON.stringify(['teachers', 'classes', 'student_accounts', 'student_projections'].map(t => db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()));
        const before = dumpV2(v2);
        v2.close();
        // 2. 升級前備份（加密）
        const bkKey = randomBytes(32);
        const bk = await backup({ dbPath: live, dir: join(dir, 'bk'), key: bkKey });
        // 3. 換新程式：自動升到 v5，之後寫入新格式的資料
        const up = openDb(live);
        assert.equal(up.pragma('user_version', { simple: true }), SCHEMA_VERSION);
        up.prepare("INSERT INTO class_invitations (id, class_id, code_hash, created_at, expires_at, max_uses) VALUES ('iv_rollback', 'c_aaaaaaaaaa', 'h', ?, ?, 5)").run(T0, T0 + 1e9);
        // 4. 程式退回舊版：舊程式看到 v5 檔案就停，不會寫壞
        assert.throws(() => migrate(up, migrationsUpTo(2)), SchemaTooNewError);
        up.close();
        // 5. 還原升級前的備份 → 和升級前一模一樣的 v2 資料
        const restored = join(dir, 'restored.db');
        const chk = restore({ file: bk.file, target: restored, key: bkKey });
        assert.deepEqual([chk.ok, chk.version], [true, 2]);
        const old = openDb(restored, { upTo: 2 });
        assert.equal(old.pragma('user_version', { simple: true }), 2);
        assert.equal(dumpV2(old), before, 'the restored file is the pre-upgrade data, row for row');
        old.close();
        // 6. 再升級一次（重新上線新版）：舊帳密照樣登入
        const again = openDb(restored);
        const keys = await testKeys();
        const app = buildApp({ db: again, now: () => T0 + 3600_000, jwks: async () => keys.jwks,
            config: { clientId: TEST_CLIENT_ID, teacherOrigins: [TEACHER_ORIGIN], teacherAllow: ['@example.test'], studentOrigins: [STUDENT_ORIGIN], ipSalt: 'test-salt-0123456789', cookieSecure: true } });
        await app.ready();
        const r = await app.inject({ method: 'POST', url: '/api/student/login', headers: { origin: STUDENT_ORIGIN }, payload: { username: 'aaa1111', password: 'Old-Password-77' } });
        assert.equal(r.statusCode, 200, r.body);
        await app.close(); again.close();
    } finally { try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows 檔案鎖 */ } }
});

// ------------------------------------------------------------------ 獨立審查的回歸測試
const KID = Object.freeze({ sub: '300000000000000000001', email: 'attacker.kid@example.test', name: '合成攻擊者' });
const gLogin = async (H, account) => H.app.inject({ method: 'POST', url: '/api/student/google', headers: { origin: STUDENT_ORIGIN }, payload: { ...await H.idToken({ account }) } });

test('review #1: an admin-approved reset removes a Google account someone linked to the student, and Google sign-in never skips a required password change', async () => {
    const H = await makeHarness({ config: { studentGoogle: true } });
    const A = await seedClass(H);
    const acc = A.accounts.get('cls-a-s1');
    const X = await H.activate(acc);
    const userId = H.db.prepare('SELECT user_id FROM password_credentials WHERE username = ?').get(acc.username).user_id;
    // 有人知道了 X 的密碼，連結他自己的 Google
    assert.equal((await H.s(X, 'POST', '/api/student/identities/google', { ...await H.idToken({ account: KID }), currentPassword: X.password })).statusCode, 200);
    const kidRow = H.db.prepare("SELECT * FROM auth_identities WHERE provider = 'google' AND user_id = ?").get(userId);
    assert.equal((await gLogin(H, KID)).statusCode, 200);
    // 老師送出重設、管理員核准 → Google 連結解除，攻擊者的 Google 登入不再通
    const rq = (await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/accounts/${acc.accountId}/reset-request`, {})).json();
    const adm = await H.adminSession();
    const ok = (await H.t(adm, 'POST', `/api/admin/reset-requests/${rq.requestId}/approve`, {})).json();
    assert.equal(ok.googleUnlinked, true);
    assert.equal(H.db.prepare("SELECT COUNT(*) n FROM auth_identities WHERE provider = 'google' AND user_id = ?").get(userId).n, 0);
    assert.equal((await gLogin(H, KID)).json().error, 'not_linked', 'the attacker’s Google no longer opens the account');
    // 第二道防線：帳密還必須先改（must_change）時有 Google 連結 → Google 登入只拿到「先改密碼」的工作階段，看不到班級
    H.db.prepare('INSERT INTO auth_identities (' + Object.keys(kidRow).join(', ') + ') VALUES (' + Object.keys(kidRow).map(() => '?').join(', ') + ')').run(...Object.values(kidRow));
    const g2 = await gLogin(H, KID);
    assert.equal(g2.statusCode, 200, g2.body);
    const c = g2.cookies.find(x => x.name === '__Host-fhes_sid');
    const sess = { cookie: `${c.name}=${c.value}`, csrf: g2.json().csrf };
    assert.equal((await H.s(sess, 'GET', '/api/student/me')).json().mustChangePassword, true);
    assert.equal((await H.s(sess, 'GET', `/api/student/classes/${acc.accountId}/dashboard`)).statusCode, 403, 'no class data before the new password is set');
});

test('review #2: three parallel batches of 80 new accounts never put more than 80 in a class; per-day caps stop open-signup abuse of accounts, claim codes and invitations', async () => {
    const H = await makeHarness();
    const token = await H.teacherSession();
    const { classKey } = (await H.t(token, 'POST', '/api/teacher/classes', { localClassId: 'cls-race', name: '合成上限班' })).json();
    const batch = (p) => ({ students: Array.from({ length: 80 }, (_, i) => ({ localStudentId: `${p}-${i}` })) });
    const rs = await Promise.all(['a', 'b', 'c'].map(p => H.t(token, 'POST', `/api/teacher/classes/${classKey}/accounts`, batch(p))));
    const n = H.db.prepare("SELECT COUNT(*) n FROM student_accounts WHERE class_id = ? AND status = 'active'").get(classKey).n;
    assert.equal(n, 80, `class has ${n} members (statuses ${rs.map(r => r.statusCode)})`);
    assert.equal(rs.reduce((s, r) => s + (r.statusCode === 200 ? r.json().created.length : 0), 0), 80, 'every created account is really in the class');
    // 每日上限（帳號 300、綁定碼 300、每班邀請碼 20）
    const k2 = [];
    for (let i = 0; i < 4; i++) k2.push((await H.t(token, 'POST', '/api/teacher/classes', { localClassId: `cls-cap-${i}`, name: `合成${i}` })).json().classKey);
    const made = [];
    for (const k of k2) made.push((await H.t(token, 'POST', `/api/teacher/classes/${k}/accounts`, batch(k))).statusCode);
    assert.deepEqual(made, [200, 200, 429, 429], 'accounts: 80 + 80 + 80 = 240 made today; another 80 would pass 300');
    const cc = [];
    for (let i = 0; i < 5; i++) cc.push((await H.t(token, 'POST', `/api/teacher/classes/${k2[3]}/claim-codes`, batch(`cc${i}`))).statusCode);
    assert.deepEqual(cc, [200, 200, 200, 429, 429], 'claim codes: 240 fine, 320 refused');
    const inv = [];
    for (let i = 0; i < 25; i++) {
        const r = await H.t(token, 'POST', `/api/teacher/classes/${k2[3]}/invitations`, {});
        inv.push(r.statusCode);
        if (r.statusCode === 200) await H.t(token, 'POST', `/api/teacher/classes/${k2[3]}/invitations/${r.json().id}/revoke`, {});
    }
    assert.deepEqual([inv.filter(s => s === 200).length, inv.slice(20).every(s => s === 429)], [20, true]);
    H.advance(24 * 3600_000 + 1000);
    const t2 = await H.teacherSession();
    assert.equal((await H.t(t2, 'POST', `/api/teacher/classes/${k2[3]}/invitations`, {})).statusCode, 200, 'a new day');
});

test('review #4: a student the teacher rejected cannot re-request with the same class’s invitation (no draining the code or the queue)', async () => {
    const H = await makeHarness();
    const A = await seedClass(H);
    const B = await seedClass(H, { account: TEACHER_B });
    const inv = (await H.t(B.token, 'POST', `/api/teacher/classes/${B.classKey}/invitations`, { maxUses: 5 })).json();
    const X = await H.activate(A.accounts.get('cls-a-s1'));
    assert.equal((await H.s(X, 'POST', '/api/student/redeem', { code: inv.code, displayName: '合成甲' })).statusCode, 200);
    const id = (await H.t(B.token, 'GET', `/api/teacher/classes/${B.classKey}/join-requests`)).json().requests[0].id;
    assert.equal((await H.t(B.token, 'POST', `/api/teacher/classes/${B.classKey}/join-requests/${id}/reject`, {})).statusCode, 200);
    for (let i = 0; i < 5; i++) assert.equal((await H.s(X, 'POST', '/api/student/redeem', { code: inv.code, displayName: '合成甲' })).json().error, 'rejected');
    assert.equal(H.db.prepare('SELECT used_count FROM class_invitations WHERE id = ?').get(inv.id).used_count, 1);
    assert.equal((await H.t(B.token, 'GET', `/api/teacher/classes/${B.classKey}/join-requests`)).json().requests.length, 0);
    // 30 天後可以再申請
    H.advance(31 * 86400_000);
    const X2 = await H.login(X.username, X.password);
    const inv2 = (await H.t(await H.teacherSession(TEACHER_B), 'POST', `/api/teacher/classes/${B.classKey}/invitations`, {})).json();
    assert.equal((await H.s(X2, 'POST', '/api/student/redeem', { code: inv2.code, displayName: '合成甲' })).statusCode, 200);
});
