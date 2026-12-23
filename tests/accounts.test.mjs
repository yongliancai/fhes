// 批次 D（主人 2026-12-11 定案、2026-12-23 核准開工）：個人收藏與兩個帳戶。
// 每得 1 分，禮物帳戶與收藏帳戶各加 1；各花各的；扣分兩邊都扣；起算日是參數（null＝全部算）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { accountBook, personalSince, PERSONAL_SINCE_DEFAULT } from '../src/core/accounts.js';
import { computeTotals } from '../src/core/score.js';
import { reviseScoreEvent } from '../src/core/score-operations.js';
import { canUnlock, energyOf, growthStage, makeGrant, revokeGrant, personalCosts, fillCollectionDefaults, DEFAULT_COSTS } from '../src/core/collection.js';
import { ensureClassDefaults, registerClassDefaults } from '../src/core/classes.js';
import { parseBackup, buildBackup } from '../src/core/backup.js';
import { xpLedger, xpOf } from '../src/core/xp.js';
import { buildClassProjection, validateProjection } from '../src/core/student-projection.js';
import { buildFixture, classData } from './helpers/v62-fixture.mjs';
import { makeHarness, seedClass, publish } from './helpers/server-harness.mjs';

const T = (s) => Date.parse(`${s}+08:00`);
const START = T('2026-12-23T00:00:00');
let n = 0;
const pts = (delta, o = {}) => ({ id: `e${++n}`, classId: 'c1', targetType: 'student', targetId: 's1', kind: 'score', delta, ts: START + n * 1000, date: '2026-12-23', status: 'confirmed', recordedBy: 'teacher', redeem: false, xpv: 1, xpGroup: 1, undone: false, undoOf: null, ...o });
const cls = (o = {}) => ({ id: 'c1', name: '合成班', groupCount: 2, collection: { mode: 'free', costs: { ...DEFAULT_COSTS }, periodStart: 0, ...o } });
const book = (events, grants = [], c = cls(), extra = {}) => accountBook({ c, events, grants, ...extra });
const both = (b, id = 's1') => [b.gift(id), b.collection(id).available];
const buy = (c, grants, cost, itemId = 'land-01', now = START, ownerId = 's1') => makeGrant({ c, ownerType: 'student', ownerId, itemId, source: 'points', cost, now }, grants);
const opts = (o) => ({ reason: '合成更正', now: START + 9e6, date: '2026-12-23', session: '其他', ...o });

test('every point earned goes into both accounts; each account is spent on its own', () => {
    const events = [pts(30)];
    assert.deepEqual(both(book(events)), [30, 30]);
    events.push(pts(-12, { redeem: true }));
    assert.deepEqual(both(book(events)), [18, 30], 'a gift only costs the gift account');
    const grants = [buy(cls(), [], 10)];
    assert.deepEqual(both(book(events, grants)), [18, 20], 'a collectible only costs the collection account');
    assert.deepEqual(book(events, grants).collection('s1'), { earned: 30, spent: 10, available: 20 });
    assert.deepEqual(both(book(events, grants), 's2'), [0, 0], 'other students are separate');
    assert.deepEqual(computeTotals(events).totals.get('s1'), { score: 18, heart: 0, earned: 30 }, 'existing totals are unchanged');
});

test('a teacher deduction lowers both accounts (may go negative) and never takes a collectible back', () => {
    const events = [pts(12)]; const grants = [buy(cls(), [], 10)];
    events.push(pts(-5));
    const b = book(events, grants);
    assert.deepEqual(both(b), [7, -3]);
    assert.equal(grants[0].revoked, false);
    const chk = canUnlock({ book: b, grants, c: cls(), ownerType: 'student', ownerId: 's1', itemId: 'land-02' });
    assert.deepEqual([chk.ok, chk.reason], [false, '收藏帳戶分數不足（還差 13 分）']);
});

test('hearts, pending, rejected, group points and other classes never enter the accounts', () => {
    const events = [pts(5), pts(1, { kind: 'heart' }), pts(7, { status: 'pending' }), pts(7, { status: 'rejected' }), pts(9, { targetType: 'group', targetId: '1' }), pts(9, { classId: 'c2' })];
    assert.deepEqual(both(book(events)), [5, 5]);
});

test('corrections, withdrawals and undone gifts stay consistent in both accounts', () => {
    const a = pts(10);
    const fixed = reviseScoreEvent(a, opts({ delta: 4 }));
    assert.deepEqual(both(book([...fixed.originals, ...fixed.added])), [4, 4]);
    const gone = reviseScoreEvent(a, opts({ delta: null }));
    assert.deepEqual(both(book([...gone.originals, ...gone.added])), [0, 0]);
    const gift = pts(-6, { redeem: true });
    const back = reviseScoreEvent(gift, opts({ delta: null }));
    assert.deepEqual(both(book([a, ...back.originals, ...back.added])), [10, 10], 'an undone gift returns to the gift account only');
});

test('start date parameter: null counts everything; a start date counts only points earned from then on', () => {
    const old = pts(40, { ts: START - 1 }); const fresh = pts(6, { ts: START }); const oldFine = pts(-3, { ts: START - 2 });
    const events = [old, fresh, oldFine];
    assert.deepEqual(both(book(events, [], cls(), { since: null })), [43, 43], 'count everything');
    assert.deepEqual(both(book(events, [], cls(), { since: START })), [43, 6], 'from the start date; the gift account never changes');
    // 起算日之後才更正「起算日之前」的分數：跟著原始那一筆，不會漏進收藏帳戶
    const up = reviseScoreEvent(old, opts({ delta: 90 }));
    const evs = [...up.originals, ...up.added, fresh];
    assert.equal(book(evs, [], cls(), { since: START }).collection('s1').available, 6);
    assert.equal(book(evs, [], cls(), { since: null }).collection('s1').available, 96);
    const again = reviseScoreEvent(up.added[0], opts({ delta: null, now: START + 1e7 }), evs);
    const evs2 = [...up.originals, ...again.originals, ...again.added, fresh];
    assert.equal(book(evs2, [], cls(), { since: START }).collection('s1').available, 6, 'a chain of corrections follows the first record');
    // 起算日之後的分數更正照常算
    const f2 = reviseScoreEvent(fresh, opts({ delta: 2 }));
    assert.equal(book([old, ...f2.originals, ...f2.added], [], cls(), { since: START }).collection('s1').available, 2);
    // 待確認的分數看「確認當下」
    assert.equal(book([pts(5, { ts: START - 9, confirmedAt: START + 9 })], [], cls(), { since: START }).collection('s1').available, 5);
});

test('start date parameter: class setting wins over the app default; both defaults work', () => {
    const c = (personal) => cls({ personal });
    assert.equal(personalSince(cls(), null), null);
    assert.equal(personalSince(cls(), START), START, 'app default used when the class has no setting');
    assert.equal(personalSince(c({ costs: {} }), START), START, 'saving prices does not fix the start date');
    assert.equal(personalSince(c({ since: null }), START), null);
    assert.equal(personalSince(c({ since: START + 5 }), null), START + 5);
    assert.equal(personalSince(undefined), PERSONAL_SINCE_DEFAULT);
    const events = [pts(40, { ts: START - 1 }), pts(6, { ts: START })];
    assert.equal(book(events, [], c({ since: START })).collection('s1').available, 6);
    assert.equal(book(events, [], c({ since: null })).collection('s1').available, 46);
});

test('personal prices: teacher sets them, group prices are separate, later price changes do not touch past purchases', () => {
    assert.deepEqual(personalCosts({}), { ...DEFAULT_COSTS }); assert.deepEqual(personalCosts(cls()), { ...DEFAULT_COSTS });
    const c = cls({ personal: { costs: { common: 25 } } });
    assert.deepEqual(personalCosts(c), { common: 25, rare: 20, epic: 35, legendary: 60 });
    const events = [pts(30)];
    const chk = canUnlock({ book: book(events, [], c), grants: [], c, ownerType: 'student', ownerId: 's1', itemId: 'land-01' });
    assert.deepEqual(chk, { ok: true, cost: 25 });
    const ledger = xpLedger(events);
    assert.equal(canUnlock({ ledger, grants: [], c, ownerType: 'group', ownerId: '1', itemId: 'land-01' }).cost, 10);
    const grants = [buy(c, [], chk.cost)];
    c.collection.personal.costs.common = 1;
    assert.equal(book(events, grants, c).collection('s1').available, 5);
});

test('personal unlock: follows the class reveal mode, no duplicates, revoking gives the points back', () => {
    const c = cls({ mode: 'sequential' }); const events = [pts(100)];
    const can = (grants, itemId) => canUnlock({ book: book(events, grants, c), grants, c, ownerType: 'student', ownerId: 's1', itemId });
    assert.equal(can([], 'land-06').locked, true, 'rare waits for the commons');
    let grants = ['01', '02', '03', '04', '05'].map(x => buy(c, [], 10, `land-${x}`));
    assert.equal(can(grants, 'land-06').ok, true);
    assert.equal(can(grants, 'land-01').reason, '已經收藏了');
    assert.equal(buy(c, grants, 10), null);
    grants = grants.map((g, i) => i ? g : revokeGrant(g, '誤發', START + 5));
    assert.equal(book(events, grants, c).collection('s1').available, 60);
    const teacher = makeGrant({ c, ownerType: 'student', ownerId: 's1', itemId: 'sky-01', source: 'teacher', cost: 99, now: START }, []);
    assert.equal(book(events, [teacher], c).collection('s1').available, 100, 'a teacher gift is free');
});

test('group and class collections ignore personal ones (energy, XP, even when a student id equals a group number)', () => {
    const c = cls(); const events = [pts(30)]; const ledger = xpLedger(events);
    const grants = [buy(c, [], 10, 'land-01', START, '1')];
    assert.deepEqual(energyOf({ ledger, grants, c, ownerType: 'group', ownerId: '1' }), { earned: 30, spent: 0, available: 30 });
    assert.equal(canUnlock({ ledger, grants, c, ownerType: 'group', ownerId: '1', itemId: 'land-01' }).ok, true);
    assert.equal(xpOf(ledger, 'class', 'c1'), 30);
    const groupGrant = makeGrant({ c, ownerType: 'group', ownerId: '1', itemId: 'land-01', source: 'xp', cost: 10, now: START }, grants);
    assert.equal(book(events, [groupGrant], c).collection('1').spent, 0);
});

test('personal growth uses the student’s own points after the purchase; penalties and withdrawn points do not shrink or feed it', () => {
    const g = buy(cls(), [], 10, 'land-01', START + 1e6);
    const before = pts(50, { ts: START }); const a = pts(10, { ts: START + 2e6 }); const b = pts(15, { ts: START + 3e6 });
    const stage = (events) => growthStage({ book: book(events, [g]), grant: g });
    assert.deepEqual(stage([before]), { stage: 0, xpSince: 0, toNext: 10 });
    assert.equal(stage([before, a]).stage, 1);
    assert.equal(stage([before, a, b, pts(-20, { ts: START + 4e6 })]).stage, 2);
    const gone = reviseScoreEvent(b, opts({ delta: null }));
    assert.equal(stage([before, a, ...gone.originals, ...gone.added]).stage, 1);
});

test('ready for later batches: unknown accessory ids already share the account; class totals keep the two accounts apart', () => {
    const c = cls(); const events = [pts(50), pts(20, { targetId: 's2' }), pts(-5, { targetId: 's2', redeem: true })];
    const grants = [buy(c, [], 10), buy(c, [], 20, 'acc-head-01')];
    const b = book(events, grants, c);
    assert.equal(b.collection('s1').available, 20);
    assert.deepEqual(b.classTotals(['s1', 's2']), { gift: 65, collection: 40 });
});

test('old data: no migration, class rows are not rewritten, v6 backups round-trip personal collections', () => {
    registerClassDefaults(fillCollectionDefaults);
    const c = { ...cls(), createdAt: 1, updatedAt: 1 }; ensureClassDefaults(c);
    const before = structuredClone(c);
    assert.equal(ensureClassDefaults(c), false); assert.deepEqual(c, before);
    assert.equal(c.collection.personal, undefined, 'defaults are read, not written');
    // 舊版設定畫面存檔的寫法（{ ...col, mode, costs }）不會弄丟個人價格與起算日
    const col = { ...cls().collection, personal: { costs: { common: 7 }, since: START } };
    assert.deepEqual({ ...col, mode: 'free', costs: {} }.personal, col.personal);
    const grants = [buy(c, [], 10)];
    const data = JSON.parse(JSON.stringify(buildBackup({ classes: [c], students: [], events: [pts(30)], grants }, { dataVersion: 6, appVersion: 'test' })));
    const back = parseBackup(data, { dataVersion: 6, convertV4: () => ({}) });
    assert.deepEqual(both(book(back.events, back.grants, back.classes[0])), [30, 20]);
});

const withPersonal = () => {
    const fx = buildFixture(); const c = fx.classes[0];
    fx.grants.push(buy({ id: 'cls-a' }, [], 4, 'sky-01', T('2026-11-20T08:30:00'), 'cls-a-s2'), buy({ id: 'cls-a' }, [], 3, 'acc-head-01', START, 'cls-a-s2'),
        makeGrant({ c, ownerType: 'student', ownerId: 'cls-a-s2', itemId: 'sp-1', source: 'special', special: true, note: '合成', now: START }, []));
    return fx;
};

test('projection: each student gets only their own collection; unknown ids are charged but not published; old projections stay valid', () => {
    const p = buildClassProjection(classData(withPersonal(), 'cls-a'), { today: '2026-11-25' });
    assert.deepEqual(validateProjection(p), []);
    const s = (id) => p.students.find(x => x.studentId === id).personalCollection;
    assert.deepEqual(s('cls-a-s2'), { balance: 3, items: [{ itemId: 'sky-01', stage: 1 }, { itemId: 'sp-1', stage: 0, name: '合成特殊海豚', rarity: 'rare', baseItemId: 'ocean-04' }] });
    assert.deepEqual(s('cls-a-s1'), { balance: 5, items: [] }, 'gift spending (−2) does not touch it');
    assert.deepEqual(p.groups.map(g => g.animals.length), [2, 2, 1], 'group animals unchanged');
    const old = structuredClone(p); old.students.forEach(x => delete x.personalCollection);
    assert.deepEqual(validateProjection(old), []);
    const bad = (mut) => { const c = structuredClone(p); mut(c.students.find(x => x.studentId === 'cls-a-s2').personalCollection); return validateProjection(c).length > 0; };
    for (const mut of [x => { x.balance = 1.5; }, x => { x.extra = 1; }, x => { x.items = 'x'; }, x => { x.items[0].stage = 4; }, x => { x.items[0].name = '冒名'; }, x => { x.items[0].ownerId = 'x'; },
        x => { x.items[1].rarity = 'x'; }, x => { x.items[1].baseItemId = 'zzz'; }, x => { x.items.push(x.items[0]); }, x => { x.items = Array.from({ length: 201 }, (_, i) => ({ ...x.items[1], itemId: `sp-${i}` })); }]) assert.ok(bad(mut), String(mut));
});

test('server: only the student sees their own collection; helpers, group mates and the zoo never do; old projections give null', async () => {
    const H = await makeHarness(); const A = await seedClass(H);
    const old = buildClassProjection(classData(buildFixture(), 'cls-a'), { today: '2026-11-25' }); old.students.forEach(x => delete x.personalCollection);
    assert.equal((await publish(H, A.token, A.classKey, old, 2)).statusCode, 200);
    const s2 = await H.activate(A.accounts.get('cls-a-s2')); const s1 = await H.activate(A.accounts.get('cls-a-s1'));
    const dash = async (s) => (await H.s(s, 'GET', '/api/student/dashboard')).json().me.personalCollection;
    assert.equal(await dash(s2), null);
    assert.equal((await publish(H, A.token, A.classKey, buildClassProjection(classData(withPersonal(), 'cls-a'), { today: '2026-11-25' }), 3)).statusCode, 200);
    assert.deepEqual((await dash(s2)).items.map(x => x.itemId), ['sky-01', 'sp-1']);
    assert.deepEqual(await dash(s1), { balance: 5, items: [] });
    await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/accounts/${A.accounts.get('cls-a-s1').accountId}/helper`, { helper: true });
    for (const path of ['helper', 'zoo', 'homework']) {
        const r = await H.s(s1, 'GET', `/api/student/${path}`);
        assert.equal(r.statusCode, 200); assert.ok(!/personalCollection|sky-01|balance/.test(r.body), path);
    }
});
