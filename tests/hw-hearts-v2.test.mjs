// 批次 A（主人 2026-12-11 定案）：作業自動愛心只有兩種情況
//   (a) 有期限、期限過了且被登記「未繳交」→ 從「期限過了」與「登記未繳交」較晚者起算
//   (b) 被登記「未訂正」→ 滿一個上課日仍未消除就加第一顆
// 起算後每滿一個上課日 +1、不設上限；補交／訂正後保留、停止；關機補算；重新開啟不回溯；同一顆不重複；舊資料不收回不重算。
import test from 'node:test';
import assert from 'node:assert/strict';
import { projectRecords, buildSimpleChange } from '../src/core/homework.js';
import { dueHomeworkHearts, withdrawnHomeworkHearts, heartId, parseHeartId, accrualStart, dueEndOf, homeworkHeartItems, autoHeartConfig } from '../src/core/hw-hearts.js';
import { buildClassProjection, validateProjection } from '../src/core/student-projection.js';
import { makeHarness, seedClass, publish } from './helpers/server-harness.mjs';
import { buildFixture, classData } from './helpers/v62-fixture.mjs';

const T = (s) => Date.parse(`${s}+08:00`);               // 台北時間
const H = 3600_000;
// 2026-12-07 是週一
const hw = (dueDate) => [{ id: 'a1', classId: 'c1', typeId: 't', title: 'L1', assignedDate: '2026-12-07', dueDate, archived: false }];
let n = 0;
const ctxAt = (now) => ({ uid: () => `v${String(++n).padStart(5, '0')}`, now, date: '2026-12-07', deviceId: 'dev-test' });
const mark = (events, A, sids, state, now) => [...events, ...buildSimpleChange({ hwEvents: events, assignments: A, records: projectRecords(events, A), classId: 'c1', assignmentId: 'a1', studentIds: sids, state }, ctxAt(now)).events];
const SINCE = T('2026-11-01T00:00:00');
const cls = (o = {}) => ({ id: 'c1', hwAutoHeart: { enabled: true, hours: 24, holidays: [], since: SINCE, ...o } });
const due = (events, A, now, o = {}) => dueHomeworkHearts({ cls: cls(o.cfg), hwEvents: events, assignments: A, studentIds: ['s1', 's2'], existingIds: o.existing || new Set(), now });

test('due date ends at the start of the next day (Asia/Taipei); no due date → null', () => {
    assert.equal(dueEndOf('2026-12-09'), T('2026-12-10T00:00:00'));
    assert.equal(dueEndOf(null), null);
    assert.equal(dueEndOf(''), null);
    assert.equal(dueEndOf('12/9'), null);
});

test('(a) 未繳交 registered before the due date adds nothing until the due date has passed', () => {
    const A = hw('2026-12-09');                                                   // 期限週三
    const ev = mark([], A, ['s1'], 'missing', T('2026-12-07T09:00:00'));          // 週一就登記未繳交
    assert.equal(due(ev, A, T('2026-12-09T23:59:59')).length, 0, 'still before the due date ends');
    assert.equal(due(ev, A, T('2026-12-10T23:59:59')).length, 0, 'due passed Thu 00:00, but a full school day has not passed yet');
    const list = due(ev, A, T('2026-12-11T00:00:00'));
    assert.deepEqual(list.map(x => [x.accruedAt, x.n, x.state]), [[T('2026-12-11T00:00:00'), 1, 'missing']], 'first heart one school day after the due date ended');
});

test('(a) 未繳交 registered after the due date counts from the registration (the later of the two)', () => {
    const A = hw('2026-12-07');                                                   // 期限週一
    const ev = mark([], A, ['s1'], 'missing', T('2026-12-09T10:00:00'));          // 週三才登記
    assert.equal(due(ev, A, T('2026-12-10T09:59:59')).length, 0);
    assert.deepEqual(due(ev, A, T('2026-12-11T12:00:00')).map(x => x.accruedAt), [T('2026-12-10T10:00:00'), T('2026-12-11T10:00:00')]);
    assert.equal(accrualStart({ state: 'missing', start: T('2026-12-09T10:00:00') }, '2026-12-07'), T('2026-12-09T10:00:00'));
    assert.equal(accrualStart({ state: 'missing', start: T('2026-12-07T10:00:00') }, '2026-12-08'), T('2026-12-09T00:00:00'));
});

test('(a) homework without a due date never adds hearts for 未繳交', () => {
    const A = hw(null);
    const ev = mark([], A, ['s1'], 'missing', T('2026-12-07T09:00:00'));
    assert.equal(due(ev, A, T('2026-12-31T12:00:00')).length, 0);
    assert.equal(accrualStart({ state: 'missing', start: 1 }, null), null);
});

test('(b) 未訂正: nothing before one full school day, the first heart at one day, then one per school day', () => {
    const A = hw(null);                                                           // 沒期限也照樣算未訂正
    const ev = mark([], A, ['s1'], 'needs', T('2026-12-07T10:00:00'));
    const start = ev.find(e => e.field === 'correction').ts;                      // 訂正事件比繳交事件晚 1 ms
    assert.equal(due(ev, A, start + 24 * H - 1).length, 0, 'less than one school day');
    assert.deepEqual(due(ev, A, start + 24 * H).map(x => [x.accruedAt, x.state]), [[start + 24 * H, 'needs']], 'exactly one school day');
    assert.deepEqual(due(ev, A, start + 72 * H).map(x => x.n), [1, 2, 3], 'no cap: one more each school day');
});

test('weekends (and class holidays) do not count', () => {
    // 未繳交：期限週五（12/11），週六 00:00 起算 → 週六日不算 → 週一整天滿 → 週二 00:00 第一顆
    const A = hw('2026-12-11');
    const ev = mark([], A, ['s1'], 'missing', T('2026-12-08T09:00:00'));
    assert.equal(due(ev, A, T('2026-12-14T23:59:59')).length, 0);
    assert.deepEqual(due(ev, A, T('2026-12-15T12:00:00')).map(x => x.accruedAt), [T('2026-12-15T00:00:00')]);
    // 未訂正：週五 15:00 登記 → 下週一 15:00 第一顆；週一放假 → 週二 15:00
    const B = hw(null);
    const ev2 = mark([], B, ['s2'], 'needs', T('2026-12-11T15:00:00'));
    const t0 = ev2.find(e => e.field === 'correction').ts;
    assert.deepEqual(due(ev2, B, T('2026-12-14T23:00:00')).map(x => x.accruedAt), [t0 + 3 * 24 * H]);
    assert.deepEqual(due(ev2, B, T('2026-12-15T23:00:00'), { cfg: { holidays: ['2026-12-14'] } }).map(x => x.accruedAt), [t0 + 4 * 24 * H]);
});

test('after 繳交 / 已訂正 the clock stops; hearts already given stay (nothing is withdrawn or recounted)', () => {
    const A = hw('2026-12-07');
    let ev = mark([], A, ['s1'], 'missing', T('2026-12-07T09:00:00'));            // 週二 00:00 起算
    ev = mark(ev, A, ['s1'], 'submitted', T('2026-12-10T12:00:00'));              // 週四中午補交
    const list = due(ev, A, T('2026-12-31T12:00:00'));
    assert.deepEqual(list.map(x => x.accruedAt), [T('2026-12-09T00:00:00'), T('2026-12-10T00:00:00')], 'Wed + Thu only, nothing after handing in');
    ev = mark(ev, A, ['s1'], 'needs', T('2026-12-14T09:00:00'));
    ev = mark(ev, A, ['s1'], 'done', T('2026-12-15T08:00:00'));                   // 未滿一天就訂正好
    assert.equal(due(ev, A, T('2026-12-31T12:00:00')).filter(x => x.state === 'needs').length, 0);
});

test('teacher computer switched off: the next run adds everything that should have accrued, with the right times', () => {
    const A = hw('2026-12-07');
    const ev = mark([], A, ['s1', 's2'], 'missing', T('2026-12-04T09:00:00'));    // 上週五登記；期限週一結束 → 週二 00:00 起算
    const list = due(ev, A, T('2026-12-16T10:00:00'));                            // 下週三才打開
    const s1 = list.filter(x => x.studentId === 's1').map(x => x.accruedAt);
    assert.deepEqual(s1, [T('2026-12-09T00:00:00'), T('2026-12-10T00:00:00'), T('2026-12-11T00:00:00'), T('2026-12-12T00:00:00'), T('2026-12-15T00:00:00'), T('2026-12-16T00:00:00')], 'a full Friday ends at Sat 00:00; the weekend is skipped');
    assert.equal(list.length, 12, 'both students, once each');
});

test('switching the rule off and on again counts from the moment it was switched back on (no back-fill)', () => {
    const A = hw('2026-12-07');
    const ev = mark([], A, ['s1'], 'missing', T('2026-12-07T09:00:00'));          // 週二 00:00 起算
    const before = due(ev, A, T('2026-12-09T12:00:00'));                          // 關閉前：週三 00:00 一顆
    assert.deepEqual(before.map(x => x.accruedAt), [T('2026-12-09T00:00:00')]);
    const existing = new Set(before.map(x => x.id));
    // 週三 12:00 關閉；週五 09:00 重新打開（since = 重新打開，skipBefore 保留原本的）
    const reopened = { since: T('2026-12-11T09:00:00'), skipBefore: SINCE };
    assert.equal(due(ev, A, T('2026-12-11T09:30:00'), { cfg: { enabled: false } }).length, 0, 'nothing while switched off');
    assert.equal(due(ev, A, T('2026-12-14T08:59:59'), { cfg: reopened, existing }).length, 0, 'closed period is not back-filled');
    const after = due(ev, A, T('2026-12-15T10:00:00'), { cfg: reopened, existing });
    assert.deepEqual(after.map(x => x.accruedAt), [T('2026-12-14T09:00:00'), T('2026-12-15T09:00:00')], 'counting restarts at the reopen time (Fri 09:00 → Mon 09:00)');
    assert.ok(after.every(x => !existing.has(x.id) && parseHeartId(x.id).epoch === reopened.since), 'new ids never collide with hearts from before');
    // 升級前（skipBefore 之前）就在等待的舊資料永遠不算
    assert.equal(due(ev, A, T('2026-12-15T10:00:00'), { cfg: { since: T('2026-12-11T09:00:00'), skipBefore: T('2026-12-08T00:00:00') } }).length, 0);
    // 舊班級沒有 skipBefore：視為 since（維持 BUG-028）
    assert.equal(autoHeartConfig({ hwAutoHeart: { enabled: true, since: 5 } }).skipBefore, 5);
});

test('the same heart is never added twice; hearts given under the old rule are kept and not duplicated', () => {
    const A = hw('2026-12-08');
    const ev = mark([], A, ['s1'], 'missing', T('2026-12-07T09:00:00'));          // 新規則：週三 00:00 起算
    const now = T('2026-12-11T12:00:00');
    const first = due(ev, A, now);
    assert.deepEqual(first.map(x => x.n), [1, 2]);
    assert.deepEqual(due(ev, A, now, { existing: new Set(first.map(x => x.id)) }), [], 'running again adds nothing');
    // 舊規則（一登記就計時）已經在週二、週三、週四、週五 09:00 加了 4 顆：id 1–4 已存在 → 不收回，也不會再加
    const legacy = new Set([1, 2, 3, 4].map(k => heartId(ev[0].id, k)));
    assert.deepEqual(due(ev, A, now, { existing: legacy }), []);
    assert.deepEqual(due(ev, A, T('2026-12-16T12:00:00'), { existing: legacy }).map(x => x.n), [5], 'continues only once the new count passes the old one');
});

test('due date postponed: counting waits for the new due date; hearts already given stay and are not duplicated', () => {
    const before = hw('2026-12-07');                                              // 原本期限週一
    const ev = mark([], before, ['s1'], 'missing', T('2026-12-07T09:00:00'));     // 週二 00:00 起算
    const given = due(ev, before, T('2026-12-09T12:00:00'));                      // 週三 00:00 一顆
    assert.deepEqual(given.map(x => [x.n, x.accruedAt]), [[1, T('2026-12-09T00:00:00')]]);
    const existing = new Set(given.map(x => x.id));
    const later = hw('2026-12-10');                                               // 老師把期限延到週四 → 週五 00:00 起算
    assert.equal(due(ev, later, T('2026-12-11T23:59:59'), { existing }).length, 0, 'nothing new before one school day after the new due date');
    assert.equal(due(ev, later, T('2026-12-14T23:59:59'), { existing }).length, 0, 'Fri full day → n=1, which already exists (given before the change): no duplicate');
    assert.deepEqual(due(ev, later, T('2026-12-15T12:00:00'), { existing }).map(x => [x.n, x.accruedAt]), [[2, T('2026-12-15T00:00:00')]], 'continues with n=2 after Monday');
    assert.equal(due(ev, later, T('2026-12-09T12:00:00')).length, 0, 'without the earlier heart nothing would be due yet: the given heart is simply kept, not withdrawn');
    assert.deepEqual(withdrawnHomeworkHearts({ cls: cls(), hwEvents: ev, autoHearts: given, now: T('2026-12-15T12:00:00') }), [], 'postponing never withdraws a given heart');
});

test('parseHeartId reads old and new ids', () => {
    assert.deepEqual(parseHeartId('hwheart|hwr|r1|1|3'), { startId: 'hwr|r1|1', n: 3, epoch: null });
    assert.deepEqual(parseHeartId(heartId('e1', 2, 99)), { startId: 'e1', n: 2, epoch: 99 });
    assert.equal(parseHeartId('e1'), null);
});

// ------------------------------------------------------------------ 學生投影與後端
const heartEv = (id, targetId, date, extra = {}) => ({ id, classId: 'cls-a', targetType: 'student', targetId, kind: 'heart', delta: 1, ts: Date.parse(`${date}T09:00:00+08:00`), date, reason: '作業逾期', source: 'hw-auto', undone: false, status: 'confirmed', ...extra });
const withHearts = () => {
    const fx = buildFixture();
    // hw-a1：s2 未繳交（h 事件見 fixture）；s1 已交待訂正
    const missStart = fx.hwEvents.find(e => e.assignmentId === 'hw-a1' && e.studentId === 'cls-a-s2' && e.value === 'missing');
    const needStart = fx.hwEvents.find(e => e.assignmentId === 'hw-a1' && e.studentId === 'cls-a-s1' && e.field === 'correction' && e.value === 'needs');
    fx.events.push(
        heartEv(heartId(missStart.id, 1), 'cls-a-s2', '2026-11-21'),
        heartEv(heartId(missStart.id, 2), 'cls-a-s2', '2026-11-24'),
        heartEv(heartId(missStart.id, 3), 'cls-a-s2', '2026-11-25', { undone: true }),            // 撤回或撤銷 → 不顯示
        heartEv(heartId(needStart.id, 1), 'cls-a-s1', '2026-11-24'),
        heartEv('manual-1', 'cls-a-s1', '2026-11-24', { source: undefined }),                      // 老師手動加的不發布
    );
    return fx;
};

test('projection: each student gets only their own homework hearts with assignment and reason; manual hearts stay private', () => {
    const p = buildClassProjection(classData(withHearts(), 'cls-a'), { today: '2026-11-25' });
    assert.deepEqual(validateProjection(p), []);
    const s = (id) => p.students.find(x => x.studentId === id);
    assert.deepEqual(s('cls-a-s2').homeworkHearts.map(x => [x.assignmentId, x.title, x.reason, x.date, x.n]),
        [['hw-a1', '國隨 國語隨堂 1', 'missing', '2026-11-24', 2], ['hw-a1', '國隨 國語隨堂 1', 'missing', '2026-11-21', 1]]);
    assert.deepEqual(s('cls-a-s1').homeworkHearts.map(x => x.reason), ['needs']);
    assert.ok(!JSON.stringify(s('cls-a-s1')).includes('manual-1'));
    assert.deepEqual(s('cls-a-s3').homeworkHearts, []);
    assert.ok(!JSON.stringify(s('cls-a-s1').homeworkHearts).includes('cls-a-s2'), 'no other student inside a DTO');
    // 統計用的同一個函式：日期範圍
    assert.equal(homeworkHeartItems({ classId: 'cls-a', events: withHearts().events, hwEvents: withHearts().hwEvents, fromDate: '2026-11-24' }).length, 2);
});

test('projection validation stays backward compatible and rejects malformed hearts', () => {
    const p = buildClassProjection(classData(withHearts(), 'cls-a'), { today: '2026-11-25' });
    const old = structuredClone(p); old.students.forEach(s => delete s.homeworkHearts);
    assert.deepEqual(validateProjection(old), [], 'projections published before this change are still valid');
    const bad = (mut) => { const c = structuredClone(p); mut(c.students.find(x => x.studentId === 'cls-a-s2')); return validateProjection(c); };
    assert.ok(bad(s => { s.homeworkHearts[0].reason = 'late'; }).length);
    assert.ok(bad(s => { s.homeworkHearts[0].n = 0; }).length);
    assert.ok(bad(s => { s.homeworkHearts[0].studentId = 'x'; }).length);
    assert.ok(bad(s => { s.homeworkHearts = 'x'; }).length);
    assert.ok(bad(s => { s.homeworkHearts = Array.from({ length: 201 }, () => s.homeworkHearts[0]); }).length);
});

test('server: a student sees their own homework hearts; the helper view never includes hearts; old projections give 0', async () => {
    const Hn = await makeHarness(); const A = await seedClass(Hn);
    const s2 = await Hn.activate(A.accounts.get('cls-a-s2'));
    assert.equal((await Hn.s(s2, 'GET', '/api/student/dashboard')).json().homeworkSummary.hearts, 0, 'projection without hearts');
    assert.deepEqual((await Hn.s(s2, 'GET', '/api/student/homework')).json().homeworkHearts, []);
    const pub = await publish(Hn, A.token, A.classKey, buildClassProjection(classData(withHearts(), 'cls-a'), { today: '2026-11-25' }), 2);
    assert.equal(pub.statusCode, 200);
    assert.equal((await Hn.s(s2, 'GET', '/api/student/dashboard')).json().homeworkSummary.hearts, 2);
    const mine = (await Hn.s(s2, 'GET', '/api/student/homework')).json().homeworkHearts;
    assert.deepEqual(mine.map(x => x.reason), ['missing', 'missing']);
    await Hn.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/accounts/${A.accounts.get('cls-a-s3').accountId}/helper`, { helper: true });
    const helper = await Hn.activate(A.accounts.get('cls-a-s3'));
    const view = JSON.stringify((await Hn.s(helper, 'GET', '/api/student/helper')).json());
    assert.ok(!/heart/i.test(view), 'helpers never see hearts');
});
