// Fake Google, isolated browser contexts, memory Sheets/API; no external data services.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, teardown, openApp, createClass, reloadAndSignIn, cardOf, waitVal, shot, testTls, ROOT, signIn, axe, overflow } from './helpers.mjs';
import { createSheetsEmulator } from '../tests/helpers/sheets-emulator.mjs';
import { subOfAccessToken } from '../tests/helpers/fake-google.mjs';
import { buildApp } from '../server/src/app.mjs';
import { openDb } from '../server/src/db.mjs';
import { GOOGLE_CLIENT_ID } from '../src/config.js';
import { TEACHER_APP_VERSION } from '../src/core/device-versions.js';
let apiServer;
after(async () => { await apiServer?.close(); await teardown(); });
const db = (page, table, puts = null) => page.evaluate(async ({ table, puts }) => {
    const name = (await indexedDB.databases()).find(d => d.name.startsWith('fhes-acct-')).name;
    const database = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    try {
        if (puts) await new Promise((ok, no) => { const tx = database.transaction(table, 'readwrite'); puts.forEach(e => tx.objectStore(table).put(e)); tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(tx.error); });
        return await new Promise((ok, no) => { const r = database.transaction(table).objectStore(table).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    } finally { database.close(); }
}, { table, puts });
const syncOpen = async page => { await page.evaluate(() => document.querySelector('#db-status-badge').click()); await page.waitForSelector('#sync-modal.visible'); };
const syncClose = page => page.click('#sync-modal .modal-actions:last-child .btn');
const synced = async page => {
    try { await page.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('已同步')); }
    catch (error) {
        console.log('synthetic sync diagnostic:', JSON.stringify({ status: await page.textContent('#db-status-text'), meta: (await db(page, 'meta')).filter(m => ['sync', 'syncConflicts'].includes(m.key)) }));
        throw error;
    }
};
const syncAttempt = async page => {
    const button = await page.$('#sync-now'); await page.click('#sync-now');
    await page.waitForFunction(el => !el.isConnected, button);
    await page.waitForFunction(() => document.querySelector('#db-status-badge').dataset.state !== 'syncing');
};
const syncNow = async page => {
    await syncOpen(page); await syncAttempt(page);
    // Existing remote-load normalization may add legacy defaults to fresh corrections.
    // Confirm those ordinary pending rows in one further real sync; final success is required.
    if (await page.getAttribute('#db-status-badge', 'data-state') === 'pending') await syncAttempt(page);
    await synced(page); await syncClose(page);
};
const joinSheet = async (page, sheet) => {
    await syncOpen(page); await page.click('#sync-connect');
    // Authorization renders the modal again. Wait for that completion before filling its input.
    await page.waitForFunction(() => !document.getElementById('sync-create')?.disabled);
    await page.fill('#sync-sheet-id', sheet); await page.click('#sync-use');
    await page.waitForSelector('#sync-sheet-link');
    await page.waitForFunction(() => [...document.querySelectorAll('.sync-status li')].some(el => el.textContent.startsWith('上次結果：')) && ['ok', 'warn', 'error'].includes(document.querySelector('#db-status-badge').dataset.state));
    const conflicts = await page.locator('.sync-conflict').evaluateAll(nodes => nodes.map(n => n.dataset.key));
    for (const key of conflicts) { assert.equal(key, 'settings|lastSettledDate', 'only the normal first-join settlement setting may need an explicit cloud choice'); await page.locator(`.sync-conflict[data-key="${key}"] [data-use="remote"]`).click(); }
    console.log('synthetic first-join status:', await page.textContent('#db-status-text'));
    await synced(page); await syncClose(page);
};
const enter = (page, name) => page.click(`.class-card:has(h3:text-is("${name}"))`);
const rowBy = (page, reason) => page.locator('#history-detail tbody tr').filter({ has: page.locator('td.left', { hasText: reason }) }).first();
const edit = async (page, reason, to, why, submit = true) => {
    await rowBy(page, reason).getByRole('button', { name: '查看／修正', exact: true }).click();
    await page.fill('#score-edit-delta', String(to)); await page.fill('#score-edit-reason', why);
    if (submit) { await page.click('#score-edit-commit'); await page.waitForSelector('#score-operation-modal:not(.visible)', { state: 'attached' }); }
};
const sorted = rows => [...rows].sort((a, b) => a.id.localeCompare(b.id));

test('two devices A4→6→5/B4→7, choose B and handle: stale 7→9 refuses, protected history and settlements stay identical', async () => {
    const emu = createSheetsEmulator({ validTokens: [], tokenOwner: subOfAccessToken });
    const a = await openApp({ emu }), b = await openApp({ emu });
    const trace = async label => {
        const meta = await db(b.page, 'meta'), sync = meta.find(m => m.key === 'sync')?.value;
        console.log('synthetic race decision:', JSON.stringify({ label, status: await b.page.textContent('#db-status-text'), stats: sync?.lastStats, decisions: sync?.decisions, conflicts: meta.find(m => m.key === 'syncConflicts')?.value, state: (await db(b.page, 'syncState')).filter(s => s.key.startsWith('events|')), rows: [...emu.books.keys()].flatMap(id => emu.rows(id, 'ScoreEvents')) }));
    };
    try {
        await createClass(a.page, '合成第三輪雙機', 1);
        const cls = (await db(a.page, 'classes'))[0], student = (await db(a.page, 'students'))[0];
        const date = new Intl.DateTimeFormat('sv', { timeZone: 'Asia/Taipei' }).format(new Date());
        await db(a.page, 'events', [{ id: 'orig', classId: cls.id, targetType: 'student', targetId: student.id, kind: 'score', delta: 4, reason: '合成原始4', ts: Date.now(), date, status: 'confirmed', xpv: 1, xpGroup: 1, batchId: 'race-batch' }]);
        await reloadAndSignIn(a.page); await syncOpen(a.page); await a.page.click('#sync-connect'); await a.page.click('#sync-create'); await synced(a.page); await syncClose(a.page);
        const sheet = [...emu.books.keys()][0];
        await joinSheet(b.page, sheet);
        await a.context.setOffline(true); await b.context.setOffline(true);
        for (const app of [a, b]) { await enter(app.page, cls.name); await app.page.click('.nav-tab[data-tab="history"]'); }
        await edit(a.page, '合成原始4', 6, '合成A改6'); await edit(a.page, '合成A改6', 5, '合成A改5');
        await edit(b.page, '合成原始4', 7, '合成B改7');
        // Keep a real edit form from before the descendant arrives: transaction re-read must still refuse.
        await edit(b.page, '合成B改7', 9, '合成不應覆寫9', false);
        await a.context.setOffline(false); await syncNow(a.page);
        await b.context.setOffline(false); await syncOpen(b.page); await b.page.waitForSelector('.sync-conflict[data-key="events|fix|orig"]');
        await b.page.waitForFunction(() => document.querySelector('#db-status-badge').dataset.state !== 'syncing');
        await trace('before choose B');
        await b.page.click('.sync-conflict[data-key="events|fix|orig"] [data-use="local"]');
        await trace('after choose B click');
        await b.page.waitForFunction(() => !document.querySelector('.sync-conflict[data-key="events|fix|orig"]') && document.querySelector('#db-status-badge').dataset.state !== 'syncing');
        await trace('before handle confirmation');
        await b.page.waitForSelector('[data-resolve-revisions]'); await b.page.click('[data-resolve-revisions]');
        await trace('after handle confirmation click');
        await b.page.waitForSelector('#sync-revision-issues', { state: 'detached' });
        await b.page.click('#sync-now'); await synced(b.page); await syncClose(b.page);
        const protectedRows = sorted(await db(b.page, 'events'));
        assert.equal(protectedRows.length, 3); assert.ok(protectedRows.find(e => e.id === 'fix|fix|orig').revisionResolution);
        await b.page.click('#score-edit-commit'); await b.page.waitForFunction(() => document.querySelector('#score-error').textContent.includes('已有後續更正'));
        assert.deepEqual(sorted(await db(b.page, 'events')), protectedRows, 'stale form cannot replace evidence');
        await b.page.keyboard.press('Escape'); await b.page.click('#settle-today-btn');
        const snapshot = (await db(b.page, 'dailySnapshots')).find(s => s.classId === cls.id && s.date === date);
        assert.equal(snapshot.students[student.id].scoreTotal, 7);
        await rowBy(b.page, '合成B改7').getByRole('button', { name: '查看軌跡', exact: true }).click();
        assert.match(await b.page.textContent('#score-edit-refusal'), /已有後續更正.*新增獨立加扣分/);
        assert.equal(await b.page.locator('#score-edit-commit').count(), 0); await b.page.keyboard.press('Escape');
        assert.deepEqual(sorted(await db(b.page, 'events')), protectedRows);
        assert.deepEqual((await db(b.page, 'dailySnapshots')).find(s => s.id === snapshot.id), snapshot);
        await syncNow(a.page); await syncNow(b.page); await syncNow(a.page);
        assert.deepEqual(sorted(await db(a.page, 'events')), sorted(await db(b.page, 'events')));
        for (const app of [a, b]) {
            const meta = (await db(app.page, 'meta')).find(m => m.key === 'sync').value;
            assert.equal(meta.lastStats.conflicts, 0); assert.equal(meta.lastStats.raced, 0);
            assert.deepEqual(sorted(await db(app.page, 'events')), protectedRows);
        }
        await shot(b.page, 'rereview3-protected-chain'); assert.deepEqual(a.errors, []); assert.deepEqual(b.errors, []);
    } catch (error) { await trace('failure'); throw error; }
    finally { await a.close(); await b.close(); }
});

test('IndexedDB add collision rolls back source update and keeps evidence, then unoccupied corrections and batches work', async () => {
    const app = await openApp(); const { page } = app;
    try {
        await createClass(page, '合成新增保護', 2); await cardOf(page, 1).locator('[data-act="score"]').click(); await waitVal(page, 1, 'score', 1);
        const original = (await db(page, 'events'))[0]; await page.click('.nav-tab[data-tab="history"]');
        await rowBy(page, original.reason).getByRole('button', { name: '查看／修正', exact: true }).click();
        await page.fill('#score-edit-delta', '2'); await page.fill('#score-edit-reason', '合成合法更正');
        await page.evaluate(id => { const add = IDBObjectStore.prototype.add; IDBObjectStore.prototype.add = function(value, ...args) { if (this.name === 'events') { IDBObjectStore.prototype.add = add; return add.call(this, { ...value, id }, ...args); } return add.call(this, value, ...args); }; }, original.id);
        await page.click('#score-edit-commit'); await page.waitForFunction(() => document.querySelector('#score-error').textContent.includes('ID 已存在'));
        assert.deepEqual(await db(page, 'events'), [original], 'original put and failed addition both roll back');
        await page.click('#score-edit-commit'); await page.waitForSelector('#score-operation-modal:not(.visible)', { state: 'attached' });
        assert.equal((await db(page, 'events')).length, 2);
        await page.click('#open-score-btn'); await page.selectOption('#score-scope', 'allStudents'); await page.fill('#score-amount', '3'); await page.click('#score-next'); await page.click('#score-commit'); await page.waitForSelector('#score-operation-modal:not(.visible)', { state: 'attached' });
        assert.equal((await db(page, 'events')).length, 4); assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});

test('per-device old-version gate blocks newer manual/auto/override publication and clears only after that device upgrades and syncs', async () => {
    const shared = await setup();
    apiServer = buildApp({ db: openDb(':memory:'), config: { clientId: GOOGLE_CLIENT_ID, teacherOrigins: [shared.url.replace(/\/$/, '')], teacherAllow: ['@example.test'], studentOrigins: [], ipSalt: 'synthetic-rereview3-salt', cookieSecure: true }, jwks: async () => shared.keys.jwks, https: testTls() });
    await apiServer.listen({ host: '127.0.0.1', port: 0 }); const apiUrl = `https://127.0.0.1:${apiServer.server.address().port}`;
    const emu = createSheetsEmulator({ validTokens: [], tokenOwner: subOfAccessToken });
    const a = await openApp({ emu, studentApi: apiUrl, signIn: false, reducedMotion: 'reduce' });
    const b = await openApp({ emu, signIn: false });
    try {
        await a.page.clock.install({ time: new Date() }); await signIn(a.page);
        const oldModule = readFileSync(join(ROOT, 'src/core/device-versions.js'), 'utf8').replace(`TEACHER_APP_VERSION = '${TEACHER_APP_VERSION}'`, "TEACHER_APP_VERSION = 'v6.2'");
        const moduleRoute = /\/src\/core\/device-versions\.js$/;
        await b.context.route(moduleRoute, route => route.fulfill({ status: 200, contentType: 'text/javascript', body: oldModule })); await reloadAndSignIn(b.page);
        await createClass(a.page, '合成版本發布班', 1);
        // Unmarked/no-Sheet data keeps the existing publication path working.
        const puts = []; let fault = false;
        await a.context.route(`${apiUrl}/api/teacher/classes/*/projection`, async route => {
            if (route.request().method() === 'PUT') { puts.push(route.request().postDataJSON()); if (fault) { fault = false; return route.fulfill({ status: 409, contentType: 'application/json', headers: { 'access-control-allow-origin': shared.url.replace(/\/$/, '') }, body: JSON.stringify({ error: 'stale_projection', message: '合成較新版本', currentVersion: Date.now() + 1000 }) }); } }
            return route.continue();
        });
        await a.page.click('#student-system-btn'); await a.page.waitForSelector('#student-status[data-status="ok"]');
        assert.match(await a.page.textContent('#student-version-gate'), /未標記資料維持既有發布/);
        await a.page.click('#stu-publish'); await a.page.waitForFunction(() => /上次發布：\d/.test(document.querySelector('#stu-published-at').textContent)); assert.equal(puts.length, 1);
        fault = true; await a.page.click('#stu-publish'); await a.page.getByRole('button', { name: '以這台的資料覆蓋', exact: true }).waitFor(); await a.page.check('#stu-auto'); await a.page.click('#student-modal .modal-actions:last-child .btn');
        await syncOpen(a.page); await a.page.click('#sync-connect'); await a.page.click('#sync-create'); await synced(a.page); await syncClose(a.page);
        const sheet = [...emu.books.keys()][0];
        await joinSheet(b.page, sheet);
        const oldId = (await db(b.page, 'meta')).find(m => m.key === 'deviceId').value;
        await syncNow(a.page);
        await syncOpen(a.page); assert.match(await a.page.textContent('#sync-version-gate'), /舊版裝置.*v6\.2/); await syncClose(a.page);
        const before = puts.length;
        await cardOf(a.page, 1).locator('[data-act="score"]').click(); await a.page.clock.runFor(31_000);
        await a.page.click('#student-system-btn'); await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent.includes('舊版裝置'));
        assert.equal(puts.length, before, 'automatic publication is blocked');
        const manualNotice = await a.page.$('#student-msg');
        await a.page.click('#stu-publish'); await a.page.waitForFunction(el => !el.isConnected, manualNotice); await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent.includes('舊版裝置'));
        const overrideNotice = await a.page.$('#student-msg');
        await a.page.getByRole('button', { name: '以這台的資料覆蓋', exact: true }).click(); await a.page.waitForFunction(el => !el.isConnected, overrideNotice);
        await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent.includes('舊版裝置'));
        assert.equal(puts.length, before, 'manual and override publication cannot bypass gate');
        const gate = (await db(a.page, 'meta')).find(m => m.key === 'sync').value.versionGate;
        assert.equal(gate.devices.find(d => d.id === oldId).blocked, true, 'own new marker did not upgrade the other ID');
        await shot(a.page, 'rereview3-version-blocked'); await a.page.click('#student-modal .modal-actions:last-child .btn');
        // Upgrade the old context itself; same ID, own writer and a newer rev supply recovery evidence.
        await b.context.unroute(moduleRoute); await reloadAndSignIn(b.page); await syncOpen(b.page); await b.page.click('#sync-connect'); await synced(b.page); await syncClose(b.page);
        assert.equal((await db(b.page, 'meta')).find(m => m.key === 'deviceId').value, oldId);
        assert.equal(emu.rows(sheet, 'SyncMeta').map(r => JSON.parse(r[6])).find(d => d.id === oldId).appVersion, TEACHER_APP_VERSION);
        await syncNow(a.page);
        assert.equal((await db(a.page, 'meta')).find(m => m.key === 'sync').value.versionGate.devices.find(d => d.id === oldId).blocked, false);
        await a.page.click('#student-system-btn'); const done = a.page.waitForResponse(r => r.url().endsWith('/projection') && r.request().method() === 'PUT'); await a.page.getByRole('button', { name: '以這台的資料覆蓋', exact: true }).click(); await done;
        await a.page.waitForFunction(() => !document.querySelector('#student-msg').textContent); assert.equal(puts.length, before + 1);
        await a.page.setViewportSize({ width: 768, height: 1024 });
        const danger = a.page.locator('#student-modal details.stu-danger');
        const tabletState = () => danger.evaluate(el => ({ open: el.open, width: innerWidth, documentWidth: document.documentElement.clientWidth, documentScrollWidth: document.documentElement.scrollWidth, paragraphWidth: el.querySelector('p').getBoundingClientRect().width, paragraphRight: el.querySelector('p').getBoundingClientRect().right }));
        const collapsed = await tabletState(); console.log('synthetic tablet collapsed:', JSON.stringify(collapsed));
        assert.equal(collapsed.width, 768); assert.equal(collapsed.open, false);
        assert.ok(collapsed.documentScrollWidth <= collapsed.documentWidth + 1, 'collapsed tablet document has no horizontal scroll');
        // Firefox may retain old boxes for hidden details descendants. Make the
        // actual content visible via its normal UI before testing its full layout.
        await danger.locator('summary').click();
        assert.equal(await danger.evaluate(el => el.open), true);
        await danger.locator('p').waitFor({ state: 'visible' });
        assert.equal(await danger.locator('p').isVisible(), true);
        console.log('synthetic tablet expanded:', JSON.stringify(await tabletState()));
        assert.deepEqual(await overflow(a.page), []); assert.deepEqual(await axe(a.page, '#student-version-gate'), []);
        await shot(a.page, 'rereview3-version-recovered'); assert.deepEqual(a.errors, []); assert.deepEqual(b.errors, []);
    } finally { await a.close(); await b.close(); }
});
