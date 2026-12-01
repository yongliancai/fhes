// 隱私（上線學生 Google 登入前）：老師刪除班級、管理員依申請完整刪除一位學生、稽核紀錄保存 365 天。
// 刪除是真的刪（資料列不在了），而且只刪該刪的：別位老師的班級、同一位學生在別班的資料都不受影響。全部合成資料、記憶體資料庫。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHarness, seedClass, TEACHER_B, STUDENT_ORIGIN } from './helpers/server-harness.mjs';

const DAY = 86400_000;
const KID1 = Object.freeze({ sub: '200000000000000000011', email: 'kid.privacy@example.test', name: '合成學生' });
const COOKIE = '__Host-fhes_sid';

const removeLocal = (H, C, sid) => H.t(C.token, 'POST', `/api/teacher/classes/${C.classKey}/accounts/${C.accounts.get(sid).accountId}/remove`, {});
/** X（甲班 cls-a-s1）也用綁定碼加入乙班（佔用乙班 cls-a-s4 的位置） */
const joinB = async (H, B, X) => {
    await removeLocal(H, B, 'cls-a-s4');
    const [cc] = (await H.t(B.token, 'POST', `/api/teacher/classes/${B.classKey}/claim-codes`, { students: [{ localStudentId: 'cls-a-s4' }] })).json().codes;
    const r = await H.s(X, 'POST', '/api/student/claim', { code: cc.code });
    assert.equal(r.statusCode, 200);
    return r.json().id;
};
/** 資料庫裡所有帶 class_id 的資料表，這個班還剩幾列 */
const rowsOfClass = (H, classId) => Object.fromEntries(['student_accounts', 'student_projections', 'group_projections', 'group_care_events', 'hw_registrations', 'join_requests', 'class_invitations', 'claim_codes']
    .map(t => [t, H.db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE class_id = ?`).get(classId).n]));
const userOf = (H, username) => H.db.prepare('SELECT user_id FROM password_credentials WHERE username = ?').get(username)?.user_id;

test('teacher deletes a class: every row of that class is gone, accounts that only existed for it are deleted, other classes and the same student elsewhere are untouched', async () => {
    const H = await makeHarness();
    const A = await seedClass(H);
    const B = await seedClass(H, { account: TEACHER_B });
    const X = await H.activate(A.accounts.get('cls-a-s1'));          // 甲班＋乙班
    const Y = await H.activate(A.accounts.get('cls-a-s2'));          // 只有甲班
    const W = await H.activate(B.accounts.get('cls-a-s5'));          // 乙班學生，對甲班有待審的加入申請
    const xInB = await joinB(H, B, X);
    // 甲班的各種資料：照顧、小老師登記、邀請碼與加入申請、重設申請、未使用的綁定碼
    assert.equal((await H.s(Y, 'POST', '/api/student/care', { itemId: 'land-01', action: 'feed', idempotencyKey: 'privacy-care-1' })).statusCode, 200);
    await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/accounts/${A.accounts.get('cls-a-s3').accountId}/helper`, { helper: true });
    const helper = await H.activate(A.accounts.get('cls-a-s3'));
    assert.equal((await H.s(helper, 'POST', '/api/student/helper/register', { assignmentId: 'hw-a2', state: 'missing', idempotencyKey: 'privacy-reg-1', studentIds: ['cls-a-s1'] })).statusCode, 200);
    const inv = (await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/invitations`, {})).json();
    assert.equal((await H.s(W, 'POST', '/api/student/join', { code: inv.code, displayName: '合成申請人' })).statusCode, 200);
    assert.equal((await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/accounts/${A.accounts.get('cls-a-s2').accountId}/reset-request`, {})).statusCode, 200);
    await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/claim-codes`, { students: [{ localStudentId: 'cls-a-s6' }] });
    const before = rowsOfClass(H, A.classKey);
    for (const t of ['student_accounts', 'student_projections', 'group_care_events', 'hw_registrations', 'join_requests', 'class_invitations']) assert.ok(before[t] > 0, `fixture has ${t}`);
    const bBefore = rowsOfClass(H, B.classKey);

    // 別位老師不能刪；學生不能刪
    const tB = B.token;
    assert.equal((await H.t(tB, 'POST', `/api/teacher/classes/${A.classKey}/delete`, {})).statusCode, 404);
    assert.ok([401, 403].includes((await H.s(Y, 'POST', `/api/teacher/classes/${A.classKey}/delete`, {})).statusCode));
    assert.deepEqual(rowsOfClass(H, A.classKey), before, 'nothing changed after refused attempts');

    const r = await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/delete`, {});
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().deleted, true);
    assert.ok(Object.values(rowsOfClass(H, A.classKey)).every(n => n === 0), JSON.stringify(rowsOfClass(H, A.classKey)));
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM classes WHERE id = ?').get(A.classKey).n, 0);
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM password_credentials WHERE issued_by_class_id = ?').get(A.classKey).n, 0);
    assert.deepEqual(H.db.pragma('foreign_key_check'), []);

    // 只在甲班的帳號被刪：不能登入、資料庫沒有帳號名稱
    assert.equal((await H.login(Y.username, Y.password)).res.statusCode, 401);
    assert.equal(userOf(H, Y.username), undefined);
    assert.equal((await H.s(Y, 'GET', '/api/student/me')).statusCode, 401, 'their open session ends too');
    // X 還在乙班：照常登入，只看到乙班
    const x2 = await H.login(X.username, X.password);
    assert.equal(x2.res.statusCode, 200);
    assert.deepEqual((await H.s(x2, 'GET', '/api/student/me')).json().classes.map(c => c.id), [xInB]);
    // W 沒受影響（待審的申請跟著班級刪掉）
    assert.equal((await H.login(W.username, W.password)).res.statusCode, 200);
    assert.deepEqual(rowsOfClass(H, B.classKey), bBefore, 'teacher B’s class is untouched');
    // 甲班的路由一律 404；再發布會建立全新、空的班級
    assert.equal((await H.t(A.token, 'GET', `/api/teacher/classes/${A.classKey}/accounts`)).statusCode, 404);
    const again = (await H.t(A.token, 'POST', '/api/teacher/classes', { localClassId: 'cls-a', name: '甲班' })).json().classKey;
    assert.notEqual(again, A.classKey);
    assert.deepEqual((await H.t(A.token, 'GET', `/api/teacher/classes/${again}/accounts`)).json().accounts, []);
    // 稽核：有紀錄，只有數量，沒有名字或帳號名稱
    const ev = H.db.prepare("SELECT * FROM audit_events WHERE action = 'class.delete'").get();
    assert.ok(ev);
    assert.ok(!ev.detail.includes(Y.username) && !ev.detail.includes('合成'), ev.detail);
});

test('admin deletes one student on request: found by username or member ID, every class membership, password, Google link and session are gone; staff cannot be deleted', async () => {
    const H = await makeHarness({ config: { studentGoogle: true } });
    const A = await seedClass(H);
    const B = await seedClass(H, { account: TEACHER_B });
    const X = await H.activate(A.accounts.get('cls-a-s1'));
    assert.equal((await H.s(X, 'POST', '/api/student/care', { itemId: 'land-01', action: 'feed', idempotencyKey: 'privacy-care-2' })).statusCode, 200);
    await joinB(H, B, X);
    assert.equal((await H.s(X, 'POST', '/api/student/identities/google', { ...await H.idToken({ account: KID1 }), currentPassword: X.password })).statusCode, 200);
    const admin = await H.adminSession();
    const a = (method, url, payload, token = admin) => H.app.inject({ method, url, headers: { authorization: `Bearer ${token}`, origin: 'http://localhost:8765' }, ...(payload !== undefined ? { payload } : {}) });

    // 查詢：帳號名稱或成員 ID；只回帳號名稱、班級名稱和狀態
    const look = await a('POST', '/api/admin/students/lookup', { query: X.username });
    assert.equal(look.statusCode, 200);
    const v = look.json();
    assert.equal(v.username, X.username); assert.equal(v.google, true); assert.equal(v.classes.length, 2);
    assert.deepEqual(Object.keys(v).sort(), ['classes', 'google', 'userId', 'username']);
    assert.equal((await a('POST', '/api/admin/students/lookup', { query: A.accounts.get('cls-a-s1').accountId })).json().userId, v.userId);
    assert.equal((await a('POST', '/api/admin/students/lookup', { query: 'nobody-here' })).statusCode, 404);
    assert.equal((await a('POST', '/api/admin/students/lookup', { query: 'x y' })).statusCode, 400);
    // 老師不能用；老師或管理員的 user 不能被刪
    assert.equal((await a('POST', `/api/admin/students/${v.userId}/delete`, {}, A.token)).statusCode, 401);
    const staffId = H.db.prepare('SELECT user_id FROM teachers LIMIT 1').get().user_id;
    assert.equal((await a('POST', `/api/admin/students/${staffId}/delete`, {})).statusCode, 404);
    assert.ok(H.db.prepare('SELECT 1 FROM users WHERE id = ?').get(staffId));

    const r = await a('POST', `/api/admin/students/${v.userId}/delete`, {});
    assert.equal(r.statusCode, 200);
    for (const [t, col] of [['users', 'id'], ['password_credentials', 'user_id'], ['auth_identities', 'user_id'], ['student_accounts', 'user_id'], ['join_requests', 'user_id']])
        assert.equal(H.db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${col} = ?`).get(v.userId).n, 0, t);
    assert.equal(H.db.prepare("SELECT COUNT(*) n FROM sessions WHERE kind = 'student' AND subject_id = ?").get(v.userId).n, 0);
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM group_care_events WHERE account_id = ?').get(A.accounts.get('cls-a-s1').accountId).n, 0);
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM student_projections WHERE class_id = ? AND local_student_id = ?').get(A.classKey, 'cls-a-s1').n, 0);
    assert.deepEqual(H.db.pragma('foreign_key_check'), []);
    assert.equal((await H.login(X.username, X.password)).res.statusCode, 401);
    assert.equal((await H.s(X, 'GET', '/api/student/me')).statusCode, 401);
    const g = await H.app.inject({ method: 'POST', url: '/api/student/google', headers: { origin: STUDENT_ORIGIN }, payload: await H.idToken({ account: KID1 }) });
    assert.equal(g.json().error, 'not_linked', 'the Google account is no longer linked to anyone');
    assert.ok(!g.cookies.some(c => c.name === COOKIE));
    // 班上其他人不受影響；老師的清單沒有這位學生
    assert.equal((await H.t(A.token, 'GET', `/api/teacher/classes/${A.classKey}/accounts`)).json().accounts.length, A.accounts.size - 1);
    assert.equal((await a('POST', `/api/admin/students/${v.userId}/delete`, {})).statusCode, 404, 'deleting twice is a clean 404');
    assert.ok(H.db.prepare("SELECT 1 FROM audit_events WHERE action = 'student.delete' AND target = ?").get(v.userId));
});

test('audit events are kept 365 days, then removed automatically', async () => {
    const H = await makeHarness();
    await seedClass(H);
    const old = H.db.prepare('SELECT COUNT(*) n FROM audit_events').get().n;
    assert.ok(old > 0);
    H.advance(200 * DAY);
    await H.teacherSession();
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM audit_events').get().n, old + 1, 'still within 365 days');
    H.advance(170 * DAY);
    await H.teacherSession();
    const left = H.db.prepare('SELECT ts FROM audit_events').all();
    assert.equal(left.length, 2, 'only the two recent events remain');
    assert.ok(left.every(e => e.ts >= H.clock.t - 365 * DAY));
});
