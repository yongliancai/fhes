import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRevisionView, planRevisionResolution, applyRevisionResolution, assertScoreRevisions, unsettledRevisionTargets, completeRevisionSnapshot } from '../src/core/score-revisions.js';
import { reviseScoreEvent, planScoreBatch, editableScore } from '../src/core/score-operations.js';
import { computeTotals } from '../src/core/score.js';
import { xpLedger } from '../src/core/xp.js';

const original = { id: 'orig', classId: 'c', targetType: 'student', targetId: 's', kind: 'score', delta: 4, ts: 1, date: '2026-12-08', status: 'confirmed', xpv: 1, xpGroup: 1 };
const opts = (now, delta) => ({ now, delta, date: '2026-12-08', reason: '合成複審更正' });
const race = () => {
    const a = reviseScoreEvent(original, opts(2, 6));
    const later = reviseScoreEvent(a.added[0], opts(3, 5));
    const b = reviseScoreEvent(original, opts(4, null));
    return [b.originals[0], { ...b.added[0], undone: true }, later.added[0]];
};
const merge = (events, marked) => events.map(e => marked.find(m => m.id === e.id) || e);
test('explicit source-chain acknowledgement preserves raw history, quarantines forever while unchanged, retries and reloads safely', () => {
    const events = race(), before = JSON.stringify(events), plan = planRevisionResolution(events, 'c');
    assert.equal(plan.issues.length, 1); assert.equal(plan.issues[0].actual, 0); assert.equal(plan.issues[0].to, 5);
    assert.equal(JSON.stringify(events), before, 'preview/cancel does not mutate');
    const marked = applyRevisionResolution(events, plan, 100);
    const saved = JSON.parse(JSON.stringify(merge(events, marked)));
    for (const e of saved) { const { revisionResolution, ...raw } = e; assert.deepEqual(raw, JSON.parse(JSON.stringify(events.find(x => x.id === e.id)))); if (revisionResolution) assert.equal(revisionResolution.at, 100); }
    assert.equal(scoreRevisionView(saved).issues.length, 0);
    assert.equal(computeTotals(saved).totals.get('s').score, 0);
    assert.equal(xpLedger(saved).length, 0);
    assert.deepEqual(applyRevisionResolution(saved, plan, 200), [], 'retry does not alter timestamps or amounts');
    assert.equal(editableScore(marked[0], saved), false);
    assert.doesNotThrow(() => assertScoreRevisions(saved, 'c'));
    assert.equal(JSON.stringify(events), before);
});
test('acknowledgement binds the whole source chain: stale preview, changed source and late descendant all require another confirmation', () => {
    const events = race(), plan = planRevisionResolution(events, 'c');
    const changed = events.map(e => e.id === 'fix|orig' ? { ...e, reason: '他端新理由' } : e);
    assert.throws(() => applyRevisionResolution(changed, plan, 100), /已變更/);
    const saved = merge(events, applyRevisionResolution(events, plan, 100));
    const parentChanged = saved.map(e => e.id === 'orig' ? { ...e, delta: 8 } : e);
    assert.ok(scoreRevisionView(parentChanged).issues.some(i => i.id === 'fix|fix|orig'));
    const late = reviseScoreEvent(events[2], opts(200, 7)).added[0];
    const extended = [...saved, late];
    assert.equal(scoreRevisionView(extended).issues.length, 2, 'late child and its newly changed chain remain visible');
    assert.deepEqual(scoreRevisionView(extended).issues.map(i => i.verified), [0, 0], 'raw upstream claim of 5 is not presented as the verified prefix');
    assert.throws(() => applyRevisionResolution(extended, plan, 300), /已變更/);
    const next = merge(extended, applyRevisionResolution(extended, planRevisionResolution(extended, 'c'), 300));
    assert.equal(scoreRevisionView(next).issues.length, 0); assert.equal(computeTotals(next).totals.get('s').score, 0);
});

test('partial completion retains settled rows/subtotals and never re-adds them when a new target becomes unresolved', () => {
    const target = id => ({ targetType: 'student', targetId: id });
    const previous = { students: { b: { scoreTotal: 2 } }, groups: {}, sessionTotals: { other: { penalty: 1, clear: 0 } }, revisionPending: [target('a')] };
    const current = { students: { a: { scoreTotal: 4 } }, groups: {}, sessionTotals: { other: { penalty: 3, clear: 0 } }, revisionPending: [target('b')] };
    const added = { students: { a: { scoreTotal: 4 } }, groups: {}, sessionTotals: { other: { penalty: 2, clear: 0 } } };
    const done = completeRevisionSnapshot(previous, current, added);
    assert.deepEqual(done.students, { a: { scoreTotal: 4 }, b: { scoreTotal: 2 } });
    assert.deepEqual(done.sessionTotals, { other: { penalty: 3, clear: 0 } });
    assert.equal(done.revisionPending, undefined, 'new live issue on an already settled row does not re-settle that historical row');
    assert.deepEqual(unsettledRevisionTargets({ ...done, revisionPending: [target('b')] }), [], 'older partial Draft metadata also cannot add a settled target twice');
    assert.deepEqual(previous.students, { b: { scoreTotal: 2 } });
});
test('unresolved student only blocks that target, not other students/teams/classes; all-student batches remain atomic', () => {
    const events = race();
    const cls = { id: 'c', groupCount: 2 }, students = [{ id: 's', classId: 'c' }, { id: 'other', classId: 'c' }];
    const options = { cls, students, events, amount: 1, direction: 1 };
    assert.throws(() => planScoreBatch({ ...options, scope: 'student', targetId: 's' }), /更正鏈需處理/);
    assert.throws(() => planScoreBatch({ ...options, scope: 'allStudents' }), /更正鏈需處理/);
    assert.equal(planScoreBatch({ ...options, scope: 'student', targetId: 'other' }).rows[0].after, 1);
    assert.equal(planScoreBatch({ ...options, scope: 'allGroups' }).rows.length, 2);
    assert.doesNotThrow(() => assertScoreRevisions(events, 'another'));
    const resolved = merge(events, applyRevisionResolution(events, planRevisionResolution(events, 'c'), 100));
    assert.equal(planScoreBatch({ ...options, events: resolved, scope: 'allStudents' }).rows.length, 2);
});
