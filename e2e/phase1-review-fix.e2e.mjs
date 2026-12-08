// Fake authorization and memory Sheets only; the shared harness blocks external data services.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, teardown, createClass, signIn, reloadAndSignIn, shot, cardOf, settleScreenTransitions, axe, overflow } from './helpers.mjs';
import { createSheetsEmulator } from '../tests/helpers/sheets-emulator.mjs';
import { subOfAccessToken } from '../tests/helpers/fake-google.mjs';
import { LEGACY_REDEEM_ITEMS } from '../src/core/classes.js';
import { entityHash } from '../src/core/ids.js';
import { reviseScoreEvent } from '../src/core/score-operations.js';
after(teardown);
const db = (page, table, puts = null) => page.evaluate(async ({ table, puts }) => {
    const name = (await indexedDB.databases()).find(d => d.name.startsWith('fhes-acct-')).name;
    const database = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    try {
        if (puts) await new Promise((ok, no) => { const tx = database.transaction(table, 'readwrite'); puts.forEach(e => tx.objectStore(table).put(e)); tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(tx.error); });
        return await new Promise((ok, no) => { const r = database.transaction(table).objectStore(table).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    } finally { database.close(); }
}, { table, puts });
const openSync = async page => { await page.click('#db-status-badge'); await page.waitForSelector('#sync-modal.visible'); };
const closeSync = page => page.click('#sync-modal .modal-actions:last-child .btn');
const enter = (page, name) => page.click(`.class-card:has(h3:text-is("${name}"))`);

test('old custom/default classes: preview/cancel/stale rejection/confirm once, class isolation and reload/Sheets retain marker and history', async () => {
    const emu = createSheetsEmulator({ validTokens: [], tokenOwner: subOfAccessToken });
    const app = await openApp({ emu }); const { page, context } = app;
    try {
        for (const name of ['舊自訂A', '舊預設B', '新班C']) { await createClass(page, name, 1); await page.click('#back-to-dashboard-btn'); }
        const classes = await db(page, 'classes'); const a = classes.find(c => c.name === '舊自訂A'), b = classes.find(c => c.name === '舊預設B');
        delete a.redeemPriceUpgrade; a.redeemItems = [{ name: '自訂固定', cost: 17 }, { name: '小文具', cost: 10 }];
        delete b.redeemPriceUpgrade; b.redeemItems = structuredClone(LEGACY_REDEEM_ITEMS);
        await db(page, 'classes', [a, b]);
        const student = (await db(page, 'students')).find(s => s.classId === a.id);
        await db(page, 'events', [{ id: 'old-redeem', classId: a.id, targetType: 'student', targetId: student.id, kind: 'score', delta: -17, redeem: true, reason: '兌換：舊自訂固定', ts: 1, date: '2026-12-01' }]);
        await reloadAndSignIn(page);
        const historical = JSON.stringify((await db(page, 'events')).find(e => e.id === 'old-redeem'));
        const tab = await context.newPage(); await tab.goto(app.url); await signIn(tab);
        let cancel = true, stale = false; const messages = [];
        page.removeAllListeners('dialog'); page.on('dialog', async dialog => {
            messages.push(dialog.message());
            if (dialog.type() === 'confirm' && cancel) { cancel = false; await dialog.dismiss(); return; }
            if (dialog.type() === 'confirm' && stale) { stale = false; const fresh = (await db(tab, 'classes')).find(c => c.id === a.id); fresh.redeemItems[0].cost = 18; await db(tab, 'classes', [fresh]); }
            await dialog.accept();
        });
        await enter(page, a.name); await page.click('#reason-settings-btn'); await page.click('#upgrade-redeem-defaults');
        assert.match(messages.at(-1), /自訂固定：17 → 47/);
        assert.equal((await db(page, 'classes')).find(c => c.id === a.id).redeemPriceUpgrade, undefined, 'cancel does not mark or write');
        stale = true; await page.click('#upgrade-redeem-defaults');
        await page.waitForFunction(() => !document.querySelector('#upgrade-redeem-defaults').disabled);
        assert.ok(messages.some(t => /已變更/.test(t)), 'a different tab invalidates the preview');
        await reloadAndSignIn(page); await enter(page, a.name); await page.click('#reason-settings-btn');
        // Keep an old settings form open on another tab; it cannot erase the completed marker/prices later.
        await enter(tab, a.name); await tab.click('#reason-settings-btn');
        await page.click('#upgrade-redeem-defaults'); await page.waitForSelector('#labels-modal:not(.visible)', { state: 'attached' });
        assert.equal((await db(page, 'classes')).find(c => c.id === a.id).redeemItems[0].cost, 48);
        await tab.click('#labels-ok');
        const saved = (await db(page, 'classes')).find(c => c.id === a.id);
        assert.equal(saved.redeemItems[0].cost, 48); assert.equal(saved.redeemPriceUpgrade.version, 1);
        assert.equal((await db(page, 'classes')).find(c => c.id === b.id).redeemItems[0].cost, 10);
        assert.equal(JSON.stringify((await db(page, 'events')).find(e => e.id === 'old-redeem')), historical);
        await tab.close(); await page.click('#reason-settings-btn'); assert.equal(await page.locator('#upgrade-redeem-defaults').count(), 0); await page.click('#labels-cancel');
        await page.click('#back-to-dashboard-btn'); await enter(page, b.name); await page.click('#reason-settings-btn');
        await page.click('#upgrade-redeem-defaults'); await page.waitForSelector('#labels-modal:not(.visible)', { state: 'attached' });
        assert.deepEqual((await db(page, 'classes')).find(c => c.id === b.id).redeemItems.map(i => i.cost), [40, 50, 45, 40]);
        await page.click('#back-to-dashboard-btn'); await enter(page, '新班C'); await page.click('#reason-settings-btn');
        assert.equal(await page.locator('#upgrade-redeem-defaults').count(), 0); await page.click('#labels-cancel'); await page.click('#back-to-dashboard-btn');
        await openSync(page); await page.click('#sync-connect'); await page.click('#sync-create'); await page.waitForSelector('#sync-sheet-link'); await closeSync(page);
        await page.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('已同步'));
        const book = [...emu.books.keys()][0];
        assert.equal(emu.rows(book, 'Classes').map(r => JSON.parse(r[6])).find(c => c.id === a.id).redeemPriceUpgrade.version, 1);
        await reloadAndSignIn(page); await enter(page, a.name); await page.click('#reason-settings-btn');
        assert.equal(await page.locator('#upgrade-redeem-defaults').count(), 0);
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});

test('due auth/offline text and bounded conflict/bad-row retry windows preserve successful receipts and manual recovery', async () => {
    const emu = createSheetsEmulator({ validTokens: [], tokenOwner: subOfAccessToken });
    const app = await openApp({ emu, signIn: false, reducedMotion: 'reduce' }); const { page, context } = app;
    const at = hm => new Date(`2026-12-08T${hm}:00+08:00`);
    try {
        await page.clock.install({ time: at('06:50') }); await signIn(page);
        await createClass(page, '合成退避班', 1); await page.click('#back-to-dashboard-btn');
        await openSync(page); await page.click('#sync-connect'); await page.click('#sync-create'); await page.waitForSelector('#sync-sheet-link'); await closeSync(page);
        await page.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('已同步'));
        const book = [...emu.books.keys()][0], row = emu.rows(book, 'Classes')[0];
        const remote = { ...JSON.parse(row[6]), name: '雲端合成版本' };
        emu.setCell(book, 'Classes', 2, 1, Number(row[1]) + 1); emu.setCell(book, 'Classes', 2, 2, entityHash(remote)); emu.setCell(book, 'Classes', 2, 6, JSON.stringify(remote));
        await page.clock.setSystemTime(at('07:00'));
        await page.click('.edit-class-btn'); await page.fill('#edit-class-name', '本機合成版本'); await page.click('#confirm-edit-class'); await page.clock.runFor(31_000);
        await page.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('衝突'));
        const count = emu.requests.length;
        await page.clock.runFor(60_000); await page.clock.fastForward(7 * 60_000);
        assert.equal(emu.requests.length, count, '30-second checks must not run full sync during the 10-minute window');
        await page.clock.fastForward(3 * 60_000); await page.waitForFunction(() => document.querySelector('#overview-next-sync').textContent.includes('後再試'));
        assert.ok(emu.requests.length > count, 'retry resumes after the window');
        const schedule = (await db(page, 'meta')).find(m => m.key === 'sync').value.dailySchedule;
        assert.equal(schedule.retryAt - schedule.lastAttemptAt, 15 * 60_000); assert.equal(schedule.completedThrough, 0);
        // Daily retry backoff must not suppress normal dirty-data synchronization.
        const beforeDirty = emu.requests.length;
        const uploaded = page.waitForResponse(r => r.url().includes('ScoreEvents') && r.request().method() === 'POST');
        await page.getByRole('button', { name: '1號加 1 分', exact: true }).click();
        await page.waitForFunction(() => [...document.querySelectorAll('.phase-quick small')].some(el => el.textContent.includes('1 可用分數')));
        await page.clock.runFor(5_000);
        await uploaded;
        await page.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('衝突'));
        assert.ok(emu.requests.length > beforeDirty, 'ordinary automatic sync runs inside daily backoff');
        assert.equal(emu.rows(book, 'ScoreEvents').length, 1, 'new score uploads despite unrelated class conflict');
        assert.equal((await db(page, 'meta')).find(m => m.key === 'sync').value.dailySchedule.completedThrough, 0);
        const beforeOnline = emu.requests.length;
        await page.evaluate(() => { window.__rereviewOnline = new Promise(ok => window.addEventListener('online', () => ok(true), { once: true })); });
        const recovered = page.waitForResponse(r => r.url().includes('/values:batchGet'));
        await context.setOffline(true); await context.setOffline(false);
        await page.evaluate(() => window.__rereviewOnline); await page.clock.runFor(1_000); await recovered;
        await page.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('衝突'));
        assert.ok(emu.requests.length > beforeOnline, 'network recovery is not suppressed by daily backoff');
        await openSync(page); await page.click('.sync-conflict [data-use="remote"]');
        await page.waitForFunction(() => document.querySelector('#sync-due-slots').textContent.includes('無')); await closeSync(page);
        await page.clock.setSystemTime(at('16:00')); await page.clock.runFor(31_000);
        assert.match(await page.textContent('#overview-next-sync'), /16:00 待補：需重新連線/);
        assert.doesNotMatch(await page.textContent('#overview-next-sync'), /下次/);
        await context.setOffline(true); assert.match(await page.textContent('#overview-next-sync'), /等待網路/); await context.setOffline(false);
        emu.books.get(book).sheets.get('ScoreEvents').push(['bad-row', 1, '', Date.now(), 0, 'synthetic', '{bad-json']);
        await openSync(page); await page.click('#sync-connect');
        await page.waitForFunction(() => document.querySelector('#overview-next-sync').textContent.includes('無法讀取'));
        const badCount = emu.requests.length; await closeSync(page);
        await page.clock.runFor(60_000); await page.clock.fastForward(7 * 60_000);
        assert.equal(emu.requests.length, badCount, 'bad-row backoff also prevents repeated Sheets reads');
        await page.clock.fastForward(3 * 60_000); await page.waitForFunction(() => document.querySelector('#overview-next-sync').textContent.includes('後再試'));
        assert.ok(emu.requests.length > badCount);
        assert.equal((await db(page, 'meta')).find(m => m.key === 'sync').value.dailySchedule.completedThrough, at('07:00').getTime());
        emu.deleteRow(book, 'ScoreEvents', 3);
        await openSync(page); await page.click('#sync-now'); await page.waitForFunction(() => document.querySelector('#sync-due-slots').textContent.includes('無'));
        assert.match(await page.textContent('#sync-slot-receipt'), /16:00/);
        await shot(page, 'review-fix-schedule-recovery');
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});

test('Reviewer chain can be resolved in App and synced; raw history stays, unrelated targets score and settle while affected target is held', async () => {
    const emu = createSheetsEmulator({ validTokens: [], tokenOwner: subOfAccessToken });
    const app = await openApp({ emu }); const { page } = app;
    try {
        await createClass(page, '合成來源鏈班', 2);
        const cls = (await db(page, 'classes'))[0], students = (await db(page, 'students')).sort((a, b) => a.seat - b.seat), student = students[0], other = students[1];
        const original = { id: 'orig', classId: cls.id, targetType: 'student', targetId: student.id, kind: 'score', delta: 4, ts: 1, date: '2026-12-01', status: 'confirmed', redeem: false, xpv: 1, xpGroup: 1 };
        const first = reviseScoreEvent(original, { delta: 6, reason: 'A第一次', now: 2, date: original.date });
        const later = reviseScoreEvent(first.added[0], { delta: 5, reason: 'A晚一步修正', now: 3, date: original.date });
        const revoke = reviseScoreEvent(original, { reason: 'B撤銷', now: 4, date: original.date });
        await db(page, 'events', [revoke.originals[0], { ...revoke.added[0], undone: true }, later.added[0]]);
        await reloadAndSignIn(page);
        const beforeRaw = await db(page, 'events');
        assert.match(await page.textContent('#overview-revision-warning'), /fix\|fix\|orig.*fix\|orig/);
        assert.equal(await page.locator('#overview-project').isDisabled(), true);
        await openSync(page); assert.match(await page.textContent('#sync-revision-issues'), /改前 6，來源現值 0/); await closeSync(page);
        await enter(page, cls.name); assert.match(await page.textContent('#score-revision-warning'), /更正鏈需處理/);
        await cardOf(page, 1).locator('[data-act="score"]').click();
        assert.equal((await db(page, 'events')).length, 3, 'no new scoring entry can build on an unresolved chain');
        assert.equal((await db(page, 'events')).find(e => e.id === 'fix|fix|orig').correction.to, 5);
        await cardOf(page, 2).locator('[data-act="score"]').click();
        assert.equal((await db(page, 'events')).filter(e => e.targetId === other.id).length, 1, 'other student can continue scoring');
        const past = (await db(page, 'dailySnapshots')).find(s => s.classId === cls.id);
        assert.ok(past.students[other.id], 'other student auto-settles');
        assert.equal(past.students[student.id], undefined, 'only affected student is withheld');
        assert.equal(past.revisionPending.length, 1);
        // A backdated later heart must not rewrite the other student's settled row or session subtotal.
        await db(page, 'events', [{ id: 'late-other-heart', classId: cls.id, targetType: 'student', targetId: other.id, kind: 'heart', delta: 1, ts: 5, date: past.date, session: '其他', reason: '合成晚到事件' }]);
        await page.click('.nav-tab[data-tab="history"]'); await page.click('#settle-today-btn');
        const partial = (await db(page, 'dailySnapshots')).find(s => s.classId === cls.id && s.date !== '2026-12-01');
        assert.equal(partial.students[other.id].scoreTotal, 1); assert.equal(partial.students[student.id], undefined);
        assert.match(await page.textContent('#history-status'), /部分結算/);
        await page.evaluate(() => window.scrollTo(0, 0)); await settleScreenTransitions(page);
        assert.deepEqual(await axe(page, '#score-revision-warning'), []);
        await page.setViewportSize({ width: 768, height: 1024 }); assert.deepEqual(await overflow(page), []);
        await shot(page, 'rereview-chain-before-resolution');
        await page.click('#back-to-dashboard-btn'); await openSync(page);
        let cancel = true; const confirms = [];
        page.removeAllListeners('dialog'); page.on('dialog', async dialog => {
            confirms.push(dialog.message());
            if (dialog.type() === 'confirm' && cancel) { cancel = false; await dialog.dismiss(); } else await dialog.accept();
        });
        await page.click('[data-resolve-revisions]');
        assert.equal((await db(page, 'events')).find(e => e.id === later.added[0].id).revisionResolution, undefined, 'cancel has no effect');
        assert.match(confirms[0], /目前可驗證來源 0.*失配更正主張 6 → 5/);
        await shot(page, 'rereview-resolution-preview');
        await page.click('[data-resolve-revisions]');
        await page.waitForSelector('#sync-revision-issues', { state: 'detached' });
        const marked = await db(page, 'events');
        for (const before of beforeRaw) { const { revisionResolution: _marker, ...raw } = marked.find(e => e.id === before.id); assert.deepEqual(raw, before); }
        assert.ok(marked.find(e => e.id === later.added[0].id).revisionResolution);
        await page.click('#sync-connect'); await page.click('#sync-create'); await page.waitForSelector('#sync-sheet-link');
        await page.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('已同步'));
        const book = [...emu.books.keys()][0];
        const remoteRows = emu.rows(book, 'ScoreEvents').map(r => JSON.parse(r[6]));
        assert.ok(remoteRows.find(e => e.id === later.added[0].id).revisionResolution, 'acknowledgement persists in existing Sheets JSON');
        assert.equal(remoteRows.find(e => e.id === later.added[0].id).correction.to, 5);
        await closeSync(page); await reloadAndSignIn(page);
        assert.equal(await page.locator('#overview-revision-warning').count(), 0); assert.equal(await page.locator('#overview-project').isDisabled(), false);
        await enter(page, cls.name); await cardOf(page, 1).locator('[data-act="score"]').click();
        assert.equal((await db(page, 'events')).filter(e => e.targetId === student.id && !beforeRaw.some(b => b.id === e.id)).length, 1, 'affected student is unlocked after reload');
        await page.click('.nav-tab[data-tab="history"]'); await page.click('#settle-today-btn');
        const final = (await db(page, 'dailySnapshots')).find(s => s.classId === cls.id && s.date === partial.date);
        assert.equal(final.students[student.id].scoreTotal, 1, 'quarantined -1 never contributes');
        assert.equal(final.students[other.id].scoreTotal, 1); assert.equal(final.revisionPending, undefined);
        const completedPast = (await db(page, 'dailySnapshots')).find(s => s.date === past.date);
        assert.equal(completedPast.revisionPending, undefined); assert.ok(completedPast.students[student.id]);
        assert.deepEqual(completedPast.students[other.id], past.students[other.id], 'already settled other student is unchanged');
        assert.deepEqual(completedPast.sessionTotals, past.sessionTotals, 'completion does not backdate session totals for already settled people');
        await settleScreenTransitions(page); assert.deepEqual(await axe(page, '#history-tab'), []);
        assert.deepEqual(await overflow(page), []); await shot(page, 'rereview-chain-resolved');
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});
