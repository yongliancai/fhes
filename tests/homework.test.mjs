// 作業繳交／訂正（src/core/homework.js）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_HW_TYPES, fillHomeworkDefaults, projectRecords, getRecord, buildChangeEvents, buildUndoBatch, buildResolveEvent,
    assignmentStats, followUpLists, incompleteHomeworkSummary, validateChange, addHwType, renameHwType, setHwTypeActive, canDeleteHwType, makeAssignment, copyAssignments, studentHistory,
} from '../src/core/homework.js';
import { ensureClassDefaults, registerClassDefaults } from '../src/core/classes.js';
import { addDays } from '../src/core/dates.js';

let n = 0; let clock = 1000;
const ctx = (over = {}) => ({ uid: () => `u${++n}`, now: (clock += 10), date: '2026-11-24', deviceId: 'devA', ...over });
const A = { id: 'A1', classId: 'c', typeId: 'hwt-02', assignedDate: '2026-11-24', dueDate: '2026-11-25' };
const kids = ['s1', 's2', 's3', 's4'];
const apply = (events, change, c = ctx()) => {
    const out = buildChangeEvents({ records: projectRecords(events, [A]), classId: 'c', assignmentId: 'A1', ...change }, c);
    events.push(...out.events);
    return out;
};

test('11 default homework types with fixed ids and names in the confirmed order', () => {
    assert.deepEqual(DEFAULT_HW_TYPES.map(t => t.name), ['國隨', '國習', '甲本', '乙本', '數課', '數講', '數練', '數重', '數習', '成語', '考卷']);
    assert.equal(new Set(DEFAULT_HW_TYPES.map(t => t.id)).size, 11);
    assert.ok(DEFAULT_HW_TYPES.every(t => t.builtin && t.active));
});
test('class defaults back-fill homework types once and keep teacher edits', () => {
    registerClassDefaults(fillHomeworkDefaults);
    const c = { id: 'c' };
    assert.equal(ensureClassDefaults(c), true);
    assert.equal(c.hwTypes.length, 11);
    assert.deepEqual(c.hwReward, { enabled: false, xp: 5 }, 'homework never links to XP by default');
    c.hwTypes[0].name = '國語隨堂';
    assert.equal(ensureClassDefaults(c), false);
    assert.equal(c.hwTypes[0].name, '國語隨堂');
});

test('unchecked is not missing: an untouched record is 未登記 and never appears in the missing list', () => {
    const recs = projectRecords([], [A]);
    assert.equal(getRecord(recs, 'A1', 's1').submission, 'unchecked');
    const lists = followUpLists(recs, [A], kids);
    assert.equal(lists.missing.length, 0);
    assert.equal(lists.unchecked.length, 4);
});

test('submitted is not corrected: submitting sets correction to 未批改, needs/done are separate', () => {
    const ev = [];
    apply(ev, { studentIds: ['s1'], field: 'submission', value: 'submitted' });
    let r = getRecord(projectRecords(ev, [A]), 'A1', 's1');
    assert.equal(r.submission, 'submitted');
    assert.equal(r.correction, 'ungraded');
    apply(ev, { studentIds: ['s1'], field: 'correction', value: 'needs' });
    r = getRecord(projectRecords(ev, [A]), 'A1', 's1');
    assert.equal(r.correction, 'needs');
    assert.equal(r.correctedAt, null);
    apply(ev, { studentIds: ['s1'], field: 'correction', value: 'done' });
    r = getRecord(projectRecords(ev, [A]), 'A1', 's1');
    assert.equal(r.correction, 'done');
    assert.ok(r.correctedAt > 0, 'correction time is recorded');
});

test('correction cannot be set unless the homework was submitted (negative case)', () => {
    assert.match(validateChange(getRecord(new Map(), 'A1', 's1'), 'correction', 'needs'), /已交/);
    const out = buildChangeEvents({ records: new Map(), classId: 'c', assignmentId: 'A1', studentIds: ['s1'], field: 'correction', value: 'done' }, ctx());
    assert.equal(out.events.length, 0);
    assert.equal(out.rejected.length, 1);
});

test('late submission records the submission date and late flag', () => {
    const ev = [];
    apply(ev, { studentIds: ['s2'], field: 'submission', value: 'missing' });
    apply(ev, { studentIds: ['s2'], field: 'submission', value: 'submitted' }, ctx({ date: '2026-11-27' }));
    const r = getRecord(projectRecords(ev, [A]), 'A1', 's2');
    assert.equal(r.submittedDate, '2026-11-27');
    assert.equal(r.late, true);
});

test('repeating the same status does not create duplicate records', () => {
    const ev = [];
    apply(ev, { studentIds: ['s1', 's2'], field: 'submission', value: 'submitted' });
    const out = apply(ev, { studentIds: ['s1', 's2'], field: 'submission', value: 'submitted' });
    assert.equal(out.events.length, 0);
    assert.equal(out.unchanged, 2);
    assert.equal(ev.length, 2);
});

test('batch registration then undo restores every cell and keeps the history', () => {
    const ev = [];
    apply(ev, { studentIds: ['s4'], field: 'submission', value: 'exempt' });
    const batch = apply(ev, { studentIds: ['s1', 's2', 's3'], field: 'submission', value: 'submitted' });
    assert.ok(batch.batchId);
    let recs = projectRecords(ev, [A]);
    assert.equal(assignmentStats(recs, 'A1', kids).submitted, 3);
    const undo = buildUndoBatch({ hwEvents: ev, records: recs, batchId: batch.batchId }, ctx());
    assert.equal(undo.events.length, 3);
    ev.push(...undo.events);
    recs = projectRecords(ev, [A]);
    assert.deepEqual(kids.map(s => getRecord(recs, 'A1', s).submission), ['unchecked', 'unchecked', 'unchecked', 'exempt']);
    assert.equal(ev.length, 7, 'original events are kept; undo adds compensating events');
    const again = buildUndoBatch({ hwEvents: ev, records: recs, batchId: batch.batchId }, ctx());
    assert.equal(again.events.length, 0, 'a batch cannot be undone twice');
});

test('undo skips cells changed after the batch (later edits are never clobbered)', () => {
    const ev = [];
    const batch = apply(ev, { studentIds: ['s1', 's2'], field: 'submission', value: 'missing' });
    apply(ev, { studentIds: ['s2'], field: 'submission', value: 'submitted' });
    const undo = buildUndoBatch({ hwEvents: ev, records: projectRecords(ev, [A]), batchId: batch.batchId }, ctx());
    assert.equal(undo.events.length, 1);
    assert.deepEqual(undo.skipped.map(s => s.studentId), ['s2']);
});

test('statistics: submitRate denominator is expected (total - exempt), never hiding unchecked; coverage and correction rate stay separate', () => {
    const ev = [];
    apply(ev, { studentIds: ['s1', 's2'], field: 'submission', value: 'submitted' });
    apply(ev, { studentIds: ['s3'], field: 'submission', value: 'missing' });
    apply(ev, { studentIds: ['s1'], field: 'correction', value: 'needs' });
    apply(ev, { studentIds: ['s2'], field: 'correction', value: 'done' });
    // 5 人：2 已交、1 未交、2 未登記（0 免交）→ 應交 5 人，繳交率 2/5（不再漏算未登記）
    const s = assignmentStats(projectRecords(ev, [A]), 'A1', [...kids, 's5']);
    assert.equal(s.expected, 5);
    assert.equal(s.unchecked, 2);
    assert.equal(s.submitRate, 2 / 5);
    // s4 免交、s5 未登記 → 應交 4 人，繳交率 2/4，未登記 1 人，免交 1 人
    apply(ev, { studentIds: ['s4'], field: 'submission', value: 'exempt' });
    const s2 = assignmentStats(projectRecords(ev, [A]), 'A1', [...kids, 's5']);
    assert.equal(s2.expected, 4);
    assert.equal(s2.exempt, 1);
    assert.equal(s2.unchecked, 1);
    assert.equal(s2.submitRate, 2 / 4, 'exempt is excluded from expected denominator');
    assert.equal(s2.coverage, 4 / 5);
    assert.equal(s2.correctionRate, 1 / 2);
    assert.equal(s2.allIn, false);
    // 12 人班只登記 4 人已交、8 人未登記：繳交率為 4/12（33%），絕不誤顯示 100%
    const twelve = Array.from({ length: 12 }, (_, i) => `k${i + 1}`);
    const ev12 = [];
    const out12 = buildChangeEvents({ records: new Map(), classId: 'c', assignmentId: 'A1', studentIds: twelve.slice(0, 4), field: 'submission', value: 'submitted' }, ctx());
    ev12.push(...out12.events);
    const st12 = assignmentStats(projectRecords(ev12, [A]), 'A1', twelve);
    assert.equal(st12.submitRate, 4 / 12);
    assert.equal(st12.unchecked, 8);
    // 全員免交或空班：分母 0 → submitRate 為 null，allIn 為 false（負例邊界）
    const evEx = buildChangeEvents({ records: new Map(), classId: 'c', assignmentId: 'A1', studentIds: ['s1'], field: 'submission', value: 'exempt' }, ctx()).events;
    assert.equal(assignmentStats(projectRecords(evEx, [A]), 'A1', ['s1']).submitRate, null);
    assert.equal(assignmentStats(new Map(), 'A1', []).submitRate, null);
});

test('two devices editing the same cell offline produce a visible conflict, not a silent overwrite', () => {
    const base = [];
    apply(base, { studentIds: ['s1'], field: 'submission', value: 'missing' });
    const devA = [...base]; const devB = [...base];
    apply(devA, { studentIds: ['s1'], field: 'submission', value: 'submitted' }, ctx({ deviceId: 'A' }));
    apply(devB, { studentIds: ['s1'], field: 'submission', value: 'exempt' }, ctx({ deviceId: 'B' }));
    const merged = [...new Map([...devA, ...devB].map(e => [e.id, e])).values()];
    let r = getRecord(projectRecords(merged, [A]), 'A1', 's1');
    assert.ok(r.conflict, 'conflict detected');
    assert.equal(r.conflict.field, 'submission');
    assert.deepEqual(r.conflict.options.map(o => o.value).sort(), ['exempt', 'submitted']);
    // 老師選定「已交」→ 單一 head，衝突消失
    merged.push(buildResolveEvent({ records: projectRecords(merged, [A]), classId: 'c', assignmentId: 'A1', studentId: 's1', field: 'submission', value: 'submitted' }, ctx()));
    r = getRecord(projectRecords(merged, [A]), 'A1', 's1');
    assert.equal(r.conflict, null);
    assert.equal(r.submission, 'submitted');
});

test('same edit from two devices (same value) is not reported as a conflict', () => {
    const devA = []; const devB = [];
    apply(devA, { studentIds: ['s1'], field: 'submission', value: 'submitted' }, ctx({ deviceId: 'A' }));
    apply(devB, { studentIds: ['s1'], field: 'submission', value: 'submitted' }, ctx({ deviceId: 'B' }));
    assert.equal(getRecord(projectRecords([...devA, ...devB], [A]), 'A1', 's1').conflict, null);
});

test('projection is order-independent (sync can deliver events in any order)', () => {
    const ev = [];
    apply(ev, { studentIds: ['s1', 's2'], field: 'submission', value: 'submitted' });
    apply(ev, { studentIds: ['s1'], field: 'correction', value: 'needs' });
    apply(ev, { studentIds: ['s2'], field: 'submission', value: 'missing' });
    const a = projectRecords(ev, [A]); const b = projectRecords([...ev].reverse(), [A]);
    for (const s of ['s1', 's2']) {
        const { heads: _h1, eventIds: _e1, ...ra } = getRecord(a, 'A1', s);
        const { heads: _h2, eventIds: _e2, ...rb } = getRecord(b, 'A1', s);
        assert.deepEqual(ra, rb);
    }
});

test('moving submitted → missing clears the correction state (no orphan correction)', () => {
    const ev = [];
    apply(ev, { studentIds: ['s1'], field: 'submission', value: 'submitted' });
    apply(ev, { studentIds: ['s1'], field: 'correction', value: 'needs' });
    apply(ev, { studentIds: ['s1'], field: 'submission', value: 'missing' });
    const r = getRecord(projectRecords(ev, [A]), 'A1', 's1');
    assert.equal(r.correction, null);
    assert.equal(followUpLists(projectRecords(ev, [A]), [A], ['s1']).needs.length, 0);
});

test('follow-up lists: missing and needs-correction are teacher lists; archived assignments are excluded', () => {
    const ev = [];
    apply(ev, { studentIds: ['s1'], field: 'submission', value: 'missing' });
    apply(ev, { studentIds: ['s2'], field: 'submission', value: 'submitted' });
    apply(ev, { studentIds: ['s2'], field: 'correction', value: 'needs' });
    const recs = projectRecords(ev, [A]);
    const l = followUpLists(recs, [A], kids);
    assert.deepEqual(l.missing.map(x => x.studentId), ['s1']);
    assert.deepEqual(l.needs.map(x => x.studentId), ['s2']);
    assert.equal(followUpLists(recs, [{ ...A, archived: true }], kids).missing.length, 0);
    assert.equal(studentHistory(ev, 's2').length, 2);
});

test('type management: add, rename (stable id), disable, delete rules', () => {
    const c = { hwTypes: DEFAULT_HW_TYPES.map(t => ({ ...t })) };
    const t = addHwType(c, '週記', 'hwt-x');
    assert.throws(() => addHwType(c, '週記', 'hwt-y'), /已經存在/);
    renameHwType(c, 'hwt-x', '週記本');
    assert.equal(c.hwTypes.find(x => x.id === 'hwt-x').name, '週記本');
    setHwTypeActive(c, 'hwt-01', false);
    assert.equal(c.hwTypes[0].active, false);
    assert.equal(canDeleteHwType(c, 'hwt-01', []).ok, false, 'builtin cannot be deleted');
    assert.equal(canDeleteHwType(c, t.id, [{ typeId: t.id }]).ok, false, 'used type cannot be deleted');
    assert.equal(canDeleteHwType(c, t.id, []).ok, true);
});

test('assignments: validation and copying a day keeps the due-date gap', () => {
    const c2 = { uid: () => `a${++n}`, now: 1 };
    assert.throws(() => makeAssignment({ classId: 'c', typeId: 'hwt-01', assignedDate: '2026-11-24', dueDate: '2026-11-20' }, c2), /期限/);
    const a = makeAssignment({ classId: 'c', typeId: 'hwt-01', title: ' L6 ', assignedDate: '2026-11-24', dueDate: '2026-11-26' }, c2);
    assert.equal(a.title, 'L6');
    const daysBetween = (x, y) => Math.round((Date.parse(y) - Date.parse(x)) / 86400000);
    const copies = copyAssignments([a], '2026-11-24', '2026-11-25', addDays, daysBetween, c2);
    assert.equal(copies.length, 1);
    assert.equal(copies[0].assignedDate, '2026-11-25');
    assert.equal(copies[0].dueDate, '2026-11-27');
    assert.notEqual(copies[0].id, a.id);
});

test('last undoable batch is derived from stored events (survives reloads), today only, once', async () => {
    const { lastUndoableBatch } = await import('../src/core/homework.js');
    const ev = [];
    apply(ev, { studentIds: ['s1', 's2'], field: 'submission', value: 'submitted' });
    apply(ev, { studentIds: ['s3'], field: 'submission', value: 'missing' }); // single change: not a batch
    const b = lastUndoableBatch(ev, '2026-11-24');
    assert.equal(b.n, 2);
    assert.equal(b.value, 'submitted');
    assert.equal(lastUndoableBatch(ev, '2026-11-25'), null, 'only today');
    ev.push(...buildUndoBatch({ hwEvents: ev, records: projectRecords(ev, [A]), batchId: b.batchId }, ctx()).events);
    assert.equal(lastUndoableBatch(ev, '2026-11-24'), null, 'already undone');
});

test('incompleteHomeworkSummary: cross-date byStudent & byAssignment views with overdue, due-today, no-due, needs, hearts, and exclusions', () => {
    const today = '2026-12-11';
    const students = [
        { id: 's3', seat: 3, name: '代號丙' },
        { id: 's1', seat: 1, name: '代號甲' },
        { id: 's2', seat: 2, name: '代號乙' },
        { id: 's4', seat: 4, name: '代號丁' },
    ];
    const assignments = [
        { id: 'a-past', classId: 'c', typeId: 'hwt-02', title: 'L5', assignedDate: '2026-12-07', dueDate: '2026-12-08', archived: false, createdAt: 1 },
        { id: 'a-today', classId: 'c', typeId: 'hwt-09', title: 'P18', assignedDate: '2026-12-10', dueDate: '2026-12-11', archived: false, createdAt: 2 },
        { id: 'a-future', classId: 'c', typeId: 'hwt-01', title: 'L7', assignedDate: '2026-12-11', dueDate: '2026-12-14', archived: false, createdAt: 3 },
        { id: 'a-nodue', classId: 'c', typeId: 'hwt-10', title: '成語', assignedDate: '2026-12-09', dueDate: null, archived: false, createdAt: 4 },
        { id: 'a-arch', classId: 'c', typeId: 'hwt-11', title: '已封存', assignedDate: '2026-12-01', dueDate: '2026-12-02', archived: true, createdAt: 5 },
    ];
    const ev = [];
    const add = (assignmentId, studentIds, field, value) => {
        const out = buildChangeEvents({ records: projectRecords(ev, assignments), classId: 'c', assignmentId, studentIds, field, value }, ctx({ date: today }));
        ev.push(...out.events);
    };
    // a-past (已逾期): s1 未繳交, s2 已交+未訂正, s3 免交, s4 已交+已訂正
    add('a-past', ['s1'], 'submission', 'missing');
    add('a-past', ['s2', 's4'], 'submission', 'submitted');
    add('a-past', ['s2'], 'correction', 'needs');
    add('a-past', ['s4'], 'correction', 'done');
    add('a-past', ['s3'], 'submission', 'exempt');
    // a-today (期限今天 → 未逾期): s1 已交+未訂正, s3 未登記(不算未完成)
    add('a-today', ['s1'], 'submission', 'submitted');
    add('a-today', ['s1'], 'correction', 'needs');
    // a-future (期限未來 → 未逾期): s3 未繳交
    add('a-future', ['s3'], 'submission', 'missing');
    // a-nodue (未設期限 → 未逾期): s1 未繳交
    add('a-nodue', ['s1'], 'submission', 'missing');
    // a-arch (已封存 → 不列入總表): s4 未繳交
    add('a-arch', ['s4'], 'submission', 'missing');

    const heartItems = [
        { id: 'h1', assignmentId: 'a-past', studentId: 's1', reason: 'missing' },
        { id: 'h2', assignmentId: 'a-past', studentId: 's1', reason: 'missing' },
        { id: 'h3', assignmentId: 'a-past', studentId: 's2', reason: 'needs' },
        { id: 'h4', assignmentId: 'a-today', studentId: 's1', reason: 'needs' },
        // 已封存或已完成作業上的愛心不應被加進未完成總表
        { id: 'h5', assignmentId: 'a-arch', studentId: 's4', reason: 'missing' },
        { id: 'h6', assignmentId: 'a-past', studentId: 's4', reason: 'missing' },
    ];
    const sum = incompleteHomeworkSummary({ records: projectRecords(ev, assignments), assignments, students, today, heartItems });

    // 總計：5 項未完成（s1: 3、s2: 1、s3: 1；s4 全部完成或封存，不列入）
    assert.deepEqual(sum.totals, { items: 5, students: 3, assignments: 4, missing: 3, needs: 2, overdue: 2, hearts: 4 });

    // 依學生：按座號排序（s1, s2, s3），s4 不出現
    assert.deepEqual(sum.byStudent.map(g => g.studentId), ['s1', 's2', 's3']);
    const g1 = sum.byStudent[0];
    assert.equal(g1.missingCount, 2);
    assert.equal(g1.needsCount, 1);
    assert.equal(g1.overdueCount, 1);
    assert.equal(g1.hearts, 3);
    assert.deepEqual(g1.items.map(i => [i.assignmentId, i.state, i.overdue, i.hearts]), [
        ['a-past', 'missing', true, 2],
        ['a-today', 'needs', false, 1],
        ['a-nodue', 'missing', false, 0],
    ]);
    assert.deepEqual(sum.byStudent[1].items.map(i => [i.assignmentId, i.state, i.overdue, i.hearts]), [
        ['a-past', 'needs', true, 1],
    ]);
    assert.deepEqual(sum.byStudent[2].items.map(i => [i.assignmentId, i.state, i.overdue, i.hearts]), [
        ['a-future', 'missing', false, 0],
    ]);

    // 依作業：逾期優先，再依期限由近到遠、無期限放最後；已封存不出現
    assert.deepEqual(sum.byAssignment.map(g => g.assignmentId), ['a-past', 'a-today', 'a-future', 'a-nodue']);
    const aPast = sum.byAssignment[0];
    assert.equal(aPast.overdue, true);
    assert.equal(aPast.missingCount, 1);
    assert.equal(aPast.needsCount, 1);
    assert.equal(aPast.hearts, 3);
    assert.deepEqual(aPast.items.map(i => [i.studentId, i.state, i.hearts]), [['s1', 'missing', 2], ['s2', 'needs', 1]]);
    assert.equal(sum.byAssignment[1].overdue, false, 'due today is not overdue');
    assert.equal(sum.byAssignment[3].overdue, false, 'no due date is not overdue');

    // 全部完成或皆未登記時回傳空清單（負例）
    const empty = incompleteHomeworkSummary({ records: new Map(), assignments, students, today, heartItems });
    assert.deepEqual(empty.totals, { items: 0, students: 0, assignments: 0, missing: 0, needs: 0, overdue: 0, hearts: 0 });
    assert.deepEqual(empty.byStudent, []);
    assert.deepEqual(empty.byAssignment, []);
});
