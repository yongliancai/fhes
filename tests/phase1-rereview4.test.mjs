import test from 'node:test';
import assert from 'node:assert/strict';
import { observeDeviceVersions, deviceVersionStatus, planDeviceRetirement, applyDeviceRetirement, TEACHER_APP_VERSION, isDeviceRetirement } from '../src/core/device-versions.js';
const sheet = 'synthetic-sheet';
const row = (rev = 2, changes = {}) => ({ id: 'old', name: '合成舊電腦', appVersion: 'v6.2', rev, sourceDevice: 'old', at: 100 + rev, lastSyncAt: 90 + rev, deleted: false, ...changes });
const observe = (rows, before) => observeDeviceVersions(before, rows, sheet);
const retire = (state, peers = {}, options = {}) => applyDeviceRetirement(state, sheet, peers, planDeviceRetirement(state, sheet, 'old'), { confirmed: true, now: 200, byDevice: 'newA', ...options });
const status = (state, peers) => deviceVersionStatus(state, sheet, Object.values(peers));

test('pre-retirement legacy observations missing optional sync time learn it without falsely stranding the lost device', () => {
    const legacyRow = row(); delete legacyRow.lastSyncAt;
    const legacy = observe([legacyRow]);
    const current = observe([row()], legacy);
    assert.equal(current.devices[0].ambiguous, false);
    assert.equal(planDeviceRetirement(current, sheet, 'old').receipt.lastSyncAt, 92);
    assert.equal(status(current, retire(current)).blocked.length, 0);
});

test('retirement preview/cancel are read-only; explicit confirmation appends one receipt-bound marker and retries preserve its time', () => {
    const state = observe([row()]), before = JSON.stringify(state), peers = {};
    const plan = planDeviceRetirement(state, sheet, 'old');
    assert.equal(plan.receipt.lastSyncAt, 92); assert.equal(plan.receipt.name, '合成舊電腦');
    assert.equal(applyDeviceRetirement(state, sheet, peers, plan, { confirmed: false }), peers);
    assert.equal(JSON.stringify(state), before); assert.deepEqual(peers, {});
    const saved = retire(state, peers); assert.equal(Object.keys(saved).length, 1);
    assert.ok(isDeviceRetirement(Object.values(saved)[0], sheet));
    assert.equal(status(state, saved).blocked.length, 0); assert.equal(status(state, saved).retired.length, 1);
    assert.equal(retire(state, saved, { now: 900 }), saved); assert.equal(Object.values(saved)[0].retirement.at, 200);
    assert.equal(JSON.stringify(state), before); assert.equal(state.devices[0].blocked, true, 'retirement never erases underlying evidence');
    const otherAuthor = retire(state, saved, { byDevice: 'newB', now: 201 });
    assert.equal(Object.keys(otherAuthor).length, 2); assert.equal(status(state, otherAuthor).retired.length, 1);
    const otherState = { ...state, spreadsheetId: 'other-sheet' };
    assert.equal(deviceVersionStatus(otherState, 'other-sheet', Object.values(saved)).blocked.length, 1);
    const isolated = applyDeviceRetirement(otherState, 'other-sheet', saved, planDeviceRetirement(otherState, 'other-sheet', 'old'), { confirmed: true, now: 202, byDevice: 'newA' });
    assert.equal(Object.keys(isolated).length, 2, 'same device/receipt in another Sheet gets its own marker ID');
    assert.equal(deviceVersionStatus(otherState, 'other-sheet', Object.values(isolated)).retired.length, 1);
});

test('fresh or changed receipts and another Sheet reject stale previews; missing time is explicit null', () => {
    const state = observe([row()]), plan = planDeviceRetirement(state, sheet, 'old');
    const opts = { confirmed: true, now: 300, byDevice: 'newA' };
    assert.throws(() => applyDeviceRetirement(observe([row(3)], state), sheet, {}, plan, opts), /已變更/);
    assert.throws(() => applyDeviceRetirement(state, 'other', {}, plan, opts), /收據不足|已變更/);
    const changed = observe([row(2, { name: '合成改名' })], state);
    assert.throws(() => applyDeviceRetirement(changed, sheet, {}, plan, opts), /收據不足|已變更/);
    const unknownTime = observe([row(2, { lastSyncAt: undefined })]);
    assert.equal(planDeviceRetirement(unknownTime, sheet, 'old').receipt.lastSyncAt, null);
    for (const bad of ['invalid', -1, 0, Infinity, 8640000000000001]) {
        const invalidTime = observe([row(2, { lastSyncAt: bad })]);
        assert.equal(invalidTime.devices[0].lastSyncAt, null, 'bad legacy time displays unknown safely');
        assert.equal(planDeviceRetirement(invalidTime, sheet, 'old').receipt.lastSyncAt, null);
    }
});

test('another new device receives marker independent of load order; later higher-rev old traffic reblocks and stale lower observations cannot release', () => {
    const first = observe([row()]), saved = retire(first);
    assert.equal(status(observe([row()]), saved).blocked.length, 0);
    assert.equal(status(observe([row(1)]), saved).blocked.length, 1, 'unverified future marker is insufficient');
    const returned = observe([row(3)], first);
    assert.equal(status(returned, saved).blocked.length, 1);
    assert.equal(status(observe([row(2)], returned), saved).blocked.length, 1);
    assert.equal(status(observe([row(2), row(3)]), saved).blocked.length, 1);
    assert.equal(status(observe([row(3), row(2)]), saved).blocked.length, 1);
    assert.equal(status(returned, retire(returned, saved)).blocked.length, 0, 'new explicit confirmation covers only the new receipt');
    assert.equal(Object.keys(retire(returned, saved)).length, 2, 'older acknowledgement retained');
});

test('self marker, peer rewrites, equal-rev contradictions and foreign/forged acknowledgements cannot release old devices; real owner upgrade still recovers', () => {
    const first = observe([row()]), saved = retire(first);
    for (const rows of [[row(3, { sourceDevice: 'newA', appVersion: TEACHER_APP_VERSION })], [row(3, { appVersion: '' })], [row(3, { deleted: true })]]) assert.equal(status(observe(rows, first), saved).blocked.length, 1);
    const conflict = observe([row(2, { sourceDevice: 'newA' })], first);
    assert.equal(status(observe([row()], conflict), saved).blocked.length, 1, 'same-rev ambiguity is sticky');
    const own = observe([row(3, { appVersion: TEACHER_APP_VERSION })], first);
    assert.equal(status(own, saved).blocked.length, 0); assert.equal(status(observe([row()], own), saved).blocked.length, 0);
    const marker = Object.values(saved)[0];
    for (const m of [{ ...marker, id: 'wrong' }, { ...marker, retirement: { ...marker.retirement, spreadsheetId: 'other' } }]) assert.equal(status(first, { marker: m }).blocked.length, 1);
    assert.equal(status(observe([row(2, { appVersion: 'unmarked' })]), {}).blocked.length, 0, 'unknown legacy declarations retain compatibility');
});
