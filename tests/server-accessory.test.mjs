// 批次 E2 後端：學生申請配件、取消、老師確認或拒絕（條件式更新）、14 天過期、每人 3 筆、限流、隔離與隱私（合成資料）
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHarness, seedClass, publish, TEACHER_B } from './helpers/server-harness.mjs';
import { buildFixture } from './helpers/v62-fixture.mjs';

const DAY = 86400_000;
const setup = async () => {
    const H = await makeHarness(); const A = await seedClass(H);
    const s2 = await H.activate(A.accounts.get('cls-a-s2'));     // 收藏帳戶 10 分
    const s1 = await H.activate(A.accounts.get('cls-a-s1'));     // 收藏帳戶 5 分
    let version = 1;
    /** 改投影再發布（模擬教師端寫了授予、改了價格之後重新發布） */
    const republish = async (mut) => { const p = structuredClone(A.projection); mut(p); A.projection = p; H.advance(1000); const r = await publish(H, A.token, A.classKey, p, ++version); assert.equal(r.statusCode, 200, r.body); };
    const me = (p, id = 'cls-a-s2') => p.students.find(s => s.studentId === id);
    return { H, A, s1, s2, republish, me };
};
const ask = (H, s, itemId, extra = {}) => H.s(s, 'POST', '/api/student/accessory-requests', { itemId, ...extra });
const view = async (H, s) => (await H.s(s, 'GET', '/api/student/accessories')).json();
const list = (H, A) => H.t(A.token, 'GET', `/api/teacher/classes/${A.classKey}/accessory-requests`);
const approve = (H, A, id, body = { charged: 10, free: false }) => H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/accessory-requests/${id}/approve`, body);
const reject = (H, A, id, reason = 'teacher') => H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/accessory-requests/${id}/reject`, { reason });

test('v7 migration adds an empty accessory_requests table', async () => {
    const { H } = await setup();
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM accessory_requests').get().n, 0);
});

test('student request: price from the published prices, points held while pending, replay-safe, cancel gives them back', async () => {
    const { H, s2 } = await setup();
    const v0 = await view(H, s2);
    assert.deepEqual([v0.enabled, v0.balance, v0.reserved, v0.available, v0.owned, v0.requests], [true, 10, 0, 10, [], []]);
    assert.deepEqual(v0.costs, { common: 10, rare: 20, epic: 35, legendary: 60 });
    const r = await ask(H, s2, 'acc-head-01');
    assert.equal(r.statusCode, 200, r.body);
    const req = r.json();
    assert.deepEqual([req.status, req.price, req.replay], ['pending', 10, false]);
    assert.match(req.id, /^ar_/);
    const again = (await ask(H, s2, 'acc-head-01')).json();
    assert.deepEqual([again.id, again.replay], [req.id, true], 'pressing twice keeps one request');
    assert.equal((await view(H, s2)).available, 0);
    const poor = await ask(H, s2, 'acc-face-01');
    assert.deepEqual([poor.statusCode, poor.json().error], [409, 'balance'], 'held points cannot be spent twice');
    const c = await H.s(s2, 'POST', '/api/student/accessory-requests/cancel', { requestId: req.id });
    assert.deepEqual([c.statusCode, c.json().status], [200, 'cancelled']);
    assert.equal((await H.s(s2, 'POST', '/api/student/accessory-requests/cancel', { requestId: req.id })).json().replay, true);
    assert.equal((await view(H, s2)).available, 10);
    assert.equal((await ask(H, s2, 'acc-face-01')).statusCode, 200);
    // 學生不能指定價格、學生 ID 或狀態；不明的配件 → 404；動物不是配件
    for (const extra of [{ price: 0 }, { studentId: 'cls-a-s1' }, { status: 'approved' }]) assert.equal((await ask(H, s2, 'acc-hand-01', extra)).statusCode, 400);
    assert.equal((await ask(H, s2, 'acc-nope-01')).statusCode, 404);
    assert.equal((await ask(H, s2, 'land-01')).statusCode, 404);
    assert.equal((await H.s({ ...s2, csrf: 'wrong-csrf-token-value' }, 'POST', '/api/student/accessory-requests', { itemId: 'acc-hand-01' })).statusCode, 403);
    assert.equal((await H.s(s2, 'POST', '/api/student/accessory-requests', { itemId: 'acc-hand-01' }, { origin: 'https://evil.invalid' })).statusCode, 403);
    const actions = H.db.prepare("SELECT action FROM audit_events WHERE action LIKE 'accessory.%' ORDER BY id").all().map(x => x.action);
    assert.deepEqual(actions, ['accessory.request', 'accessory.cancel', 'accessory.request']);
});

test('teacher one-tap confirm: conditional update, replay-safe, 409 once handled; approved points stay held until the next publish', async () => {
    const { H, A, s2, republish, me } = await setup();
    const id = (await ask(H, s2, 'acc-head-01')).json().id;
    const l = (await list(H, A)).json().requests;
    assert.deepEqual(l.map(x => [x.id, x.studentId, x.seat, x.itemId, x.price, x.status]), [[id, 'cls-a-s2', 2, 'acc-head-01', 10, 'pending']]);
    assert.equal((await approve(H, A, id, { charged: 11, free: false })).statusCode, 400, 'never charge more than the request price');
    assert.equal((await approve(H, A, id, { charged: 10 })).statusCode, 400, 'free must be explicit');
    const ok = await approve(H, A, id, { charged: 8, free: false });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.deepEqual([ok.json().status, ok.json().charged, ok.json().replay], ['approved', 8, false]);
    assert.equal((await approve(H, A, id, { charged: 8, free: false })).json().replay, true, 'a retried tap is safe');
    const late = await reject(H, A, id);
    assert.deepEqual([late.statusCode, late.json().error, late.json().status], [409, 'not_pending', 'approved']);
    assert.equal((await H.s(s2, 'POST', '/api/student/accessory-requests/cancel', { requestId: id })).statusCode, 409, 'cannot cancel after approval');
    // 老師已同意、還沒重新發布：點數仍然占用，也不能再申請同一件
    let v = await view(H, s2);
    assert.deepEqual([v.balance, v.reserved, v.available], [10, 8, 2]);
    assert.equal((await ask(H, s2, 'acc-head-01')).json().error, 'duplicate');
    // 教師端寫了授予（扣 8 分）再發布 → 投影已經扣掉，不再重複占用
    await republish(p => { me(p).personalCollection.balance = 2; me(p).accessories.owned = ['acc-head-01']; });
    v = await view(H, s2);
    assert.deepEqual([v.balance, v.reserved, v.available, v.owned], [2, 0, 2, ['acc-head-01']]);
    assert.equal((await ask(H, s2, 'acc-head-01')).json().error, 'owned');
    // 對帳用：老師的清單還看得到最近同意的
    assert.deepEqual((await list(H, A)).json().requests.map(x => [x.id, x.status, x.charged, x.free]), [[id, 'approved', 8, false]]);
    // 老師撤回（誤發）後重新發布 → 可以重新申請
    await republish(p => { me(p).personalCollection.balance = 10; me(p).accessories.owned = []; });
    assert.equal((await ask(H, s2, 'acc-head-01')).statusCode, 200);
});

test('reject with a menu reason; free grant records charged 0; the student sees the outcome', async () => {
    const { H, A, s2 } = await setup();
    const a = (await ask(H, s2, 'acc-head-01')).json().id;
    assert.equal((await reject(H, A, a, 'because')).statusCode, 400, 'reason must come from the menu');
    const r = await reject(H, A, a, 'balance');
    assert.deepEqual([r.statusCode, r.json().status, r.json().reason], [200, 'rejected', 'balance']);
    assert.equal((await approve(H, A, a, { charged: 10, free: false })).statusCode, 409);
    const b = (await ask(H, s2, 'acc-face-01')).json().id;
    const f = (await approve(H, A, b, { charged: 10, free: true })).json();
    assert.deepEqual([f.status, f.charged, f.free], ['approved', 0, true]);
    const mine = (await view(H, s2)).requests;
    assert.deepEqual(mine.map(x => [x.itemId, x.status, x.reason]).sort(), [['acc-face-01', 'approved', null], ['acc-head-01', 'rejected', 'balance']]);
});

test('limits: at most 3 pending per student, 5 per minute, 14-day expiry (then the teacher gets 409)', async () => {
    const { H, A, s2, republish, me } = await setup();
    await republish(p => { me(p).personalCollection.balance = 500; });
    const ids = [];
    for (const item of ['acc-head-01', 'acc-face-01', 'acc-hand-01']) ids.push((await ask(H, s2, item)).json().id);
    assert.equal((await ask(H, s2, 'acc-back-01')).json().error, 'too_many');
    await H.s(s2, 'POST', '/api/student/accessory-requests/cancel', { requestId: ids[2] });
    assert.equal((await ask(H, s2, 'acc-back-01')).statusCode, 200);
    await H.s(s2, 'POST', '/api/student/accessory-requests/cancel', { requestId: (await view(H, s2)).requests.find(x => x.itemId === 'acc-back-01').id });
    const fifth = (await ask(H, s2, 'acc-feet-01')).json();
    assert.equal(fifth.status, 'pending');
    await H.s(s2, 'POST', '/api/student/accessory-requests/cancel', { requestId: fifth.id });
    const sixth = await ask(H, s2, 'acc-feet-02');
    assert.deepEqual([sixth.statusCode, sixth.headers['retry-after']], [429, '60'], '5 per minute, cancelled ones included');
    H.advance(61_000);
    assert.equal((await ask(H, s2, 'acc-feet-02')).statusCode, 200);
    H.advance(14 * DAY + 1);
    A.token = await H.teacherSession();                          // 工作階段早就過期了：重新登入
    const again = await H.login(s2.username, s2.password);
    const v = await view(H, again);
    assert.ok(v.requests.filter(x => x.status === 'pending').length === 0 && v.requests.some(x => x.status === 'expired'));
    assert.equal(v.reserved, 0, 'expired requests hold nothing');
    const e = await approve(H, A, ids[0], { charged: 10, free: false });
    assert.deepEqual([e.statusCode, e.json().status], [409, 'expired']);
    assert.deepEqual((await list(H, A)).json().requests, [], 'expired requests leave the teacher list');
});

test('isolation: own requests only, other teachers get 404, old projections disable requests, removal cancels, class delete erases', async () => {
    const { H, A, s1, s2, republish } = await setup();
    const id = (await ask(H, s2, 'acc-head-01')).json().id;
    assert.equal((await H.s(s1, 'POST', '/api/student/accessory-requests/cancel', { requestId: id })).statusCode, 404, 'not your request');
    assert.deepEqual((await view(H, s1)).requests, [], 'classmates do not see each other');
    assert.equal((await ask(H, s1, 'acc-head-01')).json().error, 'balance', 's1 has only 5 points');
    const tB = await H.teacherSession(TEACHER_B);
    assert.equal((await H.t(tB, 'GET', `/api/teacher/classes/${A.classKey}/accessory-requests`)).statusCode, 404);
    assert.equal((await H.t(tB, 'POST', `/api/teacher/classes/${A.classKey}/accessory-requests/${id}/approve`, { charged: 10, free: false })).statusCode, 404);
    const B = await seedClass(H, { account: TEACHER_B, fixture: buildFixture() });
    assert.equal((await H.t(B.token, 'POST', `/api/teacher/classes/${B.classKey}/accessory-requests/${id}/approve`, { charged: 10, free: false })).statusCode, 404, 'request id from another class');
    assert.equal((await H.t(A.token, 'GET', `/api/teacher/classes/${A.classKey}/accessory-requests?status=pending`)).statusCode, 400);
    // 舊投影（沒有配件欄位）：看得到但不能申請
    await republish(p => p.students.forEach(s => { delete s.accessories; }));
    const v = await view(H, s2);
    assert.deepEqual([v.enabled, v.costs], [false, null]);
    assert.equal((await ask(H, s2, 'acc-face-01')).json().error, 'not_published');
    // 老師把學生移出本班：待確認的自動取消，老師清單上不再出現
    assert.equal((await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/accounts/${A.accounts.get('cls-a-s2').accountId}/remove`, {})).statusCode, 200);
    assert.equal(H.db.prepare('SELECT status FROM accessory_requests WHERE id = ?').get(id).status, 'cancelled');
    assert.deepEqual((await list(H, A)).json().requests, []);
    // 刪除班級：申請真的刪掉
    assert.equal((await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/delete`, {})).statusCode, 200);
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM accessory_requests').get().n, 0);
});
