// 批次 E2 教師端流程（真的後端＋假的教師端 app）：一鍵確認的順序、學生已取消、已擁有自動拒絕、免費給、對帳補寫、撤回退點數（合成資料）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudentApi } from '../src/sync/student-api.js';
import { createAccessoryFlow } from '../src/ui/accessory-admin-ui.js';
import { accountBook } from '../src/core/accounts.js';
import { makeHarness, TEACHER_ORIGIN } from './helpers/server-harness.mjs';
import { buildFixture, classData } from './helpers/v62-fixture.mjs';

/** 假的教師端：grantTransaction 用同一份記憶體資料（真的版本是 IndexedDB 交易，見 index.html） */
const fakeApp = (fx) => {
    const S = { classes: fx.classes, students: fx.students, events: fx.events, grants: fx.grants };
    return {
        S, writes: 0,
        async grantTransaction(classId, build) {
            const g = build({ c: structuredClone(S.classes.find(c => c.id === classId)), students: structuredClone(S.students), events: structuredClone(S.events), grants: structuredClone(S.grants) });
            const i = S.grants.findIndex(x => x.id === g.id); if (i >= 0) S.grants[i] = g; else S.grants.push(g);
            this.writes++;
            return g;
        },
    };
};

const setup = async () => {
    const H = await makeHarness(); const fx = buildFixture();
    const fetchFn = async (url, o) => {
        const r = await H.app.inject({ method: o.method, url: url.replace('https://synthetic.invalid', ''), headers: { ...o.headers, origin: TEACHER_ORIGIN }, ...(o.body ? { payload: JSON.parse(o.body) } : {}) });
        return new Response(r.body, { status: r.statusCode });
    };
    const api = createStudentApi({ base: 'https://synthetic.invalid', fetchFn, now: () => H.clock.t });
    await api.connect(await H.idToken());
    const cls = fx.classes[0];
    const [acc] = (await api.createAccounts(cls, ['cls-a-s2'])).created;
    const s2 = await H.activate(acc);
    const app = fakeApp(fx);
    const publish = async () => { H.advance(1000); return api.publish(classData(fx, 'cls-a'), { today: '2026-11-25' }); };
    await publish();
    const ask = async (itemId) => { const r = await H.s(s2, 'POST', '/api/student/accessory-requests', { itemId }); assert.equal(r.statusCode, 200, r.body); return r.json(); };
    const pending = async () => (await api.listAccessoryRequests(cls)).requests;
    const flow = createAccessoryFlow({ app, api, now: () => H.clock.t });
    const balance = () => accountBook({ c: cls, events: app.S.events, grants: app.S.grants }).collection('cls-a-s2').available;
    return { H, api, app, cls, s2, ask, pending, flow, publish, balance, fx };
};

test('one-tap confirm: server first, then the local grant with the request id; the next publish shows it to the student', async () => {
    const x = await setup();
    assert.equal(x.balance(), 10);
    await x.ask('acc-head-01');
    const [r] = await x.pending();
    const res = await x.flow.confirm(x.cls, r);
    assert.equal(res.outcome, 'approved');
    assert.deepEqual([res.grant.itemId, res.grant.cost, res.grant.source, res.grant.requestId], ['acc-head-01', 10, 'points', r.id]);
    assert.equal(x.balance(), 0, 'charged from the collection account');
    await x.publish();
    const v = (await x.H.s(x.s2, 'GET', '/api/student/accessories')).json();
    assert.deepEqual([v.owned, v.balance, v.reserved], [['acc-head-01'], 0, 0]);
    // 舊畫面再按一次：已經擁有 → 想自動拒絕，但後端已同意 → 409，什麼都不改、不重複寫
    const again = await x.flow.confirm(x.cls, r);
    assert.deepEqual([again.outcome, again.status], ['gone', 'approved']);
    assert.equal(x.app.S.grants.filter(g => g.itemId === 'acc-head-01').length, 1);
});

test('the student cancels before the teacher taps → 409, nothing written, no points taken', async () => {
    const x = await setup();
    const req = await x.ask('acc-head-01');
    const [r] = await x.pending();
    await x.H.s(x.s2, 'POST', '/api/student/accessory-requests/cancel', { requestId: req.id });
    const res = await x.flow.confirm(x.cls, r);
    assert.equal(res.outcome, 'gone');
    assert.equal(x.app.writes, 0); assert.equal(x.balance(), 10);
});

test('already owned (given another way) → auto-rejected without charge; short balance → blocked unless the teacher gives it free', async () => {
    const x = await setup();
    await x.ask('acc-head-01');
    await x.flow.give(x.cls, 'cls-a-s2', 'acc-head-01', '合成：老師另外給的');
    assert.equal(await x.flow.autoReject(x.cls, await x.pending()), 1);
    assert.deepEqual(await x.pending(), []);
    assert.equal(x.balance(), 10, 'free grants cost nothing');
    // 教師端先把分數花掉（另一個分頁換了動物）→ 確認時餘額不夠
    await x.ask('acc-face-01');
    x.app.S.grants.push({ id: 'g|cls-a|student|cls-a-s2|land-05', classId: 'cls-a', ownerType: 'student', ownerId: 'cls-a-s2', itemId: 'land-05', special: false, source: 'points', cost: 5, acquiredAt: x.H.clock.t, revoked: false });
    const [r] = await x.pending();
    const blocked = await x.flow.confirm(x.cls, r);
    assert.deepEqual([blocked.outcome, blocked.code], ['blocked', 'balance']);
    const free = await x.flow.confirm(x.cls, r, { free: true });
    assert.deepEqual([free.outcome, free.grant.source, free.grant.cost], ['approved', 'teacher', 0]);
    assert.equal(x.balance(), 5);
});

test('reconcile: approved on the server but the local write never happened → written once on the next open; revoke refunds and is not undone', async () => {
    const x = await setup();
    await x.ask('acc-head-01');
    const [r] = await x.pending();
    await x.api.approveAccessory(x.cls, r.id, { charged: 10, free: false });     // 模擬：同意成功後關掉分頁，授予沒寫
    assert.equal(x.balance(), 10);
    const list = await x.pending();
    assert.equal(await x.flow.reconcile(x.cls, list), 1);
    assert.equal(await x.flow.reconcile(x.cls, list), 0, 'idempotent');
    assert.equal(x.balance(), 0);
    const g = x.app.S.grants.find(y => y.requestId === r.id);
    await x.flow.revoke(x.cls, g, '合成：誤發');
    assert.equal(x.balance(), 10, 'refund');
    assert.equal(await x.flow.reconcile(x.cls, await x.pending()), 0, 'a revoked grant is not re-created');
    await assert.rejects(x.flow.revoke(x.cls, g, '再一次'), /已經撤回/);
    // 撤回後重新發布 → 學生可以重新申請
    await x.publish();
    assert.equal((await x.H.s(x.s2, 'POST', '/api/student/accessory-requests', { itemId: 'acc-head-01' })).statusCode, 200);
});

test('confirm all: each one re-checks the balance, the rest are left for the teacher', async () => {
    const x = await setup();
    x.fx.events.push({ id: 'e-extra', classId: 'cls-a', targetType: 'student', targetId: 'cls-a-s2', kind: 'score', delta: 15, ts: x.H.clock.t - 10, date: '2026-11-25', status: 'confirmed', recordedBy: 'teacher', redeem: false, session: '其他', xpv: 1, reviewNote: '' });
    await x.publish();
    for (const id of ['acc-head-01', 'acc-face-01', 'acc-hand-01']) { const r = await x.H.s(x.s2, 'POST', '/api/student/accessory-requests', { itemId: id }); assert.equal(r.statusCode, id === 'acc-hand-01' ? 409 : 200, id); }
    x.fx.classes[0].collection.personal = { accessoryCosts: { common: 12 } };   // 老師漲價：還是用申請時的 10 分
    const out = await x.flow.confirmAll(x.cls, await x.pending());
    assert.deepEqual(out, { approved: 2, skipped: 0, gone: 0 });
    assert.equal(x.balance(), 5);
    assert.deepEqual(x.app.S.grants.filter(g => g.requestId).map(g => g.cost), [10, 10]);
});
