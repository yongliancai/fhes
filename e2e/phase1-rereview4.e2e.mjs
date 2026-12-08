// Synthetic teachers only: fake Google, memory Sheets, loopback student API/DB.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, teardown, openApp, createClass, cardOf, waitVal, reloadAndSignIn, testTls, ROOT, shot, overflow, axe } from './helpers.mjs';
import { createSheetsEmulator } from '../tests/helpers/sheets-emulator.mjs';
import { subOfAccessToken } from '../tests/helpers/fake-google.mjs';
import { buildApp } from '../server/src/app.mjs';
import { openDb } from '../server/src/db.mjs';
import { GOOGLE_CLIENT_ID } from '../src/config.js';
import { TEACHER_APP_VERSION } from '../src/core/device-versions.js';
import { SYNC_TABLES, toRow } from '../src/sync/schema.js';
import { entityHash } from '../src/core/ids.js';
let server;
after(async () => { await server?.close(); await teardown(); });
const db = (page, table, puts = null) => page.evaluate(async ({ table, puts }) => {
    const name = (await indexedDB.databases()).find(d => d.name.startsWith('fhes-acct-')).name;
    const database = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    try {
        if (puts) await new Promise((ok, no) => { const tx = database.transaction(table, 'readwrite'); puts.forEach(e => tx.objectStore(table).put(e)); tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(tx.error); });
        return await new Promise((ok, no) => { const r = database.transaction(table).objectStore(table).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    } finally { database.close(); }
}, { table, puts });
const openSync = async page => { await page.evaluate(() => document.querySelector('#db-status-badge').click()); await page.waitForSelector('#sync-modal.visible'); };
const closeSync = page => page.click('#sync-modal .modal-actions:last-child .btn');
const synced = page => page.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('已同步'));
const attempt = async page => {
    const before = await page.$('#sync-now'); await page.click('#sync-now');
    await page.waitForFunction(el => !el.isConnected, before); await page.waitForFunction(() => document.querySelector('#db-status-badge').dataset.state !== 'syncing');
};
const sync = async page => { await openSync(page); await attempt(page); if (await page.getAttribute('#db-status-badge', 'data-state') === 'pending') await attempt(page); await synced(page); await closeSync(page); };
const joinSheet = async (page, id) => {
    await openSync(page); await page.click('#sync-connect'); await page.waitForFunction(() => !document.querySelector('#sync-create').disabled);
    await page.fill('#sync-sheet-id', id); await page.click('#sync-use'); await page.waitForSelector('#sync-sheet-link');
    await page.waitForFunction(() => [...document.querySelectorAll('.sync-status li')].some(el => el.textContent.startsWith('上次結果：')) && document.querySelector('#db-status-badge').dataset.state !== 'syncing');
    for (const key of await page.locator('.sync-conflict').evaluateAll(nodes => nodes.map(n => n.dataset.key))) { assert.equal(key, 'settings|lastSettledDate'); await page.locator(`.sync-conflict[data-key="${key}"] [data-use="remote"]`).click(); }
    await synced(page); await closeSync(page);
};
const meta = async (page, key) => (await db(page, 'meta')).find(m => m.key === key)?.value;
const markers = async page => Object.values(await meta(page, 'syncPeers') || {}).filter(e => e.retirement);
const closeStudent = page => page.click('#student-modal .modal-actions:last-child .btn');

test('teacher retires a lost device with cancel/stale-preview protection; another new device receives ack, old return blocks publication again', async () => {
    const shared = await setup();
    server = buildApp({ db: openDb(':memory:'), config: { clientId: GOOGLE_CLIENT_ID, teacherOrigins: [shared.url.replace(/\/$/, '')], teacherAllow: ['@example.test'], studentOrigins: [], ipSalt: 'synthetic-retirement-salt', cookieSecure: true }, jwks: async () => shared.keys.jwks, https: testTls() });
    await server.listen({ host: '127.0.0.1', port: 0 }); const api = `https://127.0.0.1:${server.server.address().port}`;
    const emu = createSheetsEmulator({ validTokens: [], tokenOwner: subOfAccessToken });
    const a = await openApp({ emu, studentApi: api, reducedMotion: 'reduce' }), b = await openApp({ emu }), c = await openApp({ emu });
    let probe;
    try {
        const oldModule = readFileSync(join(ROOT, 'src/core/device-versions.js'), 'utf8').replace(`TEACHER_APP_VERSION = '${TEACHER_APP_VERSION}'`, "TEACHER_APP_VERSION = 'v6.2'");
        await c.context.route(/\/src\/core\/device-versions\.js$/, route => route.fulfill({ status: 200, contentType: 'text/javascript', body: oldModule }));
        await db(c.page, 'meta', [{ key: 'deviceName', value: '合成遺失電腦' }]); await reloadAndSignIn(c.page);
        const oldId = await meta(c.page, 'deviceId'); let puts = 0;
        await a.context.route(`${api}/api/teacher/classes/*/projection`, route => { if (route.request().method() === 'PUT') puts++; return route.continue(); });
        await createClass(a.page, '合成停用班', 1); await cardOf(a.page, 1).locator('[data-act="score"]').click(); await waitVal(a.page, 1, 'score', 1);
        const history = await db(a.page, 'events');
        await a.page.click('#student-system-btn'); await a.page.waitForSelector('#student-status[data-status="ok"]');
        await a.page.click('#stu-publish'); await a.page.waitForFunction(() => /上次發布：\d/.test(document.querySelector('#stu-published-at')?.textContent || '')); assert.equal(puts, 1); await closeStudent(a.page);
        await openSync(a.page); await a.page.click('#sync-connect'); await a.page.waitForFunction(() => !document.querySelector('#sync-create').disabled); await a.page.click('#sync-create'); await synced(a.page); await closeSync(a.page);
        const sheet = [...emu.books.keys()][0]; await joinSheet(c.page, sheet); await joinSheet(b.page, sheet); await sync(a.page);
        const originalRow = structuredClone(emu.rows(sheet, 'SyncMeta').find(r => r[0] === oldId));
        await a.page.click('#student-system-btn'); await a.page.waitForSelector('#stu-publish');
        assert.match(await a.page.textContent('#student-version-gate'), /1 台.*合成遺失電腦/); assert.ok(!(await a.page.textContent('#student-version-gate')).includes(oldId));
        await a.page.click('#stu-publish'); await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent.includes('舊版裝置')); assert.equal(puts, 1);
        await a.page.click('#student-open-sync-details'); await a.page.waitForSelector('#sync-modal.visible');
        assert.equal(await a.page.locator('#sync-version-details').evaluate(el => el.open), false);
        await a.page.click('#sync-version-details > summary');
        const retire = a.page.locator(`[data-retire-device="${oldId}"]`);
        const dialogHandlers = a.page.listeners('dialog');
        a.page.removeAllListeners('dialog'); a.page.once('dialog', async d => { a.dialogs.push(d.message()); dialogHandlers.forEach(fn => a.page.on('dialog', fn)); await d.dismiss(); });
        await retire.click(); assert.equal((await markers(a.page)).length, 0, 'cancel creates no retirement');
        const preview = a.dialogs.at(-1); for (const text of ['合成遺失電腦', oldId, '最後版本：v6.2', '列版本：', '最後同步時間：']) assert.ok(preview.includes(text));
        // Another tab changes the receipt while the native preview is open: the
        // actual meta transaction must reread and reject, not trust stale S.
        probe = await a.context.newPage(); await probe.goto(shared.url);
        const oldConfig = await meta(probe, 'sync');
        a.page.removeAllListeners('dialog'); a.page.once('dialog', async d => {
            const updated = structuredClone(oldConfig), device = updated.versionGate.devices.find(d => d.id === oldId); device.rev++; device.blockedRev = device.rev;
            await db(probe, 'meta', [{ key: 'sync', value: updated }]); dialogHandlers.forEach(fn => a.page.on('dialog', fn)); await d.accept();
        });
        const staleNotice = a.page.waitForEvent('dialog', { predicate: d => d.message().includes('已變更') });
        await retire.click(); await staleNotice;
        assert.equal((await markers(probe)).length, 0); assert.match(a.dialogs.at(-1), /已變更/);
        await db(probe, 'meta', [{ key: 'sync', value: oldConfig }]);
        await retire.click(); await a.page.waitForFunction(() => !document.querySelector('[data-retire-device]'));
        const saved = await markers(a.page); assert.equal(saved.length, 1); await closeSync(a.page);
        await a.page.click('#student-system-btn'); await a.page.waitForSelector('#stu-publish');
        const published = a.page.waitForResponse(r => r.url().endsWith('/projection') && r.request().method() === 'PUT' && r.status() === 200);
        await a.page.click('#stu-publish'); await published; await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent === ''); assert.equal(puts, 2); await closeStudent(a.page);
        await sync(a.page); await sync(b.page);
        assert.deepEqual(await markers(b.page), saved); assert.deepEqual(emu.rows(sheet, 'SyncMeta').find(r => r[0] === oldId), originalRow);
        await openSync(b.page); assert.match(await b.page.textContent('#sync-version-gate > p'), /已停用 1 台/); await closeSync(b.page);
        await sync(c.page); await sync(a.page); await sync(b.page);
        assert.ok(emu.rows(sheet, 'SyncMeta').find(r => r[0] === oldId)[1] > originalRow[1]);
        for (const app of [a, b]) { await openSync(app.page); assert.match(await app.page.textContent('#sync-version-gate > p'), /1 台.*合成遺失電腦/); await closeSync(app.page); assert.deepEqual(await markers(app.page), saved); assert.deepEqual(await db(app.page, 'events'), history); }
        await a.page.click('#student-system-btn'); await a.page.waitForSelector('#stu-publish'); await a.page.click('#stu-publish'); await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent.includes('舊版裝置')); assert.equal(puts, 2);
        await shot(a.page, 'rereview4-return-blocked'); assert.deepEqual(await axe(a.page, '#student-version-gate'), []); await closeStudent(a.page);
        await a.page.setViewportSize({ width: 768, height: 1024 }); await openSync(a.page); await a.page.click('#sync-version-details > summary'); assert.deepEqual(await overflow(a.page), []); await shot(a.page, 'rereview4-retirement-details-tablet');
        for (const app of [a, b, c]) assert.deepEqual(app.errors, []);
    } finally { await probe?.close(); await a.close(); await b.close(); await c.close(); }
});

test('same-revision contradiction has an executable evidence-bound recovery; stale preview and new evidence block actual publication', async () => {
    const shared = await setup();
    const apiServer = buildApp({ db: openDb(':memory:'), config: { clientId: GOOGLE_CLIENT_ID, teacherOrigins: [shared.url.replace(/\/$/, '')], teacherAllow: ['@example.test'], studentOrigins: [], ipSalt: 'synthetic-contradiction', cookieSecure: true }, jwks: async () => shared.keys.jwks, https: testTls() });
    await apiServer.listen({ host: '127.0.0.1', port: 0 }); const api = `https://127.0.0.1:${apiServer.server.address().port}`;
    const emu = createSheetsEmulator({ validTokens: [], tokenOwner: subOfAccessToken });
    const a = await openApp({ emu, studentApi: api, reducedMotion: 'reduce' }), b = await openApp({ emu });
    let probe, fresh, puts = 0;
    try {
        await a.context.route(`${api}/api/teacher/classes/*/projection`, route => { if (route.request().method() === 'PUT') puts++; return route.continue(); });
        await createClass(a.page, '合成矛盾收據班', 1);
        await cardOf(a.page, 1).locator('[data-act="score"]').click(); await waitVal(a.page, 1, 'score', 1);
        const history = await db(a.page, 'events');
        await openSync(a.page); await a.page.click('#sync-connect'); await a.page.waitForFunction(() => !document.querySelector('#sync-create').disabled); await a.page.click('#sync-create'); await synced(a.page); await closeSync(a.page);
        const sheet = [...emu.books.keys()][0], lostId = 'synthetic-lost-device';
        const lost = { id: lostId, name: '合成遺失原名稱', appVersion: 'v6.2', lastSyncAt: 100 };
        const cloud = toRow(SYNC_TABLES.find(t => t.table === 'syncMeta'), { id: lostId, rev: 2, hash: entityHash(lost), updatedAt: 110, deleted: false, device: lostId, entity: lost });
        emu.books.get(sheet).sheets.get('SyncMeta').push(cloud);
        await sync(a.page); await joinSheet(b.page, sheet);
        const edit = (name, appVersion) => { const entity = { ...JSON.parse(cloud[6]), name, ...(appVersion ? { appVersion } : {}) }; cloud[6] = JSON.stringify(entity); cloud[2] = entityHash(entity); };
        edit('合成手改名稱'); await sync(a.page); await sync(b.page);
        await a.page.click('#student-system-btn'); await a.page.waitForSelector('#student-status[data-status="ok"]');
        assert.match(await a.page.textContent('#student-version-gate'), /請檢查試算表是否被手動改過/);
        await a.page.click('#stu-publish'); await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent.includes('請檢查試算表')); assert.equal(puts, 0);
        await a.page.click('#student-open-sync-details'); await a.page.waitForSelector('#sync-modal.visible'); await a.page.click('#sync-version-details > summary');
        const button = a.page.locator(`[data-retire-device="${lostId}"]`);
        assert.match(await button.textContent(), /已核對矛盾/);
        assert.match(await a.page.textContent('#sync-version-details'), /合成遺失原名稱/); assert.match(await a.page.textContent('#sync-version-details'), /合成手改名稱/);
        const handlers = a.page.listeners('dialog');
        a.page.removeAllListeners('dialog'); a.page.once('dialog', async dialog => { a.dialogs.push(dialog.message()); handlers.forEach(fn => a.page.on('dialog', fn)); await dialog.dismiss(); });
        await button.click(); assert.equal((await markers(a.page)).length, 0);
        for (const text of ['請檢查試算表是否被手動改過', '合成遺失原名稱', '合成手改名稱', '已遺失或停用']) assert.ok(a.dialogs.at(-1).includes(text));
        probe = await a.context.newPage(); await probe.goto(shared.url);
        const originalConfig = await meta(probe, 'sync');
        a.page.removeAllListeners('dialog'); a.page.once('dialog', async dialog => {
            const changed = structuredClone(originalConfig), d = changed.versionGate.devices.find(d => d.id === lostId);
            d.evidence.push({ ...d.evidence[0], name: '合成預覽中新增證據' });
            await db(probe, 'meta', [{ key: 'sync', value: changed }]); handlers.forEach(fn => a.page.on('dialog', fn)); await dialog.accept();
        });
        const stale = a.page.waitForEvent('dialog', { predicate: d => d.message().includes('已變更') }); await button.click(); await stale;
        assert.equal((await markers(probe)).length, 0);
        await db(probe, 'meta', [{ key: 'sync', value: originalConfig }]);
        const originalCloud = structuredClone(cloud);
        await button.click(); await a.page.waitForFunction(() => !document.querySelector('[data-retire-device]'));
        const saved = await markers(a.page); assert.equal(saved.length, 1); assert.equal(saved[0].retirement.evidence.length, 2); await closeSync(a.page);
        await a.page.click('#student-system-btn'); await a.page.waitForSelector('#stu-publish');
        const published = a.page.waitForResponse(r => r.url().endsWith('/projection') && r.request().method() === 'PUT' && r.status() === 200);
        await a.page.click('#stu-publish'); await published; await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent === ''); assert.equal(puts, 1); await closeStudent(a.page);
        await sync(a.page); await sync(b.page);
        assert.deepEqual(await markers(b.page), saved); assert.deepEqual(emu.rows(sheet, 'SyncMeta').find(r => r[0] === lostId), originalCloud);
        await openSync(b.page); assert.match(await b.page.textContent('#sync-version-gate > p'), /已停用 1 台/); await closeSync(b.page);
        edit('合成新的矛盾證據', TEACHER_APP_VERSION); await sync(a.page); await sync(b.page);
        for (const app of [a, b]) { await openSync(app.page); assert.match(await app.page.textContent('#sync-version-gate > p'), /請檢查試算表是否被手動改過/); await closeSync(app.page); assert.deepEqual(await markers(app.page), saved); assert.deepEqual(await db(app.page, 'events'), history); }
        await a.page.click('#student-system-btn'); await a.page.waitForSelector('#stu-publish'); await a.page.click('#stu-publish'); await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent.includes('請檢查試算表')); assert.equal(puts, 1); await closeStudent(a.page);
        // This browser never saw either earlier declaration: the synchronized
        // acknowledgement itself must supply the missing contradictory evidence.
        fresh = await openApp({ emu }); await joinSheet(fresh.page, sheet); await openSync(fresh.page);
        assert.match(await fresh.page.textContent('#sync-version-gate > p'), /請檢查試算表是否被手動改過/);
        await fresh.page.click('#sync-version-details > summary');
        for (const text of ['合成遺失原名稱', '合成手改名稱', '合成新的矛盾證據']) assert.ok((await fresh.page.textContent('#sync-version-details')).includes(text));
        await fresh.page.locator(`[data-retire-device="${lostId}"]`).click(); await fresh.page.waitForFunction(() => !document.querySelector('[data-retire-device]'));
        assert.equal((await markers(fresh.page)).length, 2); await closeSync(fresh.page); await sync(fresh.page); await sync(a.page);
        await a.page.click('#student-system-btn'); await a.page.waitForSelector('#stu-publish');
        const republished = a.page.waitForResponse(r => r.url().endsWith('/projection') && r.request().method() === 'PUT' && r.status() === 200);
        await a.page.click('#stu-publish'); await republished; await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent === ''); assert.equal(puts, 2); await closeStudent(a.page);
        edit('合成第四份未核對證據', 'v6.2'); await sync(a.page);
        await a.page.click('#student-system-btn'); await a.page.waitForSelector('#stu-publish'); await a.page.click('#stu-publish'); await a.page.waitForFunction(() => document.querySelector('#student-msg')?.textContent.includes('請檢查試算表')); assert.equal(puts, 2); await closeStudent(a.page);
        await a.page.setViewportSize({ width: 768, height: 1024 }); await openSync(a.page); await a.page.click('#sync-version-details > summary');
        assert.deepEqual(await overflow(a.page), []); assert.deepEqual(await axe(a.page, '#sync-version-gate'), []); await shot(a.page, 'minimum-version-contradiction-details');
        for (const app of [a, b, fresh]) assert.deepEqual(app.errors, []);
    } finally { await probe?.close(); await fresh?.close(); await a.close(); await b.close(); await apiServer.close(); }
});
