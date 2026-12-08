// 同步引擎 + 真正的 Sheets adapter，對 REST 模擬器測試：雙裝置、離線佇列、冪等、重試、授權過期、衝突、競態、墓碑、手動改表
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSheetsEmulator, createMemoryLocal } from './helpers/sheets-emulator.mjs';
import { createSheetsAdapter, createSpreadsheet, parseSpreadsheetId, findAppSpreadsheets } from '../src/sync/sheets-adapter.js';
import { classifyHttp } from '../src/sync/engine.js';
import { createSyncEngine, backoffMs, SyncError, diffKeys } from '../src/sync/engine.js';
import { SYNC_TABLES, headerOf } from '../src/sync/schema.js';
import { projectRecords, getRecord, buildChangeEvents } from '../src/core/homework.js';
import { reviseScoreEvent } from '../src/core/score-operations.js';
import { computeTotals } from '../src/core/score.js';
import { xpLedger, sumXp } from '../src/core/xp.js';
import { planRevisionResolution, applyRevisionResolution } from '../src/core/score-revisions.js';
import { planRedeemIncrease, applyRedeemIncrease } from '../src/core/classes.js';
import { TEACHER_APP_VERSION, observeDeviceVersions, deviceVersionStatus, planDeviceRetirement, planContradictionRetirement, applyDeviceRetirement } from '../src/core/device-versions.js';
import { entityHash } from '../src/core/ids.js';

const TOKEN = 'test-token';
const setup = async (initialA = {}, initialB = {}) => {
    const emu = createSheetsEmulator();
    const getToken = async () => TOKEN;
    const id = await createSpreadsheet({ title: 'FHES 測試', getToken, fetchFn: emu.fetch });
    const dev = (name, initial) => {
        const local = createMemoryLocal(initial);
        let token = TOKEN;
        const remote = createSheetsAdapter({ spreadsheetId: id, getToken: async () => token, fetchFn: emu.fetch });
        const engine = createSyncEngine({ local, remote, deviceId: name, now: () => Date.now() });
        return { local, remote, engine, setToken: (t) => { token = t; } };
    };
    return { emu, id, A: dev('devA', initialA), B: dev('devB', initialB) };
};
const student = (id, name, seat) => ({ id, classId: 'c1', seat, name, group: 1, removed: false });
const event = (id, delta = 1) => ({ id, classId: 'c1', ts: 1000 + Number(id.replace(/\D/g, '') || 0), date: '2026-11-24', targetType: 'student', targetId: 's1', kind: 'score', delta, status: 'confirmed', xpv: 1, xpGroup: 1 });
const noOverwrite = (emu) => assert.ok(!emu.writes.some(w => w.kind === 'CLEAR'), 'no clear / whole-sheet overwrite');

test('contradictory same-rev SyncMeta evidence can be explicitly retired, synced to another device, then blocks again for fresh evidence', async () => {
    const { A, B, id, emu } = await setup({ syncMeta: [{ id: 'devA', appVersion: 'v6.2', name: '合成遺失機', lastSyncAt: 1 }] }, { syncMeta: [{ id: 'devB', appVersion: TEACHER_APP_VERSION }] });
    let clock = 10_000;
    B.engine = createSyncEngine({ local: B.local, remote: B.remote, deviceId: 'devB', now: () => ++clock });
    const C = { local: createMemoryLocal({ syncMeta: [{ id: 'devC', appVersion: TEACHER_APP_VERSION }] }) };
    C.engine = createSyncEngine({ local: C.local, remote: B.remote, deviceId: 'devC' });
    for (const dev of [B, C]) dev.local.observeDeviceVersions = async rows => { dev.gate = observeDeviceVersions(dev.gate, rows, id); };
    const status = dev => deviceVersionStatus(dev.gate, id, dev.local.all('syncMeta'));
    await A.engine.sync(); await B.engine.sync();
    const remote = emu.rows(id, 'SyncMeta').find(r => r[0] === 'devA'), before = structuredClone(remote);
    const edit = name => { const entity = { ...JSON.parse(remote[6]), name }; remote[6] = JSON.stringify(entity); remote[2] = entityHash(entity); };
    edit('合成手改名稱');
    await B.engine.sync();
    assert.match(status(B).message, /請檢查試算表是否被手動改過/);
    const plan = planContradictionRetirement(B.gate, id, 'devA');
    const saved = applyDeviceRetirement(B.gate, id, {}, plan, { confirmed: true, now: 400, byDevice: 'devB' });
    Object.values(saved).forEach(marker => B.local.put('syncMeta', marker));
    const original = structuredClone(remote);
    await B.engine.sync(); await C.engine.sync();
    assert.equal(status(B).blocked.length, 0); assert.equal(status(C).blocked.length, 0);
    assert.equal(B.gate.devices.find(d => d.id === 'devB').ambiguous, false, 'successful writes retain actual row timestamp, never a later synthetic observation time');
    assert.deepEqual(emu.rows(id, 'SyncMeta').find(r => r[0] === 'devA'), original);
    assert.equal(original[1], before[1]);
    assert.deepEqual(C.local.get('syncMeta', Object.keys(saved)[0]), Object.values(saved)[0]);
    edit('合成第三個內容'); await B.engine.sync(); await C.engine.sync();
    assert.equal(status(B).blocked.length, 1); assert.equal(status(C).blocked.length, 1);
    assert.deepEqual(B.local.get('syncMeta', Object.keys(saved)[0]), Object.values(saved)[0]);
    noOverwrite(emu);
});

test('same highest-revision duplicate device rows retain all contradictory version evidence without changing row deduplication', async () => {
    const { A, B, id, emu } = await setup({ syncMeta: [{ id: 'devA', appVersion: 'v6.2' }] });
    await A.engine.sync();
    const current = emu.rows(id, 'SyncMeta').find(r => r[0] === 'devA'), duplicate = structuredClone(current);
    duplicate[6] = JSON.stringify({ ...JSON.parse(current[6]), name: '合成重複矛盾列' });
    emu.books.get(id).sheets.get('SyncMeta').push(duplicate);
    let gate;
    B.local.observeDeviceVersions = async rows => { gate = observeDeviceVersions(gate, rows, id); };
    const result = await B.engine.sync();
    assert.equal(result.duplicates, 1);
    assert.match(deviceVersionStatus(gate, id).message, /請檢查試算表是否被手動改過/);
    assert.equal(gate.devices.find(d => d.id === 'devA').evidence.length, 2);
    assert.deepEqual(emu.rows(id, 'SyncMeta').filter(r => r[0] === 'devA'), [current, duplicate]);
});

test('receipt retirement is an ordinary retained SyncMeta peer on old clients, propagates to another new client and reblocks on old owner return', async () => {
    const old = { id: 'devA', name: '合成舊機', appVersion: 'v6.2', lastSyncAt: 1 };
    const original = event('e1', 4);
    const { A, B, id, emu } = await setup({ syncMeta: [old], events: [original] }, { syncMeta: [{ id: 'devB', appVersion: TEACHER_APP_VERSION }] });
    const C = { local: createMemoryLocal({ syncMeta: [{ id: 'devC', appVersion: TEACHER_APP_VERSION }] }) };
    C.engine = createSyncEngine({ local: C.local, remote: B.remote, deviceId: 'devC' });
    for (const dev of [A, B, C]) dev.local.observeDeviceVersions = async rows => { dev.gate = observeDeviceVersions(dev.gate, rows, id); };
    const statusOf = dev => deviceVersionStatus(dev.gate, id, dev.local.all('syncMeta'));
    await A.engine.sync(); await B.engine.sync();
    const before = structuredClone(emu.rows(id, 'SyncMeta').find(r => r[0] === 'devA'));
    assert.equal(statusOf(B).blocked.length, 1);
    const peers = applyDeviceRetirement(B.gate, id, {}, planDeviceRetirement(B.gate, id, 'devA'), { confirmed: true, now: 200, byDevice: 'devB' });
    const marker = Object.values(peers)[0]; B.local.put('syncMeta', marker);
    await B.engine.sync(); await C.engine.sync();
    assert.equal(statusOf(B).blocked.length, 0); assert.equal(statusOf(C).blocked.length, 0);
    assert.equal(statusOf(C).retired.length, 1);
    assert.deepEqual(emu.rows(id, 'SyncMeta').find(r => r[0] === 'devA'), before, 'retirement does not rewrite original device row');
    assert.deepEqual(C.local.get('events', original.id), original);
    A.local.put('syncMeta', { ...old, lastSyncAt: 2 }); await A.engine.sync();
    assert.deepEqual(A.local.get('syncMeta', marker.id), marker, 'legacy peers preserve unknown JSON fields/rows');
    await B.engine.sync(); await C.engine.sync();
    assert.equal(statusOf(B).blocked.length, 1); assert.equal(statusOf(C).blocked.length, 1);
    assert.ok(emu.rows(id, 'SyncMeta').find(r => r[0] === 'devA')[1] > before[1]);
    assert.deepEqual(B.local.get('syncMeta', marker.id), marker); assert.deepEqual(C.local.get('events', original.id), original);
});

test('a genuinely changed local correction still rejects an earlier explicit conflict choice without overwriting cloud evidence', async () => {
    const original = { ...event('e1', 4), batchId: 'synthetic-cas' };
    const { A, B } = await setup({ events: [original] });
    await A.engine.sync(); await B.engine.sync();
    for (const [dev, delta] of [[A, 6], [B, 7]]) {
        const change = reviseScoreEvent(dev.local.get('events', original.id), { delta, reason: '合成原預覽', now: delta, date: original.date, session: '其他' }, dev.local.all('events'));
        [...change.originals, ...change.added].forEach(e => dev.local.put('events', e));
    }
    await A.engine.sync(); assert.equal((await B.engine.sync()).conflicts, 1);
    const [preview] = await B.local.getConflicts();
    const cloud = structuredClone(A.local.get('events', 'fix|e1'));
    B.local.put('events', { ...B.local.get('events', 'fix|e1'), reason: '合成預覽後真正修改原因' });
    const result = await B.engine.sync({ resolutions: [{ key: preview.key, use: 'local', localHash: entityHash(preview.local), remoteHash: entityHash(preview.remote), remoteRev: preview.remoteRev }] });
    assert.equal(result.conflicts, 1); assert.equal(result.pushed, 0); assert.equal(result.decisions.length, 0);
    assert.deepEqual(A.local.get('events', 'fix|e1'), cloud);
    assert.deepEqual((await B.remote.readAll()).events.find(r => r.id === 'fix|e1').entity, cloud);
    assert.equal(B.local.get('events', 'fix|e1').reason, '合成預覽後真正修改原因');
    assert.notEqual(entityHash((await B.local.getConflicts())[0].local), entityHash(preview.local));
});

test('offline devices correcting the same older score conflict on one stable compensation and never reverse twice', async () => {
    const original = event('e1', 4);
    const { A, B, emu, id } = await setup({ events: [original] });
    await A.engine.sync(); await B.engine.sync();
    const revise = (dev, delta, reason, now) => {
        const change = reviseScoreEvent(dev.local.get('events', original.id), { delta, reason, now, date: '2026-12-08', session: '其他' });
        [...change.originals, ...change.added].forEach(e => dev.local.put('events', e));
    };
    revise(A, 6, '合成A修正', 2000); revise(B, null, '合成B撤銷', 3000);
    await A.engine.sync();
    assert.equal((await B.engine.sync()).conflicts, 1);
    const [cf] = await B.local.getConflicts();
    await B.engine.sync({ resolutions: [{ key: cf.key, use: 'remote' }] });
    const events = B.local.all('events');
    assert.equal(events.length, 2);
    assert.equal(computeTotals(events).totals.get('s1').score, 6);
    assert.equal(sumXp(xpLedger(events)).cls.get('c1'), 6);
    assert.equal(emu.rows(id, 'ScoreEvents').length, 2);
    assert.equal((await B.engine.sync()).pushed, 0);
});

test('Reviewer exact race: A edits twice, B revokes offline and chooses B; A descendant is retained as needs attention', async () => {
    const original = event('e1', 4);
    const { A, B } = await setup({ events: [original] });
    await A.engine.sync(); await B.engine.sync();
    const change = (dev, id, delta, now) => {
        const c = reviseScoreEvent(dev.local.get('events', id), { delta, reason: '合成競爭更正', now, date: '2026-12-08', session: '其他' });
        [...c.originals, ...c.added].forEach(e => dev.local.put('events', e));
    };
    change(A, 'e1', 6, 2000); change(A, 'fix|e1', 5, 3000); change(B, 'e1', null, 4000);
    await A.engine.sync(); await B.engine.sync();
    const [cf] = await B.local.getConflicts();
    const result = await B.engine.sync({ resolutions: [{ key: cf.key, use: 'local' }] });
    assert.equal(result.revisionIssues.length, 1);
    assert.equal(result.conflicts, 1, 'unresolved chain must not acknowledge scheduled success');
    assert.equal(result.revisionIssues[0].id, 'fix|fix|e1');
    const events = B.local.all('events');
    assert.equal(events.find(e => e.id === 'fix|fix|e1').correction.to, 5, 'other-device descendant is not deleted/rewritten');
    assert.equal(computeTotals(events).totals.get('s1').score, 0);
    assert.equal(sumXp(xpLedger(events)).cls.get('c1') || 0, 0);
    assert.equal((await B.engine.sync()).revisionIssues.length, 1, 'no-op sync cannot hide the warning');
});

test('acknowledged stale descendant syncs as ordinary JSON, unblocks both devices and preserves original history', async () => {
    const original = event('e1', 4);
    const first = reviseScoreEvent(original, { delta: 6, reason: '合成A', now: 2, date: original.date });
    const later = reviseScoreEvent(first.added[0], { delta: 5, reason: '合成A後續', now: 3, date: original.date });
    const revoke = reviseScoreEvent(original, { reason: '合成B撤銷', now: 4, date: original.date });
    const events = [revoke.originals[0], { ...revoke.added[0], undone: true }, later.added[0]];
    const { A, B, emu, id } = await setup({ events });
    await A.engine.sync(); await B.engine.sync();
    const plan = planRevisionResolution(B.local.all('events'), 'c1');
    const marked = applyRevisionResolution(B.local.all('events'), plan, 100);
    marked.forEach(e => B.local.put('events', e));
    assert.equal((await B.engine.sync()).conflicts, 0);
    assert.equal((await A.engine.sync()).revisionIssues.length, 0);
    for (const dev of [A, B]) {
        const rows = dev.local.all('events');
        assert.equal(rows.length, 3); assert.equal(computeTotals(rows).totals.get('s1').score, 0); assert.equal(xpLedger(rows).length, 0);
        rows.forEach(e => { const { revisionResolution: _marker, ...raw } = e; assert.deepEqual(JSON.parse(JSON.stringify(raw)), JSON.parse(JSON.stringify(events.find(o => o.id === e.id)))); });
        assert.deepEqual(applyRevisionResolution(rows, plan, 200), []);
    }
    assert.equal(emu.rows(id, 'ScoreEvents').length, 3);
    assert.equal((await B.engine.sync()).pushed, 0); noOverwrite(emu);
});

test('two offline devices each confirm fixed-list +30: whole-row conflict and one chosen version, never +60', async () => {
    const cls = { id: 'c1', name: '合成雙離線', redeemItems: [{ name: '自訂固定', cost: 17 }, { name: '小文具', cost: 10 }] };
    const { A, B, emu, id } = await setup({ classes: [cls] });
    await A.engine.sync(); await B.engine.sync();
    const upgrade = (dev, at) => { const current = dev.local.get('classes', 'c1'); dev.local.put('classes', applyRedeemIncrease(current, planRedeemIncrease(current), at)); };
    upgrade(A, 100); upgrade(B, 200);
    assert.deepEqual(A.local.get('classes', 'c1').redeemItems.map(i => i.cost), [47, 40]);
    assert.deepEqual(B.local.get('classes', 'c1').redeemItems.map(i => i.cost), [47, 40]);
    await A.engine.sync(); assert.equal((await B.engine.sync()).conflicts, 1);
    const [cf] = await B.local.getConflicts();
    assert.equal(cf.key, 'classes|c1'); assert.equal(cf.local.redeemPriceUpgrade.at, 200); assert.equal(cf.remote.redeemPriceUpgrade.at, 100);
    assert.equal((await B.engine.sync({ resolutions: [{ key: cf.key, use: 'local', localHash: undefined, remoteHash: undefined, remoteRev: cf.remoteRev }] })).conflicts, 0);
    await A.engine.sync();
    for (const dev of [A, B]) {
        const saved = dev.local.get('classes', 'c1');
        assert.deepEqual(saved.redeemItems.map(i => i.cost), [47, 40]); assert.equal(saved.redeemPriceUpgrade.at, 200);
        assert.throws(() => planRedeemIncrease(saved), /已使用加價/);
        assert.equal((await dev.engine.sync()).pushed, 0);
    }
    const cloud = JSON.parse(emu.rows(id, 'Classes')[0][6]);
    assert.deepEqual(cloud.redeemItems.map(i => i.cost), [47, 40]); assert.equal(emu.rows(id, 'Classes').length, 1); noOverwrite(emu);
});

test('an actual owner sync re-attests an identical metadata payload, never upgrading other device IDs', async () => {
    const own = { id: 'devA', appVersion: TEACHER_APP_VERSION, lastSyncAt: 1 };
    const { A, emu, id } = await setup({ syncMeta: [own] });
    await A.engine.sync();
    emu.setCell(id, 'SyncMeta', 2, 1, 2); emu.setCell(id, 'SyncMeta', 2, 5, 'devB');
    let gate = observeDeviceVersions(null, [{ id: 'devA', appVersion: 'v6.2', rev: 1, sourceDevice: 'devA' }, { id: 'devB', appVersion: 'v6.2', rev: 1, sourceDevice: 'devB' }], id);
    A.local.observeDeviceVersions = async rows => { gate = observeDeviceVersions(gate, rows, id); };
    await A.engine.sync();
    assert.equal(emu.rows(id, 'SyncMeta')[0][5], 'devA'); assert.equal(emu.rows(id, 'SyncMeta')[0][1], 3);
    assert.equal(deviceVersionStatus(gate, id).blocked.some(d => d.id === 'devA'), false);
    assert.equal(deviceVersionStatus(gate, id).blocked.some(d => d.id === 'devB'), true);
});

test('primary assignment needs a confirmed common setting; safe one-sided changes get a receipt, two-sided changes stop', async () => {
    const { A, B } = await setup({ students: [student('s1', '合成甲', 1)], settings: [{ id: 'primaryDevice', value: { id: 'devA', name: '合成教室電腦', assignedAt: 1 } }] });
    await A.engine.sync(); await B.engine.sync();
    A.local.put('students', { ...A.local.get('students', 's1'), name: '主要電腦修改' });
    const pushed = await A.engine.sync();
    assert.equal(pushed.decisions.length, 1);
    assert.equal(pushed.decisions[0].source.name, '合成教室電腦');
    const pulled = await B.engine.sync();
    assert.equal(pulled.decisions.length, 1);
    assert.equal(pulled.decisions[0].use, 'remote');
    A.local.put('students', { ...A.local.get('students', 's1'), name: 'A又改' });
    B.local.put('students', { ...B.local.get('students', 's1'), name: 'B也改' });
    await A.engine.sync();
    const conflict = await B.engine.sync();
    assert.equal(conflict.conflicts, 1);
    assert.equal(conflict.decisions.length, 0);
    const [cf] = await B.local.getConflicts();
    assert.equal(cf.base.name, '主要電腦修改');
    assert.ok(cf.remoteRev > 0);
});
test('unknown primary stays manual for conflicts; a choice from an older preview never overwrites a newer row', async () => {
    const { A, B } = await setup({ students: [student('s1', '合成原值', 1)] });
    await A.engine.sync(); await B.engine.sync();
    B.local.put('students', { ...B.local.get('students', 's1'), name: 'B修改' });
    A.local.put('students', { ...A.local.get('students', 's1'), name: 'A修改' }); await A.engine.sync();
    assert.equal((await B.engine.sync()).conflicts, 1);
    const [old] = await B.local.getConflicts();
    A.local.put('students', { ...A.local.get('students', 's1'), name: 'A更新後' }); await A.engine.sync();
    const r = await B.engine.sync({ resolutions: [{ key: old.key, use: 'local', remoteRev: old.remoteRev }] });
    assert.equal(r.conflicts, 1);
    assert.equal(r.pushed, 0);
    assert.equal(A.local.get('students', 's1').name, 'A更新後');
});
test('a local CAS race on pull reports incomplete and never emits a primary adoption receipt', async () => {
    const { A, B } = await setup({ students: [student('s1', '合成基準', 1)], settings: [{ id: 'primaryDevice', value: { id: 'devA', name: '合成主要', assignedAt: 1 } }] });
    await A.engine.sync(); await B.engine.sync();
    A.local.put('students', { ...A.local.get('students', 's1'), name: '主要版本' }); await A.engine.sync();
    const originalApply = B.local.apply;
    B.local.apply = async (table, puts, dels, expected) => {
        if (table === 'students') { B.local.put(table, { ...B.local.get(table, 's1'), name: '下載途中本機改名' }); }
        return originalApply(table, puts, dels, expected);
    };
    const r = await B.engine.sync();
    assert.equal(r.raced, 1);
    assert.equal(r.decisions.length, 0);
    assert.equal(B.local.get('students', 's1').name, '下載途中本機改名');
    assert.equal((await B.engine.sync()).conflicts, 1);
});

test('createSpreadsheet makes every sheet with its header row; URL parsing', async () => {
    const { emu, id } = await setup();
    for (const t of SYNC_TABLES) assert.deepEqual(emu.books.get(id).sheets.get(t.sheet)[0], headerOf(t), t.sheet);
    assert.equal(parseSpreadsheetId(`https://docs.google.com/spreadsheets/d/${'a'.repeat(30)}/edit#gid=0`), 'a'.repeat(30));
    assert.equal(parseSpreadsheetId('not a sheet'), null);
});

test('device A uploads, device B (empty) downloads everything; repeated sync is a no-op', async () => {
    const { emu, id, A, B } = await setup({ classes: [{ id: 'c1', name: '三年一班', groupCount: 4 }], students: [student('s1', '測試甲', 1), student('s2', '測試乙', 2)], events: [event('e1'), event('e2')] });
    const a1 = await A.engine.sync();
    assert.equal(a1.appended, 5);
    assert.equal(await A.engine.pending(), 0);
    const b1 = await B.engine.sync();
    assert.equal(b1.pulled, 5);
    assert.deepEqual(B.local.all('students').map(s => s.name).sort(), ['測試乙', '測試甲']);
    const a2 = await A.engine.sync(); const b2 = await B.engine.sync();
    assert.equal(a2.pushed + a2.pulled + b2.pushed + b2.pulled, 0, 'idempotent');
    assert.equal(emu.rows(id, 'ScoreEvents').length, 2);
    noOverwrite(emu);
});

test('an edit updates exactly one row (row-level write, never the whole sheet)', async () => {
    const { emu, id, A, B } = await setup({ students: [student('s1', '測試甲', 1), student('s2', '測試乙', 2)] });
    await A.engine.sync(); await B.engine.sync();
    const before = emu.writes.length;
    A.local.put('students', { ...A.local.get('students', 's2'), name: '測試乙乙' });
    const r = await A.engine.sync();
    assert.equal(r.updated, 1);
    const w = emu.writes.slice(before).filter(x => x.kind !== 'header');
    assert.deepEqual(w.map(x => [x.kind, x.sheet, x.rows]), [['update', 'Students', 1]]);
    await B.engine.sync();
    assert.equal(B.local.get('students', 's2').name, '測試乙乙');
    assert.equal(emu.rows(id, 'Students').length, 2);
});

test('offline queue: changes made while the network is down are kept and pushed later', async () => {
    const { emu, A, B } = await setup({ classes: [{ id: 'c1', name: 'X' }] });
    await A.engine.sync();
    ['e1', 'e2', 'e3'].forEach(e => A.local.put('events', event(e)));
    emu.fault({ network: true, times: 1 });
    await assert.rejects(A.engine.sync(), (e) => e.kind === 'network' && e.retryable);
    assert.equal(await A.engine.pending(), 3, 'queued locally');
    const r = await A.engine.sync();
    assert.equal(r.appended, 3);
    await B.engine.sync();
    assert.equal(B.local.all('events').length, 3);
});

test('append whose response is lost (write actually succeeded) never creates duplicates on retry', async () => {
    const { emu, id, A } = await setup({ events: [event('e1'), event('e2')] });
    emu.fault({ match: /:append/, afterApply: true, network: true, times: 1 });
    await assert.rejects(A.engine.sync(), (e) => e.kind === 'network');
    assert.equal(emu.rows(id, 'ScoreEvents').length, 2, 'rows were written');
    const r = await A.engine.sync();
    assert.equal(r.appended, 0, 'recognised as already uploaded');
    assert.equal(emu.rows(id, 'ScoreEvents').length, 2, 'no duplicate rows');
    assert.equal(await A.engine.pending(), 0);
});

test('429 / 5xx are retryable with growing backoff and do not lose data', async () => {
    const { emu, A } = await setup({ events: [event('e1')] });
    emu.fault({ status: 429, times: 1 }); emu.fault({ status: 503, times: 1 });
    await assert.rejects(A.engine.sync(), (e) => e.kind === 'rate' && e.retryable);
    await assert.rejects(A.engine.sync(), (e) => e.kind === 'server' && e.retryable);
    const r = await A.engine.sync();
    assert.equal(r.appended, 1);
    assert.ok(backoffMs(0) < backoffMs(1) && backoffMs(1) < backoffMs(2));
    assert.equal(backoffMs(20), 5 * 60_000, 'capped at 5 minutes');
});

test('expired / revoked OAuth token: auth error, not retried automatically, outbox kept; works after re-auth', async () => {
    const { emu, A } = await setup({ events: [event('e1')] });
    A.setToken('expired-token');
    await assert.rejects(A.engine.sync(), (e) => e.kind === 'auth' && !e.retryable);
    assert.equal(await A.engine.pending(), 1);
    emu.addToken('fresh-token'); A.setToken('fresh-token');
    assert.equal((await A.engine.sync()).appended, 1);
});

test('permission denied (403) and missing spreadsheet (404) are reported clearly', async () => {
    const { emu, A } = await setup({ events: [event('e1')] });
    emu.fault({ status: 403, times: 1 });
    await assert.rejects(A.engine.sync(), (e) => e.kind === 'permission');
    const lost = createSyncEngine({ local: createMemoryLocal(), remote: createSheetsAdapter({ spreadsheetId: 'x'.repeat(30), getToken: async () => TOKEN, fetchFn: emu.fetch }), deviceId: 'z' });
    await assert.rejects(lost.sync(), (e) => e.kind === 'notfound');
});

test('two devices change the same record offline → conflict; nothing is silently overwritten; teacher resolves', async () => {
    const { emu, id, A, B } = await setup({ students: [student('s1', '原名', 1)] });
    await A.engine.sync(); await B.engine.sync();
    A.local.put('students', { ...A.local.get('students', 's1'), name: 'A改的' });
    B.local.put('students', { ...B.local.get('students', 's1'), name: 'B改的' });
    await A.engine.sync();
    const rb = await B.engine.sync();
    assert.equal(rb.conflicts, 1);
    assert.equal(B.local.get('students', 's1').name, 'B改的', 'local kept');
    assert.match(JSON.stringify(emu.rows(id, 'Students')[0]), /A改的/, 'remote kept');
    const [c] = await B.local.getConflicts();
    assert.deepEqual(diffKeys(c.local, c.remote), ['name']);
    // 老師選「用本機」
    const r = await B.engine.sync({ resolutions: [{ key: c.key, use: 'local' }] });
    assert.equal(r.conflicts, 0); assert.equal(r.updated, 1);
    await A.engine.sync();
    assert.equal(A.local.get('students', 's1').name, 'B改的');
});

test('conflict resolved with the cloud version', async () => {
    const { A, B } = await setup({ students: [student('s1', '原名', 1)] });
    await A.engine.sync(); await B.engine.sync();
    A.local.put('students', { ...A.local.get('students', 's1'), name: 'A版' });
    B.local.put('students', { ...B.local.get('students', 's1'), name: 'B版' });
    await A.engine.sync(); await B.engine.sync();
    const [c] = await B.local.getConflicts();
    await B.engine.sync({ resolutions: [{ key: c.key, use: 'remote' }] });
    assert.equal(B.local.get('students', 's1').name, 'A版');
    assert.equal((await B.local.getConflicts()).length, 0);
});

test('identical change on both devices is not a conflict', async () => {
    const { A, B } = await setup({ students: [student('s1', '原名', 1)] });
    await A.engine.sync(); await B.engine.sync();
    A.local.put('students', { ...A.local.get('students', 's1'), name: '一樣' });
    B.local.put('students', { ...B.local.get('students', 's1'), name: '一樣' });
    await A.engine.sync();
    assert.equal((await B.engine.sync()).conflicts, 0);
});

test('race: another device writes the row between our read and our update → we skip, next sync shows a conflict', async () => {
    const { emu, id, A, B } = await setup({ students: [student('s1', '原名', 1)] });
    await A.engine.sync(); await B.engine.sync();
    A.local.put('students', { ...A.local.get('students', 's1'), name: 'A的' });
    const origRead = A.remote.readRows;
    A.remote.readRows = async (t, rows) => {   // 在 A 確認之前，B 搶先寫入
        B.local.put('students', { ...B.local.get('students', 's1'), name: 'B搶先' });
        await B.engine.sync();
        return origRead(t, rows);
    };
    const r = await A.engine.sync();
    assert.equal(r.raced, 1); assert.equal(r.updated, 0);
    assert.match(JSON.stringify(emu.rows(id, 'Students')[0]), /B搶先/, "B's write is not clobbered");
    A.remote.readRows = origRead;
    assert.equal((await A.engine.sync()).conflicts, 1);
});

test('deletion becomes a tombstone (data kept in the sheet) and propagates', async () => {
    const { emu, id, A, B } = await setup({ events: [event('e1'), event('e2')] });
    await A.engine.sync(); await B.engine.sync();
    A.local.del('events', 'e2');
    assert.equal((await A.engine.sync()).updated, 1);
    const row = emu.rows(id, 'ScoreEvents').find(r => r[0] === 'e2');
    assert.equal(row[4], 1, 'deleted flag');
    assert.match(row[6], /"id":"e2"/, 'data kept');
    await B.engine.sync();
    assert.equal(B.local.get('events', 'e2'), undefined);
});

test('a row deleted by hand in Google Sheets does not delete local data; it is re-uploaded', async () => {
    const { emu, id, A } = await setup({ students: [student('s1', '甲', 1), student('s2', '乙', 2)] });
    await A.engine.sync();
    emu.deleteRow(id, 'Students', 2);
    const r = await A.engine.sync();
    assert.equal(r.appended, 1);
    assert.equal(A.local.all('students').length, 2);
    assert.equal(emu.rows(id, 'Students').length, 2);
});

test('corrupted cells and duplicate rows in the sheet are reported and never crash or overwrite', async () => {
    const { emu, id, A, B } = await setup({ students: [student('s1', '甲', 1), student('s2', '乙', 2)] });
    await A.engine.sync();
    emu.setCell(id, 'Students', 2, 6, '{broken json');
    const sheet = emu.books.get(id).sheets.get('Students');
    sheet.push([...sheet[2]]);                                     // s2 的重複列
    const r = await B.engine.sync();
    assert.equal(r.badRows, 1); assert.equal(r.duplicates, 1);
    assert.equal(B.local.get('students', 's1'), undefined, 'broken row is not imported');
    assert.equal(B.local.get('students', 's2').name, '乙');
});

test('student names starting with "=" are stored as plain text (no formula injection)', async () => {
    const { emu, id, A, B } = await setup({ students: [student('s1', '=HYPERLINK("http://x","點我")', 1)] });
    await A.engine.sync(); await B.engine.sync();
    assert.equal(B.local.get('students', 's1').name, '=HYPERLINK("http://x","點我")');
    assert.equal(emu.rows(id, 'Students')[0][9], '=HYPERLINK("http://x","點我")');
});

test('homework edits from two devices on the same cell sync as separate events and surface as a homework conflict', async () => {
    const asg = { id: 'A1', classId: 'c1', typeId: 'hwt-02', assignedDate: '2026-11-24', dueDate: null };
    const { A, B } = await setup({ hwAssignments: [asg] });
    await A.engine.sync(); await B.engine.sync();
    let n = 0;
    const mk = (dev, value) => buildChangeEvents({ records: projectRecords(dev.local.all('hwEvents'), [asg]), classId: 'c1', assignmentId: 'A1', studentIds: ['s1'], field: 'submission', value },
        { uid: () => `h${dev === A ? 'a' : 'b'}${++n}`, now: 5000 + n, date: '2026-11-24', deviceId: dev === A ? 'A' : 'B' }).events;
    mk(A, 'submitted').forEach(e => A.local.put('hwEvents', e));
    mk(B, 'missing').forEach(e => B.local.put('hwEvents', e));
    await A.engine.sync(); await B.engine.sync(); await A.engine.sync();
    for (const dev of [A, B]) {
        const evs = dev.local.all('hwEvents');
        assert.equal(evs.length, 2, 'both events kept (append-only, no row conflict)');
        assert.ok(getRecord(projectRecords(evs, [asg]), 'A1', 's1').conflict, 'teacher sees a homework conflict');
    }
});

test('SyncError carries kind and retryable flag', () => {
    const e = new SyncError('rate', 'x', { retryable: true });
    assert.equal(e.kind, 'rate'); assert.equal(e.retryable, true);
});

test('BUG-006: versions that differ only in updatedAt merge automatically (newest wins); real edits still conflict', async () => {
    const { A, B } = await setup({ classes: [{ id: 'c1', name: '班', updatedAt: 1 }] });
    await A.engine.sync(); await B.engine.sync();
    A.local.put('classes', { ...A.local.get('classes', 'c1'), updatedAt: 50 });
    B.local.put('classes', { ...B.local.get('classes', 'c1'), updatedAt: 60 });
    await A.engine.sync();
    const r = await B.engine.sync();
    assert.equal(r.conflicts, 0);
    await A.engine.sync();
    assert.equal(A.local.get('classes', 'c1').updatedAt, 60, 'newest bookkeeping value wins on both devices');
    A.local.put('classes', { ...A.local.get('classes', 'c1'), name: 'A', updatedAt: 70 });
    B.local.put('classes', { ...B.local.get('classes', 'c1'), name: 'B', updatedAt: 80 });
    await A.engine.sync();
    assert.equal((await B.engine.sync()).conflicts, 1, 'a real content difference is still a conflict');
});

// ---------------------------------------------------------------- v6.3：換電腦登入時自動找回試算表（Drive files.list，drive.file）
const ownerOf = (t) => ({ 'tok-a': 'sub-a', 'tok-b': 'sub-b' })[t] || null;
test('v6.3 findAppSpreadsheets: lists only the signed-in account’s app-created, non-trashed spreadsheets, newest first; reads nothing else', async () => {
    const emu = createSheetsEmulator({ validTokens: [], tokenOwner: ownerOf });
    const asA = async () => 'tok-a'; const asB = async () => 'tok-b';
    assert.deepEqual(await findAppSpreadsheets({ getToken: asA, fetchFn: emu.fetch }), [], 'nothing yet');
    const old = await createSpreadsheet({ title: '班級經營動力站 雲端紀錄（舊）', getToken: asA, fetchFn: emu.fetch });
    const bOnly = await createSpreadsheet({ title: 'B 老師的', getToken: asB, fetchFn: emu.fetch });
    const fresh = await createSpreadsheet({ title: '班級經營動力站 雲端紀錄（新）', getToken: asA, fetchFn: emu.fetch });
    const gone = await createSpreadsheet({ title: '丟掉的', getToken: asA, fetchFn: emu.fetch });
    emu.trash(gone);
    const list = await findAppSpreadsheets({ getToken: asA, fetchFn: emu.fetch });
    assert.deepEqual(list.map(f => f.id), [fresh, old], 'own sheets only, trashed excluded, newest first');
    assert.ok(list.every(f => f.name && f.modifiedTime > 0));
    assert.ok(!list.some(f => f.id === bOnly), 'never a file of another account');
    // 舊的那份之後同步寫入資料 → 變成最新的一份
    const local = createMemoryLocal({ students: [student('s1', '王小明', 1)] });
    await createSyncEngine({ local, remote: createSheetsAdapter({ spreadsheetId: old, getToken: asA, fetchFn: emu.fetch }), deviceId: 'devA' }).sync();
    assert.deepEqual((await findAppSpreadsheets({ getToken: asA, fetchFn: emu.fetch })).map(f => f.id), [old, fresh], 'recently written sheet comes first');
    const drive = emu.requests.filter(r => r.url.startsWith('https://www.googleapis.com/drive/'));
    assert.ok(drive.length >= 2 && drive.every(r => r.method === 'GET'), 'Drive is only ever read');
    for (const r of drive) {
        const u = new URL(r.url);
        assert.match(u.searchParams.get('q'), /mimeType='application\/vnd\.google-apps\.spreadsheet' and trashed=false/);
        assert.equal(u.searchParams.get('fields'), 'files(id,name,modifiedTime)', 'only id, name and modified time are requested');
        assert.ok(!/token|access_token|key=/i.test(r.url), 'no credential in the URL');
    }
});
test('v6.3 findAppSpreadsheets: expired token is an auth error; Drive API not enabled names the Drive API (not Sheets)', async () => {
    const emu = createSheetsEmulator({ validTokens: [], tokenOwner: ownerOf });
    await assert.rejects(findAppSpreadsheets({ getToken: async () => 'tok-expired', fetchFn: emu.fetch }), e => e instanceof SyncError && e.kind === 'auth');
    emu.fault({ match: /drive\/v3\/files/, status: 403, message: 'Google Drive API has not been used in project 1 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=1 SERVICE_DISABLED' });
    await assert.rejects(findAppSpreadsheets({ getToken: async () => 'tok-a', fetchFn: emu.fetch }), e => e.kind === 'config' && /Google Drive API/.test(e.message) && !/Sheets API/.test(e.message));
    // Sheets 的訊息不變（BUG-014）
    assert.match(classifyHttp(403, '{"error":{"message":"Google Sheets API has not been used in project 1 before or it is disabled. SERVICE_DISABLED"}}').message, /Google Sheets API/);
});
