// v6.4 作業延長時間（src/core/hw-extend.js）：延長期間不計時、結束後接著原本累計的時間、延長前的愛心不收回
import test from 'node:test';
import assert from 'node:assert/strict';
import { projectRecords, getRecord, buildSimpleChange, simpleState, lastUndoableBatch } from '../src/core/homework.js';
import { dueHomeworkHearts, withdrawnHomeworkHearts, heartId } from '../src/core/hw-hearts.js';
import { addSchoolDays, untilEndOf, extensionWindows, activeExtension, activeExtensionsByCell, buildExtendEvents, EXTEND_FIELD } from '../src/core/hw-extend.js';
import { buildClassProjection, validateProjection } from '../src/core/student-projection.js';
import { buildFixture, classData } from './helpers/v62-fixture.mjs';

const T = (s) => Date.parse(`${s}+08:00`);               // 台北時間
// 2026-12-11 新規則：未繳交只有期限過了才算。期限設在事件之前，這些測試的計時從登記那一刻開始（與舊規則相同）
const A = [{ id: 'a1', classId: 'c1', typeId: 't', title: 'L1', assignedDate: '2026-11-20', dueDate: '2026-11-20', archived: false }];
let n = 0;
const ctxAt = (now) => ({ uid: () => `x${String(++n).padStart(5, '0')}`, now, date: '2026-11-23', deviceId: 'dev-test' });
const mark = (events, sids, state, now) => [...events, ...buildSimpleChange({ hwEvents: events, assignments: A, records: projectRecords(events, A), classId: 'c1', assignmentId: 'a1', studentIds: sids, state }, ctxAt(now)).events];
const extend = (events, sids, until, now, reason = '請假') => [...events, ...buildExtendEvents({ hwEvents: events, classId: 'c1', assignmentId: 'a1', studentIds: sids, until, reason }, ctxAt(now)).events];
const cls = { id: 'c1', hwAutoHeart: { enabled: true, hours: 24, holidays: [], since: T('2026-11-01T00:00:00') } };
const due = (events, now, existing = new Set()) => dueHomeworkHearts({ cls, hwEvents: events, assignments: A, studentIds: ['s1', 's2'], existingIds: existing, now });

test('+N 天 counts school days and keeps the time of day; 指定日期 means the end of that day', () => {
    assert.equal(addSchoolDays(T('2026-11-26T10:00:00'), 2), T('2026-11-30T10:00:00'), 'Thu +2 → Mon (weekend skipped)');
    assert.equal(addSchoolDays(T('2026-11-27T15:30:00'), 1), T('2026-11-30T15:30:00'), 'Fri +1 → Mon');
    assert.equal(addSchoolDays(T('2026-11-26T10:00:00'), 1, new Set(['2026-11-27'])), T('2026-11-30T10:00:00'), 'a holiday is skipped too');
    assert.equal(untilEndOf('2026-12-08'), T('2026-12-09T00:00:00') - 1, 'shown as 12/8 23:59');
    assert.equal(untilEndOf('12/08'), null);
});

test('the clock pauses during an extension and then continues from the hours already counted (not from zero)', () => {
    let ev = mark([], ['s1'], 'missing', T('2026-11-23T08:00:00'));                    // 週一 08:00 未繳交
    ev = extend(ev, ['s1'], addSchoolDays(T('2026-11-23T18:00:00'), 2), T('2026-11-23T18:00:00'));   // 已累計 10 小時 → 延長到週三 18:00
    assert.equal(due(ev, T('2026-11-25T17:00:00')).length, 0, 'no heart while extended');
    // 週三 18:00 繼續：再 14 小時 → 週四 08:00；之後每 24 小時
    assert.deepEqual(due(ev, T('2026-11-27T09:00:00')).map(x => x.accruedAt), [T('2026-11-26T08:00:00'), T('2026-11-27T08:00:00')]);
    // 對照：沒有延長時是週二、三、四、五各一顆
    assert.equal(due(mark([], ['s1'], 'missing', T('2026-11-23T08:00:00')), T('2026-11-27T09:00:00')).length, 4);
    assert.equal(due(ev, T('2026-11-27T09:00:00')).filter(x => x.studentId === 's2').length, 0, 'other students are not affected');
});

test('hearts given before the extension stay (never withdrawn); later hearts keep stable ids', () => {
    let ev = mark([], ['s1'], 'missing', T('2026-11-23T08:00:00'));
    const first = due(ev, T('2026-11-24T09:00:00'));
    assert.deepEqual(first.map(x => x.accruedAt), [T('2026-11-24T08:00:00')]);
    const given = new Set(first.map(x => x.id));
    ev = extend(ev, ['s1'], T('2026-11-25T10:00:00'), T('2026-11-24T10:00:00'));     // 週二 10:00 延長到週三 10:00（已累計 2 小時）
    const autoHearts = first.map(x => ({ id: x.id, accruedAt: x.accruedAt }));
    assert.deepEqual(withdrawnHomeworkHearts({ cls, hwEvents: ev, autoHearts, now: T('2026-11-26T12:00:00') }), [], 'the earlier heart is not withdrawn');
    const next = due(ev, T('2026-11-26T12:00:00'), given);
    assert.deepEqual(next.map(x => [x.n, x.accruedAt]), [[2, T('2026-11-26T08:00:00')]], '22 more school hours after Wed 10:00');
    assert.equal(next[0].id, heartId(ev[0].id, 2));
});

test('cancelling an extension restarts the clock at that moment; a newer extension replaces the older one', () => {
    let ev = mark([], ['s1'], 'missing', T('2026-11-23T08:00:00'));
    ev = extend(ev, ['s1'], T('2026-11-27T08:00:00'), T('2026-11-23T08:00:00'));      // 本來延長到週五
    ev = extend(ev, ['s1'], null, T('2026-11-24T08:00:00'));                           // 週二 08:00 取消
    assert.deepEqual(extensionWindows(ev).map(w => [w.start, w.end]), [[T('2026-11-23T08:00:00'), T('2026-11-24T08:00:00')]]);
    assert.deepEqual(due(ev, T('2026-11-25T09:00:00')).map(x => x.accruedAt), [T('2026-11-25T08:00:00')]);
    let ev2 = mark([], ['s1'], 'missing', T('2026-11-23T08:00:00'));
    ev2 = extend(ev2, ['s1'], T('2026-11-30T08:00:00'), T('2026-11-23T08:00:00'));
    ev2 = extend(ev2, ['s1'], T('2026-11-25T08:00:00'), T('2026-11-24T08:00:00'), '生病');   // 改短
    assert.deepEqual(activeExtension(ev2, T('2026-11-24T12:00:00')), { until: T('2026-11-25T08:00:00'), reason: '生病', eventId: ev2.at(-1).id });
    assert.equal(activeExtension(ev2, T('2026-11-25T08:00:00')), null, 'ends exactly at the chosen time');
});

test('extension events never change 繳交／訂正, are not offered as "undo last batch", and skip no-op changes', () => {
    let ev = mark([], ['s1', 's2'], 'needs', T('2026-11-23T08:00:00'));
    const before = ['s1', 's2'].map(s => simpleState(getRecord(projectRecords(ev, A), 'a1', s)));
    const out = buildExtendEvents({ hwEvents: ev, classId: 'c1', assignmentId: 'a1', studentIds: ['s1', 's2'], until: T('2026-11-24T08:00:00'), reason: '公假／比賽' }, ctxAt(T('2026-11-23T09:00:00')));
    assert.equal(out.events.length, 2); assert.match(out.batchId, /^hwext-/);
    assert.ok(out.events.every(e => e.field === EXTEND_FIELD && e.value === T('2026-11-24T08:00:00') && e.prev === null && e.reason === '公假／比賽'));
    ev = [...ev, ...out.events];
    assert.deepEqual(['s1', 's2'].map(s => simpleState(getRecord(projectRecords(ev, A), 'a1', s))), before);
    assert.notEqual(lastUndoableBatch(ev, '2026-11-23')?.field, EXTEND_FIELD);
    const again = buildExtendEvents({ hwEvents: ev, classId: 'c1', assignmentId: 'a1', studentIds: ['s1'], until: T('2026-11-24T08:00:00'), reason: '公假／比賽' }, ctxAt(T('2026-11-23T10:00:00')));
    assert.deepEqual([again.events.length, again.unchanged], [0, 1], 'same extension again writes nothing');
    const cancelNone = buildExtendEvents({ hwEvents: [], classId: 'c1', assignmentId: 'a1', studentIds: ['s1'], until: null }, ctxAt(T('2026-11-23T10:00:00')));
    assert.deepEqual([cancelNone.events.length, cancelNone.unchanged], [0, 1]);
    assert.throws(() => buildExtendEvents({ hwEvents: [], classId: 'c1', assignmentId: 'a1', studentIds: ['s1'], until: T('2026-11-23T08:00:00') }, ctxAt(T('2026-11-23T09:00:00'))), /比現在晚/);
    assert.throws(() => buildExtendEvents({ hwEvents: [], classId: 'c1', assignmentId: 'a1', studentIds: ['s1'], until: T('2027-06-01T08:00:00') }, ctxAt(T('2026-11-23T09:00:00'))), /最多/);
    const map = activeExtensionsByCell(ev, T('2026-11-23T12:00:00'));
    assert.deepEqual([...map.keys()].sort(), ['a1|s1', 'a1|s2']);
});

test('student projection publishes extendUntil for the student’s own homework; the validator accepts it and old projections without it', () => {
    const fx = buildFixture();
    const data = classData(fx, 'cls-a');
    const hwA1 = data.hwEvents.find(e => e.assignmentId === 'hw-a1' && e.studentId === 'cls-a-s2');
    const until = T('2026-11-27T08:00:00');
    data.hwEvents = [...data.hwEvents, { id: 'ext-1', classId: 'cls-a', assignmentId: 'hw-a1', studentId: 'cls-a-s2', field: EXTEND_FIELD, value: until, prev: null, prevIds: [], ts: (hwA1?.ts ?? T('2026-11-24T08:00:00')) + 1, date: '2026-11-24', reason: '請假' }];
    const p = buildClassProjection(data, { today: '2026-11-25' });
    const hw = (sid) => p.students.find(s => s.studentId === sid).homework.find(h => h.assignmentId === 'hw-a1');
    assert.equal(hw('cls-a-s2').extendUntil, until);
    assert.equal(hw('cls-a-s2').submission, 'missing', 'the extension does not change the state');
    assert.equal(hw('cls-a-s1').extendUntil, null, 'other students get nothing');
    assert.ok(!JSON.stringify(p).includes('請假'), 'the reason stays with the teacher');
    assert.deepEqual(validateProjection(p), []);
    const old = structuredClone(p); old.students.forEach(s => s.homework.forEach(h => { delete h.extendUntil; }));
    assert.deepEqual(validateProjection(old), [], 'projections from before v6.4 are still valid');
    const bad = structuredClone(p); bad.students[1].homework[0].extendUntil = 'tomorrow';
    assert.ok(validateProjection(bad).some(e => e.includes('extendUntil')));
});
