import test from 'node:test';
import assert from 'node:assert/strict';
import { editableScore, reviseScoreEvent, undoScoreBatch, assertNewScoreEvents } from '../src/core/score-operations.js';
import { scoreRevisionView, planRevisionResolution, applyRevisionResolution } from '../src/core/score-revisions.js';
import { computeTotals, normalizeEvent } from '../src/core/score.js';
import { entityHash } from '../src/core/ids.js';
import { xpLedger, sumXp } from '../src/core/xp.js';
import { TEACHER_APP_VERSION, compareAppVersions, observeDeviceVersions, deviceVersionStatus, assertDeviceVersions } from '../src/core/device-versions.js';
import { createStudentApi } from '../src/sync/student-api.js';
import { createSyncEngine } from '../src/sync/engine.js';
import { createMemoryLocal } from './helpers/sheets-emulator.mjs';

const original = { id: 'orig', classId: 'c', targetType: 'student', targetId: 's', kind: 'score', delta: 4, ts: 1, date: '2026-12-08', status: 'confirmed', xpv: 1, xpGroup: 1, batchId: 'batch' };
const options = (now, delta) => ({ now, delta, date: '2026-12-08', session: '其他', reason: '合成第三輪' });
const apply = (events, changes) => events.filter(e => !changes.originals.some(x => x.id === e.id)).concat(changes.originals, changes.added);
test('new corrections already include reviewNote default and retain their hash through ordinary normalization', () => {
    const before = structuredClone(original);
    const correction = reviseScoreEvent(original, options(2, 6), [original]).added[0];
    const hash = entityHash(correction);
    assert.equal(correction.reviewNote, '');
    assert.equal(normalizeEvent(correction), false);
    assert.equal(entityHash(correction), hash);
    assert.deepEqual(original, before, 'constructor must not normalize or alter the original');
    correction.reason = '合成真正變更';
    assert.notEqual(entityHash(correction), hash);
});
const handledRace = () => {
    const first = reviseScoreEvent(original, options(2, 6), [original]);
    const later = reviseScoreEvent(first.added[0], options(3, 5), apply([original], first));
    const b = reviseScoreEvent(original, options(4, 7), [original]);
    const events = [b.originals[0], b.added[0], later.added[0]];
    const marked = applyRevisionResolution(events, planRevisionResolution(events, 'c'), 5);
    return events.map(e => marked.find(m => m.id === e.id) || e);
};
test('handled A4→6→5/B4→7 evidence cannot be overwritten by a later 7→9, revoke or batch undo', () => {
    const events = handledRace(), source = events.find(e => e.id === 'fix|orig'), before = JSON.stringify(events);
    assert.equal(computeTotals(events).totals.get('s').score, 7); assert.equal(sumXp(xpLedger(events)).cls.get('c'), 7);
    assert.equal(scoreRevisionView(events).issues.length, 0); assert.equal(editableScore(source, events), false);
    assert.equal(editableScore(original), false, 'an editable verdict requires a ledger');
    for (const delta of [9, null]) assert.throws(() => reviseScoreEvent(source, options(6, delta), events), /已有後續更正.*不能改寫/);
    const neighbour = { ...original, id: 'other', targetId: 'other' };
    assert.throws(() => undoScoreBatch([...events, neighbour], 'c', 'batch', options(6, null)), /已有後續更正/);
    assert.equal(JSON.stringify(events), before); assert.ok(events.find(e => e.id === 'fix|fix|orig').revisionResolution);
    assert.throws(() => reviseScoreEvent({ ...source, undone: false }, options(7, 9), events.map(e => e.id === 'fix|fix|orig' ? { ...e, revisionResolution: undefined } : e)), /已有後續更正/);
});
test('unoccupied sequential corrections/batch undo remain legal; all event ID collisions reject before any mutation', () => {
    let events = [original, { ...original, id: 'other', targetId: 'other' }];
    const a = reviseScoreEvent(original, options(2, 6), events); assertNewScoreEvents(events, a.added); events = apply(events, a);
    const b = reviseScoreEvent(a.added[0], options(3, 5), events); assertNewScoreEvents(events, b.added); events = apply(events, b);
    const undone = undoScoreBatch(events, 'c', 'batch', options(4, null)); assertNewScoreEvents(events, undone.added);
    assert.equal(computeTotals(apply(events, undone)).totals.get('s').score, 0);
    const before = JSON.stringify(events);
    assert.throws(() => assertNewScoreEvents(events, [original]), /ID 已存在.*整批/);
    assert.throws(() => assertNewScoreEvents(events, [{ ...original, id: 'new' }, { ...original, id: 'new' }]), /ID 已存在/);
    assert.equal(JSON.stringify(events), before);
});

const row = (id, appVersion, rev = 1, sourceDevice = id) => ({ id, name: `合成${id}`, appVersion, rev, sourceDevice, at: rev, deleted: false });
test('strict numeric version comparison handles old two-part versions and rejects unverifiable forms', () => {
    assert.equal(compareAppVersions('v6.2', '6.2.0'), 0); assert.equal(compareAppVersions('v6.10', TEACHER_APP_VERSION), 1);
    assert.equal(compareAppVersions('v6.2', TEACHER_APP_VERSION), -1);
    for (const bad of ['', '6.02', 'v6.2.1-beta', 'v6.2.x', '9007199254740992.2.0']) assert.equal(compareAppVersions(bad, TEACHER_APP_VERSION), null);
});
test('per-sheet old-device block survives self upgrade, peer impersonation, deletion/missing/unknown metadata; own newer receipt recovers', () => {
    assert.match(deviceVersionStatus(undefined, undefined).message, /尚無足夠版本證據/);
    let state = observeDeviceVersions(null, [row('old', 'v6.2')], 'sheet');
    assert.throws(() => assertDeviceVersions(state, 'sheet'), /舊裝置須先升級/);
    state = observeDeviceVersions(state, [row('self', TEACHER_APP_VERSION)], 'sheet');
    for (const rows of [[], [{ ...row('old', TEACHER_APP_VERSION, 2), deleted: true }], [row('old', TEACHER_APP_VERSION, 3, 'self')], [row('old', '', 4)], [row('old', TEACHER_APP_VERSION, 1)], [row('old', TEACHER_APP_VERSION, 3)]]) {
        state = observeDeviceVersions(state, rows, 'sheet'); assert.equal(deviceVersionStatus(state, 'sheet').blocked.length, 1);
    }
    state = observeDeviceVersions(state, [row('old', TEACHER_APP_VERSION, 5)], 'sheet');
    assert.equal(deviceVersionStatus(state, 'sheet').blocked.length, 0);
    assert.equal(deviceVersionStatus(state, 'other-sheet').blocked.length, 0);
    const legacy = observeDeviceVersions(null, [row('legacy', undefined)], 'sheet');
    assert.match(assertDeviceVersions(legacy, 'sheet').message, /未標記資料維持既有發布/);
    assert.equal(deviceVersionStatus(observeDeviceVersions(state, [row('old', 'v6.2', 6)], 'sheet'), 'sheet').blocked.length, 1);
});
test('version observation persists before a later sync-table failure', async () => {
    let gate;
    const local = createMemoryLocal();
    local.observeDeviceVersions = async rows => { gate = observeDeviceVersions(gate, rows, 'sheet'); };
    local.apply = async () => { throw new Error('synthetic apply failure'); };
    const remote = { ensureSchema: async () => {}, readAll: async () => ({ syncMeta: [{ id: 'old', rev: 1, device: 'old', updatedAt: 1, entity: { id: 'old', appVersion: 'v6.2' } }], classes: [{ id: 'c', rev: 1, entity: { id: 'c' } }] }) };
    await assert.rejects(createSyncEngine({ local, remote, deviceId: 'self' }).sync(), /synthetic apply failure/);
    assert.equal(deviceVersionStatus(gate, 'sheet').blocked.length, 1);
});
test('API publication guard blocks ordinary and override writes, recovers after owner upgrade, and rechecks after async preparation', async () => {
    let gate = observeDeviceVersions(null, [row('old', 'v6.2')], 'sheet'); const calls = [];
    const api = createStudentApi({ base: 'https://synthetic.invalid', now: () => 100, publicationGuard: () => assertDeviceVersions(gate, 'sheet'), fetchFn: async (url, opts) => {
        calls.push([url, opts.method]); return new Response(JSON.stringify(url.endsWith('/session') ? { token: 'synthetic', expiresAt: 10000 } : url.endsWith('/classes') ? { classKey: 'synthetic' } : { version: 100, publishedAt: 100 }), { status: 200 });
    } });
    await api.connect({ credential: 'synthetic', nonce: 'synthetic' }); calls.length = 0;
    const data = { cls: { id: 'c', name: '合成班', groupCount: 1 }, students: [], events: [] };
    await assert.rejects(api.publish(data, { today: '2026-12-08' }), /舊版裝置/);
    await assert.rejects(api.publish(data, { today: '2026-12-08', overrideVersion: 1000 }), /舊版裝置/); assert.equal(calls.length, 0);
    gate = observeDeviceVersions(gate, [row('old', TEACHER_APP_VERSION, 2)], 'sheet');
    await api.publish(data, { today: '2026-12-08' }); assert.equal(calls.filter(([, m]) => m === 'PUT').length, 1);
    let checks = 0, puts = 0;
    const racing = createStudentApi({ base: 'https://synthetic.invalid', now: () => 100, publicationGuard: () => { if (++checks === 2) throw new Error('合成晚到舊版收據'); }, fetchFn: async (url, opts) => { if (opts.method === 'PUT') puts++; return new Response(JSON.stringify(url.endsWith('/session') ? { token: 'synthetic', expiresAt: 10000 } : { classKey: 'synthetic' }), { status: 200 }); } });
    await racing.connect({ credential: 'synthetic', nonce: 'synthetic' });
    await assert.rejects(racing.publish(data, { today: '2026-12-08' }), /晚到舊版收據/); assert.equal(puts, 0);
});
