// v6.5：管理員在管理頁直接加入／移除可以使用學生系統的老師（不用改伺服器設定）。合成帳號、記憶體資料庫。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHarness, TEACHER_A, TEACHER_ORIGIN } from './helpers/server-harness.mjs';
import { openDb, migrate, migrationsUpTo, SCHEMA_VERSION } from '../server/src/db.mjs';

const NEW_T = Object.freeze({ sub: '100000000000000000031', email: 'New.Teacher@school.example.org', name: '合成新老師' });
const DOMAIN_T = Object.freeze({ sub: '100000000000000000032', email: 'someone@district.example.edu', name: '合成網域老師' });
const PUBLIC_T = Object.freeze({ sub: '100000000000000000033', email: 'random.person@gmail.com', name: '合成路人' });
// 只有設定檔裡的 TEACHER_A（不用 @example.test 網域，才看得出名單的效果）
const harness = () => makeHarness({ config: { teacherAllow: [TEACHER_A.email] } });

const teacherLogin = async (H, account) => {
    const { credential, nonce } = await H.idToken({ account });
    return H.app.inject({ method: 'POST', url: '/api/teacher/session', headers: { origin: TEACHER_ORIGIN }, payload: { credential, nonce } });
};

test('v6.5 admin allowlist: an admin adds a teacher email from the admin page, that teacher can sign in; removing it blocks the next sign-in without deleting anything', async () => {
    const H = await harness();
    const adm = await H.adminSession();
    assert.equal((await teacherLogin(H, NEW_T)).statusCode, 403, 'not on the list yet');

    const add = await H.t(adm, 'POST', '/api/admin/teacher-allow', { entry: `  ${NEW_T.email}  ` });
    assert.equal(add.statusCode, 200, add.body);
    assert.equal(add.json().entry, NEW_T.email.toLowerCase(), 'stored trimmed and lower-case');
    const list = (await H.t(adm, 'GET', '/api/admin/teacher-allow')).json();
    assert.equal(list.signupMode, 'allowlist');
    assert.deepEqual(list.entries.map(e => [e.entry, e.source]), [[TEACHER_A.email, 'config'], [NEW_T.email.toLowerCase(), 'admin']]);

    const ok = await teacherLogin(H, NEW_T);
    assert.equal(ok.statusCode, 200, ok.body);
    const token = ok.json().token;
    assert.equal((await H.t(token, 'POST', '/api/teacher/classes', { localClassId: 'cls-new-1', name: '合成新班' })).statusCode, 200);

    const rm = await H.t(adm, 'POST', '/api/admin/teacher-allow/remove', { entry: NEW_T.email.toUpperCase() });
    assert.equal(rm.statusCode, 200, rm.body);
    assert.equal((await teacherLogin(H, NEW_T)).statusCode, 403, 'removed → can no longer sign in');
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM classes').get().n, 1, 'the teacher’s class is not deleted');
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM teachers').get().n, 1, 'the teacher record is not deleted');

    const actions = H.db.prepare("SELECT action, actor_kind, detail FROM audit_events WHERE action LIKE 'teacher_allow.%' ORDER BY id").all();
    assert.deepEqual(actions.map(a => [a.action, a.actor_kind, JSON.parse(a.detail).entry]),
        [['teacher_allow.add', 'admin', NEW_T.email.toLowerCase()], ['teacher_allow.remove', 'admin', NEW_T.email.toLowerCase()]]);
});

test('v6.5 admin allowlist: a school domain admits everyone on it; public mail domains, junk and duplicates are refused', async () => {
    const H = await harness();
    const adm = await H.adminSession();
    assert.equal((await H.t(adm, 'POST', '/api/admin/teacher-allow', { entry: '@district.example.edu' })).statusCode, 200);
    assert.equal((await teacherLogin(H, DOMAIN_T)).statusCode, 200, 'domain entry admits its teachers');
    assert.equal((await teacherLogin(H, { ...DOMAIN_T, sub: '100000000000000000034', email: 'x@evil-district.example.edu' })).statusCode, 403, 'a look-alike domain is not admitted');

    for (const entry of ['@gmail.com', '@GMAIL.com', '@yahoo.com.tw', '@hotmail.com', '@outlook.com', '@icloud.com']) {
        const r = await H.t(adm, 'POST', '/api/admin/teacher-allow', { entry });
        assert.equal(r.statusCode, 400, `${entry} → ${r.statusCode}`);
        assert.equal(r.json().error, 'bad_entry');
    }
    assert.equal((await teacherLogin(H, PUBLIC_T)).statusCode, 403, 'nobody got in through a public domain');
    for (const entry of ['gmail', 'no-at-sign.example.org', '@', '@nodot', 'a@b', 'two@@x.example.org', 'sp ace@x.example.org', "x'--@x.example.org", '<b>@x.example.org']) {
        assert.equal((await H.t(adm, 'POST', '/api/admin/teacher-allow', { entry })).statusCode, 400, entry);
    }
    assert.equal((await H.t(adm, 'POST', '/api/admin/teacher-allow', { entry: 'x'.repeat(300) })).statusCode, 400, 'too long');
    assert.equal((await H.t(adm, 'POST', '/api/admin/teacher-allow', { entry: 'a@x.example.org', extra: 1 })).statusCode, 400, 'extra fields refused');
    // 已在名單（管理頁或設定檔）→ 409
    assert.equal((await H.t(adm, 'POST', '/api/admin/teacher-allow', { entry: '@District.Example.edu' })).statusCode, 409);
    assert.equal((await H.t(adm, 'POST', '/api/admin/teacher-allow', { entry: TEACHER_A.email })).statusCode, 409);
    // 設定檔的項目不能從管理頁移除；不存在的 → 404
    const cfg = await H.t(adm, 'POST', '/api/admin/teacher-allow/remove', { entry: TEACHER_A.email });
    assert.equal(cfg.statusCode, 409); assert.equal(cfg.json().error, 'config_entry');
    assert.equal((await teacherLogin(H, TEACHER_A)).statusCode, 200, 'config entry still works');
    assert.equal((await H.t(adm, 'POST', '/api/admin/teacher-allow/remove', { entry: 'nobody@x.example.org' })).statusCode, 404);
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM teacher_allow').get().n, 1);
});

test('v6.5 admin allowlist: only the platform admin can read or change the list (teachers, no token, wrong origin are refused)', async () => {
    const H = await harness();
    const teacher = await H.teacherSession(TEACHER_A);
    const tries = [
        { authorization: `Bearer ${teacher}`, origin: TEACHER_ORIGIN },          // 老師不是管理員
        { origin: TEACHER_ORIGIN },                                             // 沒有 token
        { authorization: `Bearer ${teacher}`, origin: 'https://evil.example.test' },
    ];
    for (const headers of tries) {
        assert.ok([401, 403].includes((await H.app.inject({ method: 'GET', url: '/api/admin/teacher-allow', headers })).statusCode));
        assert.ok([401, 403].includes((await H.app.inject({ method: 'POST', url: '/api/admin/teacher-allow', headers, payload: { entry: NEW_T.email } })).statusCode));
        assert.ok([401, 403].includes((await H.app.inject({ method: 'POST', url: '/api/admin/teacher-allow/remove', headers, payload: { entry: TEACHER_A.email } })).statusCode));
    }
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM teacher_allow').get().n, 0);
    assert.equal((await teacherLogin(H, NEW_T)).statusCode, 403);
});

test('v6.5 admin allowlist: open signup mode reports itself; the list endpoints still work', async () => {
    const H = await makeHarness({ config: { teacherAllow: [], teacherSignup: 'open' } });
    const adm = await H.adminSession();
    const list = (await H.t(adm, 'GET', '/api/admin/teacher-allow')).json();
    assert.deepEqual([list.signupMode, list.entries], ['open', []]);
});

test('v6.5 migration: a v5 database upgrades to v6 with an empty teacher_allow table and no other change', () => {
    const db = openDb(':memory:', { upTo: 5 });
    assert.equal(db.pragma('user_version', { simple: true }), 5);
    db.prepare("INSERT INTO users (id, created_at, updated_at, kind) VALUES ('u-old-1', 1, 1, 'staff')").run();
    migrate(db);
    assert.equal(db.pragma('user_version', { simple: true }), SCHEMA_VERSION);
    assert.equal(SCHEMA_VERSION, 6);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM teacher_allow').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 1);
    assert.throws(() => db.prepare("INSERT INTO teacher_allow (entry, created_at) VALUES ('Upper@X.example.org', 1)").run(), /CHECK/);
    assert.equal(migrationsUpTo(6).length, 6);
    db.close();
});
