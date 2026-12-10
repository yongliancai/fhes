// Review-derived CI contracts. All declarations are synthetic; mutants exist
// only in data: modules, so demonstrating a failure never edits shipped files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as production from '../src/core/device-versions.js';

const source = readFileSync(new URL('../src/core/device-versions.js', import.meta.url), 'utf8');
const sheet = 'synthetic-ci-version-contract';
const options = { confirmed: true, now: 300, byDevice: 'synthetic-current-device' };
const row = changes => ({ id: 'synthetic-lost-device', name: '合成遺失裝置', appVersion: 'v0.0.0', rev: 2, sourceDevice: 'synthetic-lost-device', at: 100, lastSyncAt: 90, deleted: false, ...changes });

const replaceOnce = (code, before, after) => {
    assert.equal(code.split(before).length, 2, `Mutation anchor must occur exactly once: ${before}`);
    return code.replace(before, after);
};
const withVersion = (code, name, value) => {
    const declaration = new RegExp(`export const ${name} = ['"][^'"]+['"];`, 'g');
    assert.equal([...code.matchAll(declaration)].length, 1, `Missing unique ${name} declaration`);
    return code.replace(declaration, `export const ${name} = '${value}';`);
};
const load = code => import(`data:text/javascript;base64,${Buffer.from(replaceOnce(code, "from './ids.js'", `from '${new URL('../src/core/ids.js', import.meta.url).href}'`)).toString('base64')}`);
const nextMajor = value => `v${Number(value.replace(/^v/, '').split('.')[0]) + 1}.0.0`;

// Rule 1: PR14 review 2026-12-09, suggestion 1. An impossible minimum
// strands even the app's own upgraded device, so reject it before shipping.
const checkVersionBounds = api => {
    const order = api.compareAppVersions(api.MIN_COMPATIBLE_VERSION, api.TEACHER_APP_VERSION);
    assert.ok(order === -1 || order === 0, 'VERSION_BOUNDS: minimum must be valid and <= app version');
};

test('CI rule 1: minimum compatibility never exceeds the shipped app version', () => {
    checkVersionBounds(production);
});

test('CI rule 1 counterexample: raising only the minimum is rejected', async () => {
    const broken = await load(withVersion(source, 'MIN_COMPATIBLE_VERSION', nextMajor(production.TEACHER_APP_VERSION)));
    assert.throws(() => checkVersionBounds(broken), /VERSION_BOUNDS/);
});

// Rule 2: PR13 rereview4 2026-12-09, suggestion 1; PR14 "已驗證通過".
// App-only releases must accept a minimum-compatible owner, both on first
// observation and when recovering from an already blocked older receipt.
const checkIndependentMinimum = api => {
    const minimum = row({ appVersion: api.MIN_COMPATIBLE_VERSION });
    const clean = api.observeDeviceVersions(null, [minimum], sheet);
    assert.equal(api.deviceVersionStatus(clean, sheet).blocked.length, 0, 'MINIMUM_GATE: a minimum-compatible peer must publish');
    const old = api.observeDeviceVersions(null, [row()], sheet);
    assert.equal(api.deviceVersionStatus(old, sheet).blocked.length, 1, 'MINIMUM_GATE: genuinely old receipts must still block');
    const upgraded = api.observeDeviceVersions(old, [{ ...minimum, rev: 3 }], sheet);
    assert.equal(api.deviceVersionStatus(upgraded, sheet).blocked.length, 0, 'MINIMUM_GATE: owner upgrade to minimum must recover');
    assert.doesNotThrow(() => api.assertDeviceVersions(upgraded, sheet));
};

test('CI rule 2: an app-only release preserves the independent minimum and owner recovery', async () => {
    const future = await load(withVersion(source, 'TEACHER_APP_VERSION', nextMajor(production.TEACHER_APP_VERSION)));
    checkVersionBounds(future);
    checkIndependentMinimum(future);
});

test('CI rule 2 counterexample: comparing peers against the app version is rejected', async () => {
    const future = withVersion(source, 'TEACHER_APP_VERSION', nextMajor(production.TEACHER_APP_VERSION));
    const broken = await load(replaceOnce(future, 'compareAppVersions(row.appVersion, MIN_COMPATIBLE_VERSION)', 'compareAppVersions(row.appVersion, TEACHER_APP_VERSION)'));
    assert.throws(() => checkIndependentMinimum(broken), /MINIMUM_GATE/);
});

// Rule 3: PR13 rereview3 required 1, rereview4 suggestion 2; PR14 chief
// question 1. Both ordinary and contradictory lost-device gates need a
// confirmed, synchronized escape, without accepting later unreviewed writes.
const checkRetirementRecovery = (api, contradictory) => {
    const receipts = [row(), ...(contradictory ? [row({ name: '合成矛盾收據' })] : [])];
    const state = api.observeDeviceVersions(null, receipts, sheet);
    const before = structuredClone(state), peers = {};
    assert.equal(api.deviceVersionStatus(state, sheet).blocked.length, 1, 'RETIREMENT: must start blocked');
    assert.throws(() => api.assertDeviceVersions(state, sheet));
    const plan = (contradictory ? api.planContradictionRetirement : api.planDeviceRetirement)(state, sheet, receipts[0].id);
    const canceled = api.applyDeviceRetirement(state, sheet, peers, plan, { ...options, confirmed: false });
    assert.deepEqual(canceled, {}, 'RETIREMENT: cancel must not write a marker');
    assert.equal(api.deviceVersionStatus(state, sheet, Object.values(canceled)).blocked.length, 1);
    const saved = api.applyDeviceRetirement(state, sheet, peers, plan, options);
    assert.equal(Object.keys(saved).length, 1, 'RETIREMENT: confirmation must append one marker');
    assert.equal(api.deviceVersionStatus(state, sheet, Object.values(saved)).blocked.length, 0, 'RETIREMENT: confirmation must release the gate');
    assert.doesNotThrow(() => api.assertDeviceVersions(state, sheet, Object.values(saved)));
    assert.deepEqual(state, before, 'RETIREMENT: original observations must survive');
    assert.deepEqual(peers, {}, 'RETIREMENT: input peer rows must survive');
    assert.deepEqual(api.applyDeviceRetirement(state, sheet, saved, plan, { ...options, now: 400 }), saved, 'RETIREMENT: retries retain the original marker');
    // JSON transport models another browser receiving only synchronized rows.
    const transported = JSON.parse(JSON.stringify(Object.values(saved)));
    for (const receipt of receipts) {
        const fresh = api.observeDeviceVersions(null, [receipt], sheet);
        assert.equal(api.deviceVersionStatus(fresh, sheet, transported).blocked.length, 0, 'RETIREMENT: synchronized marker must release a fresh browser');
    }
    const newEvidence = api.observeDeviceVersions(state, [row({ name: '合成尚未核對的新證據' })], sheet);
    assert.equal(api.deviceVersionStatus(newEvidence, sheet, transported).blocked.length, 1, 'RETIREMENT: new same-revision evidence must reblock');
    const returned = api.observeDeviceVersions(state, [row({ rev: 3 })], sheet);
    assert.equal(api.deviceVersionStatus(returned, sheet, transported).blocked.length, 1, 'RETIREMENT: newer old-device traffic must reblock');
    assert.throws(() => api.applyDeviceRetirement(returned, sheet, saved, plan, options), /已變更|不足/);
    const ownerUpgrade = api.observeDeviceVersions(returned, [row({ rev: 4, appVersion: api.MIN_COMPATIBLE_VERSION })], sheet);
    assert.equal(api.deviceVersionStatus(ownerUpgrade, sheet, transported).blocked.length, 0, 'RETIREMENT: a genuine owner upgrade must remain an escape');
};

for (const contradictory of [false, true]) {
    const kind = contradictory ? 'contradictory' : 'ordinary';
    test(`CI rule 3: ${kind} receipt can retire, synchronize, reblock and upgrade`, () => {
        checkRetirementRecovery(production, contradictory);
    });
    test(`CI rule 3 counterexample: removing the ${kind} retirement escape is rejected`, async () => {
        const broken = await load(replaceOnce(source, 'd.blocked && !retired.includes(d)', 'd.blocked'));
        assert.throws(() => checkRetirementRecovery(broken, contradictory), /RETIREMENT: confirmation must release the gate/);
    });
}
