import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduledSlots, nextScheduledSlot, completeScheduledSlots } from '../src/core/sync-schedule.js';
const at = time => Date.parse(`2026-12-08T${time}:00+08:00`);
const fresh = () => ({ startedAt: at('06:50'), completedThrough: 0 });
test('Taipei 07/16 exact boundaries, two missed slots, reopen, rollback and next day', () => {
    assert.deepEqual(scheduledSlots(fresh(), at('06:59')), []);
    assert.deepEqual(scheduledSlots(fresh(), at('07:00')), [at('07:00')]);
    const state = completeScheduledSlots(fresh(), [at('07:00')], {}, at('07:01'));
    assert.equal(nextScheduledSlot(at('07:01'), state.completedThrough), at('16:00'));
    assert.deepEqual(scheduledSlots(JSON.parse(JSON.stringify(state)), at('16:00')), [at('16:00')]);
    const both = scheduledSlots(fresh(), at('17:00'));
    assert.deepEqual(both, [at('07:00'), at('16:00')]);
    const done = completeScheduledSlots(fresh(), both, {}, at('17:00'));
    assert.deepEqual(scheduledSlots(done, at('07:00')), [], 'clock rollback never replays a receipt');
    assert.equal(nextScheduledSlot(at('17:00'), done.completedThrough), Date.parse('2026-12-09T07:00:00+08:00'));
    assert.deepEqual(scheduledSlots(done, at('17:00')), []);
});
test('offline/auth failure, conflicts/race/bad rows never acknowledge slots; recovery catches up', () => {
    const state = fresh(); const due = scheduledSlots(state, at('17:00'));
    for (const stats of [null, { conflicts: 1 }, { raced: 1 }, { badRows: 1 }]) assert.equal(completeScheduledSlots(state, due, stats, at('17:00')), state);
    assert.equal(scheduledSlots(state, at('17:00')).length, 2);
    assert.equal(completeScheduledSlots(state, due, { conflicts: 0, raced: 0, badRows: 0 }, at('17:00')).completedThrough, at('16:00'));
    assert.deepEqual(scheduledSlots(null, at('17:00')), []);
});
