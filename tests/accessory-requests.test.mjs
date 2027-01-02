// 批次 E2：配件價格（與動物分開）、申請檢查、確認、對帳、給予與撤回（純函式；合成資料）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    accessoryCosts, accessoryPrice, validCosts, canRequest, confirmCheck, makeAccessoryGrant, reconcileApproved, ownedAccessories,
    handledRequestIds, ACCESSORY_LIMITS, REJECT_REASONS, rejectReasonText,
} from '../src/core/accessory-requests.js';
import { personalCosts, revokeGrant, DEFAULT_COSTS, grantId } from '../src/core/collection.js';
import { accountBook } from '../src/core/accounts.js';
import { buildClassProjection, validateProjection } from '../src/core/student-projection.js';
import { withoutPersonalCollection } from '../src/sync/student-api.js';
import { buildFixture, classData } from './helpers/v62-fixture.mjs';

const NOW = Date.parse('2027-01-02T09:00:00+08:00');
const cls = (personal) => ({ id: 'cls-x', collection: { mode: 'free', costs: { ...DEFAULT_COSTS }, ...(personal ? { personal } : {}) } });
const score = (id, delta, extra = {}) => ({ id, classId: 'cls-x', targetType: 'student', targetId: 'sx-1', kind: 'score', delta, ts: NOW - 1000, date: '2027-01-02', status: 'confirmed', redeem: false, ...extra });
const STUDENTS = [{ id: 'sx-1', classId: 'cls-x', removed: false }];

test('accessory prices are stored apart from animal prices; defaults 10/20/35/60 are read, not written', () => {
    const c = cls();
    assert.deepEqual(accessoryCosts(c), { common: 10, rare: 20, epic: 35, legendary: 60 });
    assert.equal(c.collection.personal, undefined, 'reading defaults does not change the class');
    const d = cls({ costs: { common: 7 }, accessoryCosts: { rare: 44 } });
    assert.deepEqual(personalCosts(d), { common: 7, rare: 20, epic: 35, legendary: 60 }, 'animals unaffected by accessory prices');
    assert.deepEqual(accessoryCosts(d), { common: 10, rare: 44, epic: 35, legendary: 60 }, 'accessories unaffected by animal prices');
    assert.equal(accessoryPrice(d, 'acc-face-02'), 44);
    assert.equal(accessoryPrice(d, 'land-01'), null, 'animals are not accessories');
    assert.ok(validCosts(accessoryCosts(d)));
    for (const bad of [null, [], { common: 1, rare: 2, epic: 3 }, { ...DEFAULT_COSTS, common: 0 }, { ...DEFAULT_COSTS, common: 501 }, { ...DEFAULT_COSTS, common: 1.5 }, { ...DEFAULT_COSTS, extra: 1 }]) assert.equal(validCosts(bad), false, JSON.stringify(bad));
});

test('request rules: balance minus held requests, no duplicates, at most 3 pending, not owned, known item', () => {
    const base = { balance: 50, owned: [], costs: { ...DEFAULT_COSTS }, requests: [] };
    assert.deepEqual(canRequest({ ...base, itemId: 'acc-head-03' }), { ok: true, price: 35, available: 50 });
    assert.equal(canRequest({ ...base, itemId: 'acc-nope' }).code, 'unknown_item');
    assert.equal(canRequest({ ...base, itemId: 'land-01' }).code, 'unknown_item');
    assert.equal(canRequest({ ...base, balance: null, itemId: 'acc-head-01' }).code, 'not_published');
    assert.equal(canRequest({ ...base, costs: null, itemId: 'acc-head-01' }).code, 'not_published');
    assert.equal(canRequest({ ...base, owned: ['acc-head-01'], itemId: 'acc-head-01' }).code, 'owned');
    const held = [{ itemId: 'acc-head-03', price: 35, status: 'pending' }];
    assert.equal(canRequest({ ...base, requests: held, itemId: 'acc-head-03' }).code, 'duplicate');
    const r = canRequest({ ...base, requests: held, itemId: 'acc-head-02' });
    assert.deepEqual([r.ok, r.code, r.available], [false, 'balance', 15], '50 − 35 held < 20');
    assert.ok(canRequest({ ...base, requests: held, itemId: 'acc-head-01' }).ok, '15 left ≥ 10');
    // 已同意但還沒發布（counted）也占用點數，也算重複；已處理的（拒絕、取消、過期、已發布的同意）不占用
    const approved = [{ itemId: 'acc-head-03', price: 35, charged: 35, status: 'approved', counted: true }];
    assert.equal(canRequest({ ...base, requests: approved, itemId: 'acc-head-03' }).code, 'duplicate');
    assert.equal(canRequest({ ...base, requests: approved, itemId: 'acc-head-02' }).code, 'balance');
    const done = ['rejected', 'cancelled', 'expired'].map(status => ({ itemId: 'acc-head-03', price: 35, status })).concat([{ itemId: 'acc-head-03', price: 35, status: 'approved', counted: false }]);
    assert.ok(canRequest({ ...base, requests: done, itemId: 'acc-head-03' }).ok);
    const three = ['acc-face-01', 'acc-hand-01', 'acc-back-01'].map(itemId => ({ itemId, price: 1, status: 'pending' }));
    assert.equal(canRequest({ ...base, balance: 500, requests: three, itemId: 'acc-feet-01' }).code, 'too_many');
    assert.equal(ACCESSORY_LIMITS.pendingPerStudent, 3); assert.equal(ACCESSORY_LIMITS.expireDays, 14);
});

test('teacher confirm: charges min(request price, current price); owned or removed items auto-reject; short balance is reported', () => {
    const c = cls({ accessoryCosts: { epic: 30 } });
    const events = [score('e1', 40)];
    const book = accountBook({ c, events, grants: [] });
    assert.deepEqual(confirmCheck({ book, grants: [], c, studentId: 'sx-1', request: { itemId: 'acc-head-03', price: 35 }, students: STUDENTS }), { ok: true, cost: 30 }, 'price dropped → lower price');
    const up = cls({ accessoryCosts: { epic: 50 } });
    assert.deepEqual(confirmCheck({ book: accountBook({ c: up, events, grants: [] }), grants: [], c: up, studentId: 'sx-1', request: { itemId: 'acc-head-03', price: 35 }, students: STUDENTS }), { ok: true, cost: 35 }, 'price rose → request price');
    const g = makeAccessoryGrant({ c, studentId: 'sx-1', itemId: 'acc-head-03', cost: 30, now: NOW });
    const owned = confirmCheck({ book, grants: [g], c, studentId: 'sx-1', request: { itemId: 'acc-head-03', price: 35 }, students: STUDENTS });
    assert.deepEqual([owned.ok, owned.autoReject], [false, 'owned']);
    const gone = confirmCheck({ book, grants: [], c, studentId: 'sx-1', request: { itemId: 'acc-head-99', price: 35 }, students: STUDENTS });
    assert.deepEqual([gone.ok, gone.autoReject, rejectReasonText(gone.autoReject)], [false, 'removed', '配件已下架']);
    const poor = confirmCheck({ book, grants: [], c, studentId: 'sx-1', request: { itemId: 'acc-head-04', price: 60 }, students: STUDENTS });
    assert.deepEqual([poor.ok, poor.code, poor.cost, poor.available, poor.autoReject], [false, 'balance', 60, 40, undefined], 'teacher decides: reject or give free');
    assert.equal(confirmCheck({ book, grants: [], c, studentId: 'sx-1', request: { itemId: 'acc-head-01', price: 10 }, students: [{ ...STUDENTS[0], removed: true }] }).code, 'gone');
    assert.deepEqual(REJECT_REASONS.filter(r => !r.auto).map(r => r.text), ['餘額不足', '已擁有', '老師另有安排', '其他']);
});

test('accessory grants share the collection account with animals; revoking refunds; re-granting keeps the old request id', () => {
    const c = cls();
    const events = [score('e1', 40)];
    const g1 = makeAccessoryGrant({ c, studentId: 'sx-1', itemId: 'acc-head-03', requestId: 'ar_req00001', cost: 35, now: NOW });
    assert.equal(g1.id, grantId('cls-x', 'student', 'sx-1', 'acc-head-03'));
    assert.deepEqual([g1.source, g1.cost, g1.requestId, g1.ownerType], ['points', 35, 'ar_req00001', 'student']);
    assert.equal(accountBook({ c, events, grants: [g1] }).collection('sx-1').available, 5);
    assert.equal(makeAccessoryGrant({ c, studentId: 'sx-1', itemId: 'acc-head-03', cost: 35, now: NOW }, [g1]), null, 'already owned');
    assert.deepEqual(ownedAccessories([g1], 'cls-x', 'sx-1'), ['acc-head-03']);
    const r = revokeGrant(g1, '誤發', NOW + 1);
    assert.equal(accountBook({ c, events, grants: [r] }).collection('sx-1').available, 40, 'refund');
    assert.deepEqual(ownedAccessories([r], 'cls-x', 'sx-1'), []);
    const free = makeAccessoryGrant({ c, studentId: 'sx-1', itemId: 'acc-head-03', requestId: 'ar_req00002', source: 'teacher', cost: 99, note: '老師免費給', now: NOW + 2 }, [r]);
    assert.deepEqual([free.source, free.cost, free.revoked, free.requestId, free.pastRequestIds], ['teacher', 0, false, 'ar_req00002', ['ar_req00001']]);
    assert.deepEqual([...handledRequestIds([free])].sort(), ['ar_req00001', 'ar_req00002']);
    assert.throws(() => makeAccessoryGrant({ c, studentId: 'sx-1', itemId: 'land-01', now: NOW }), /不是配件/);
    assert.throws(() => makeAccessoryGrant({ c, studentId: 'sx-1', itemId: 'acc-head-01', source: 'xp', now: NOW }), /不明的來源/);
});

test('reconcile (idempotent): approved on the server but no local grant → write once; revoked or already owned → nothing', () => {
    const c = cls();
    const req = (id, itemId, extra = {}) => ({ id, studentId: 'sx-1', itemId, price: 20, charged: 18, free: false, status: 'approved', ...extra });
    const list = [req('ar_a0000001', 'acc-face-02'), req('ar_a0000002', 'acc-hand-02', { free: true, charged: 0 }), req('ar_a0000003', 'acc-back-02', { status: 'pending' })];
    const todo = reconcileApproved({ requests: list, grants: [], c });
    assert.deepEqual(todo.map(x => [x.request.id, x.cost, x.source]), [['ar_a0000001', 18, 'points'], ['ar_a0000002', 0, 'teacher']]);
    const grants = todo.map(x => makeAccessoryGrant({ c, studentId: 'sx-1', itemId: x.request.itemId, requestId: x.request.id, cost: x.cost, source: x.source, now: NOW }));
    assert.deepEqual(reconcileApproved({ requests: list, grants, c }), [], 'second run writes nothing');
    const revoked = grants.map(g => revokeGrant(g, '誤發', NOW + 5));
    assert.deepEqual(reconcileApproved({ requests: list, grants: revoked, c }), [], 'a revoked grant is not brought back');
    const other = makeAccessoryGrant({ c, studentId: 'sx-1', itemId: 'acc-face-02', source: 'teacher', now: NOW });
    assert.deepEqual(reconcileApproved({ requests: [list[0]], grants: [other], c }), [], 'owned another way → no charge');
});

test('projection: prices and owned accessories go to the student only; animals and accessories stay apart; old servers get neither', () => {
    const fx = buildFixture();
    fx.classes[0].collection.personal = { accessoryCosts: { common: 5 } };
    const c = fx.classes[0];
    fx.grants.push(makeAccessoryGrant({ c, studentId: 'cls-a-s2', itemId: 'acc-head-01', cost: 5, now: NOW }));
    const p = buildClassProjection(classData(fx, 'cls-a'), { today: '2026-11-25' });
    assert.deepEqual(validateProjection(p), []);
    const s2 = p.students.find(s => s.studentId === 'cls-a-s2');
    assert.deepEqual(s2.accessories, { costs: { common: 5, rare: 20, epic: 35, legendary: 60 }, owned: ['acc-head-01'] });
    assert.deepEqual(s2.personalCollection, { balance: 5, items: [] }, 'accessory spent from the shared account; not listed as an animal');
    assert.deepEqual(p.students.find(s => s.studentId === 'cls-a-s1').accessories.owned, []);
    const bad = (mut) => { const q = structuredClone(p); mut(q.students[1].accessories, q.students[1]); return validateProjection(q).length > 0; };
    assert.ok(bad(a => { a.owned.push('land-01'); }), 'animals are not accessories');
    assert.ok(bad(a => { a.owned.push('acc-head-01'); }), 'duplicates');
    assert.ok(bad(a => { a.costs.common = 0; }));
    assert.ok(bad(a => { a.extra = 1; }));
    assert.ok(bad((a, s) => { s.accessories = []; }));
    const old = structuredClone(p); old.students.forEach(s => delete s.accessories);
    assert.deepEqual(validateProjection(old), [], 'older projections without accessories stay valid');
    const stripped = withoutPersonalCollection(p);
    assert.ok(stripped.students.every(s => !('accessories' in s) && !('personalCollection' in s)));
});
