// Synthetic device declarations only; import the production gate with a future app version.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as versions from '../src/core/device-versions.js';

const sheet = 'synthetic-min-compatible';
const row = (changes = {}) => ({ id: 'lost', name: '合成遺失裝置', appVersion: 'v6.2', rev: 2, sourceDevice: 'lost', at: 100, lastSyncAt: 90, deleted: false, ...changes });
const observe = (rows, state) => versions.observeDeviceVersions(state, rows, sheet);
const status = (state, peers = {}) => versions.deviceVersionStatus(state, sheet, Object.values(peers));
const options = { confirmed: true, now: 300, byDevice: 'synthetic-new' };
const plan = state => versions.planContradictionRetirement(state, sheet, 'lost');
const save = (state, peers = {}, preview = plan(state)) => versions.applyDeviceRetirement(state, sheet, peers, preview, options);

test('minimum is v6.2.3 (batch A homework-heart rule): future app accepts minimum and versions between minimum and app, including owner recovery', async () => {
    assert.equal(versions.MIN_COMPATIBLE_VERSION, 'v6.2.3');
    const code = readFileSync(new URL('../src/core/device-versions.js', import.meta.url), 'utf8')
        .replace("from './ids.js'", `from '${new URL('../src/core/ids.js', import.meta.url).href}'`)
        .replace("TEACHER_APP_VERSION = 'v6.2.3'", "TEACHER_APP_VERSION = 'v6.9.0'");
    const future = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    assert.equal(future.TEACHER_APP_VERSION, 'v6.9.0');
    const old = future.observeDeviceVersions(null, [row()], sheet);
    assert.throws(() => future.assertDeviceVersions(old, sheet), /舊版裝置/);
    for (const version of ['v6.2.3', '6.2.4', 'v6.8.9', 'v6.10']) {
        const clean = future.observeDeviceVersions(null, [row({ appVersion: version })], sheet);
        assert.equal(future.assertDeviceVersions(clean, sheet).blocked.length, 0);
        assert.match(future.deviceVersionStatus(clean, sheet).details, /均達 v6\.2\.3/);
        const upgraded = future.observeDeviceVersions(old, [row({ appVersion: version, rev: 3 })], sheet);
        assert.equal(future.assertDeviceVersions(upgraded, sheet).blocked.length, 0);
    }
    for (const version of ['v6.2', 'v6.2.1', 'v6.2.2']) assert.equal(future.deviceVersionStatus(future.observeDeviceVersions(null, [row({ appVersion: version })], sheet), sheet).blocked.length, 1);
    for (const version of ['', 'third-party', 'v6.2.3-beta', '6.02.3']) {
        assert.equal(future.deviceVersionStatus(future.observeDeviceVersions(null, [row({ appVersion: version })], sheet), sheet).blocked.length, 0);
        assert.equal(future.deviceVersionStatus(future.observeDeviceVersions(old, [row({ appVersion: version, rev: 3 })], sheet), sheet).blocked.length, 1);
    }
});

test('batch A: a v6.2.2 teacher device (old homework-heart rule) blocks student-system publishing until it upgrades or is retired', () => {
    const state = observe([row({ appVersion: 'v6.2.2' })]);
    assert.equal(status(state).blocked.length, 1);
    assert.throws(() => versions.assertDeviceVersions(state, sheet), /舊版裝置.*已暫停學生發布/);
    assert.match(status(state).details, /v6\.2\.3/);
    const upgraded = observe([row({ appVersion: 'v6.2.3', rev: 3 })], state);
    assert.equal(versions.assertDeviceVersions(upgraded, sheet).blocked.length, 0, 'upgrading the old computer (it syncs a newer receipt itself) releases the gate');
});

test('same revision contradiction has short Chinese prompt, preserved evidence and explicit lost-device recovery without mutating originals', () => {
    const first = observe([row()]), state = observe([row({ name: '合成手改名稱' })], first), before = JSON.stringify(state);
    assert.match(status(state).message, /請檢查試算表是否被手動改過/);
    assert.equal(state.devices[0].evidence.length, 2);
    assert.throws(() => versions.planDeviceRetirement(state, sheet, 'lost'), /收據不足/);
    const preview = plan(state), peers = {};
    assert.equal(versions.applyDeviceRetirement(state, sheet, peers, preview, { confirmed: false }), peers);
    assert.equal(status(state).blocked.length, 1);
    const saved = save(state), marker = Object.values(saved)[0];
    assert.ok(versions.isDeviceRetirement(marker, sheet));
    assert.equal(status(state, saved).blocked.length, 0);
    assert.equal(JSON.stringify(state), before);
    assert.equal(save(state, saved), saved, 'idempotent retries retain original evidence/time');
    assert.equal(Object.values(saved)[0].retirement.evidence.length, 2);
    for (const variant of state.devices[0].evidence) assert.equal(status(observe([variant]), saved).blocked.length, 0, 'another device can use synchronized receipt for known evidence');
});

test('stale contradiction previews reject changed evidence/Sheet; new same-rev contradiction and higher old writes reblock', () => {
    const state = observe([row(), row({ name: '合成手改' })]), preview = plan(state), saved = save(state);
    const third = observe([row({ sourceDevice: 'synthetic-other-writer' })], state);
    assert.equal(third.devices[0].evidence.length, 3);
    assert.throws(() => save(third, saved, preview), /已變更/);
    assert.throws(() => versions.applyDeviceRetirement(state, 'other-sheet', saved, preview, options), /已變更|不足/);
    assert.equal(status(third, saved).blocked.length, 1);
    assert.equal(status(third, save(third, saved)).blocked.length, 0);
    const returned = observe([row({ rev: 3 })], state);
    assert.equal(status(returned, saved).blocked.length, 1);
    assert.equal(status(observe([row()], returned), saved).blocked.length, 1);
    assert.throws(() => save(returned, saved, preview), /已變更|不足/);
    assert.equal(Object.keys(saved).length, 1, 'old receipt is retained');
});

test('old acknowledgements, forged evidence and same-rev compatible declarations cannot silently release contradictions', () => {
    const first = observe([row()]);
    const oldAck = versions.applyDeviceRetirement(first, sheet, {}, versions.planDeviceRetirement(first, sheet, 'lost'), options);
    const state = observe([row({ appVersion: versions.MIN_COMPATIBLE_VERSION })], first);
    assert.equal(status(state, oldAck).blocked.length, 1);
    assert.equal(status(state, save(state)).blocked.length, 0);
    const compatible = observe([row({ appVersion: versions.MIN_COMPATIBLE_VERSION }), row({ appVersion: 'v6.3' })]);
    assert.equal(status(compatible).blocked.length, 1, 'contradictory compatible rows also require evidence review');
    const saved = save(state), marker = structuredClone(Object.values(saved)[0]);
    marker.retirement.evidence.pop();
    assert.equal(versions.isDeviceRetirement(marker, sheet), false);
    assert.equal(status(state, { marker }).blocked.length, 1);
    assert.equal(status(observe([row({ rev: 3, appVersion: versions.MIN_COMPATIBLE_VERSION })], state), saved).blocked.length, 0, 'newer owner upgrade still works');
    assert.equal(status(observe([row({ rev: 3, appVersion: versions.MIN_COMPATIBLE_VERSION, sourceDevice: 'peer' })], state), saved).blocked.length, 1);
});

test('fresh clients must compare current compatible receipts with synced review evidence, including higher peer rewrites', () => {
    const reviewed = observe([row(), row({ name: '合成已核對' })]), saved = save(reviewed);
    const fresh = observe([row({ name: '合成新矛盾', appVersion: versions.MIN_COMPATIBLE_VERSION })]);
    assert.equal(status(fresh, saved).blocked.length, 1, 'shared evidence prevents a fresh compatible declaration bypass');
    assert.match(status(fresh, saved).message, /請檢查試算表是否被手動改過/);
    const preview = versions.planContradictionRetirement(fresh, sheet, 'lost', Object.values(saved));
    assert.equal(preview.evidence.length, 3);
    const acknowledged = versions.applyDeviceRetirement(fresh, sheet, saved, preview, options);
    assert.equal(status(fresh, acknowledged).blocked.length, 0, 'fresh client can explicitly review and recover using shared evidence');
    assert.equal(Object.keys(acknowledged).length, 2);
    const newEvidence = observe([row({ name: '合成未核對的第四份', appVersion: versions.MIN_COMPATIBLE_VERSION })]);
    assert.equal(status(newEvidence, acknowledged).blocked.length, 1);
    const expanded = versions.applyDeviceRetirement(newEvidence, sheet, acknowledged, versions.planContradictionRetirement(newEvidence, sheet, 'lost', Object.values(acknowledged)), options);
    assert.throws(() => versions.applyDeviceRetirement(fresh, sheet, expanded, preview, options), /已變更/, 'new shared evidence also invalidates a stale preview');
    const peer = observe([row({ rev: 3, appVersion: versions.MIN_COMPATIBLE_VERSION, sourceDevice: 'peer' })]);
    assert.equal(status(peer, saved).blocked.length, 1, 'shared old-device evidence still requires owner recovery');
    const owner = observe([row({ rev: 3, appVersion: versions.MIN_COMPATIBLE_VERSION })]);
    assert.equal(status(owner, saved).blocked.length, 0, 'a genuinely newer compatible owner receipt still works');
    assert.equal(status(observe([row({ rev: 3, appVersion: 'third-party' })]), saved).blocked.length, 1);
    const pending = versions.planDeviceRetirement(peer, sheet, 'lost', Object.values(saved));
    const retiredPeer = versions.applyDeviceRetirement(peer, sheet, saved, pending, options);
    assert.equal(status(peer, retiredPeer).blocked.length, 0, 'higher peer receipt can still be explicitly retired without pretending to be an upgrade');
});
