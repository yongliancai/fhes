// Synthetic accounts only; helpers block all external data services and replace Google/Sheets.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, teardown, createClass, cardOf, waitVal, signIn, reloadAndSignIn, shot, overflow, axe, settleScreenTransitions, TEACHER_A } from './helpers.mjs';
import { createSheetsEmulator } from '../tests/helpers/sheets-emulator.mjs';
import { subOfAccessToken } from '../tests/helpers/fake-google.mjs';
after(teardown);
const read = (page, table) => page.evaluate(async table => {
    const name = (await indexedDB.databases()).find(d => d.name.startsWith('fhes-acct-')).name;
    const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const rows = await new Promise((ok, no) => { const r = db.transaction(table).objectStore(table).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); db.close(); return rows;
}, table);
const score = async (page, { scope = 'allStudents', direction = 1, amount = 4, reason = '合成合作', commit = true } = {}) => {
    await page.click('#open-score-btn');
    await page.selectOption('#score-scope', scope);
    await page.selectOption('#score-direction', String(direction));
    await page.fill('#score-amount', String(amount));
    await page.fill('#score-reason', reason);
    await page.click('#score-next');
    if (commit) { await page.click('#score-commit'); await page.waitForSelector('#score-operation-modal:not(.visible)', { state: 'attached' }); }
};
test('teacher batches: atomic rollback/retry, nonlatest correction/revoke, whole batch undo and later events', async () => {
    const app = await openApp(); const { page } = app;
    try {
        await createClass(page, '合成一期班', 3);
        await score(page, { commit: false });
        assert.match(await page.textContent('#score-operation-modal'), /3 人.*總影響 12/);
        // A real transaction exception on the second add must leave neither memory nor disk partially changed.
        await page.evaluate(() => {
            const original = IDBObjectStore.prototype.add; let n = 0;
            IDBObjectStore.prototype.add = function (...args) { if (this.name === 'events' && ++n === 2) { IDBObjectStore.prototype.add = original; throw new DOMException('合成交易失敗', 'AbortError'); } return original.apply(this, args); };
        });
        await page.click('#score-commit'); await page.waitForFunction(() => document.querySelector('#score-error').textContent.includes('合成交易失敗'));
        assert.equal((await read(page, 'events')).length, 0);
        assert.equal(await waitVal(page, 1, 'score', 0), 0);
        await page.click('#score-commit'); await page.waitForSelector('#score-operation-modal:not(.visible)', { state: 'attached' });
        const batch = await read(page, 'events'); assert.equal(batch.length, 3); assert.equal(new Set(batch.map(e => e.batchId)).size, 1);
        await cardOf(page, 1).locator('[data-act="score"]').click(); await waitVal(page, 1, 'score', 5);
        await page.click('.nav-tab[data-tab="history"]');
        const first = page.locator('#history-detail tr').filter({ hasText: '1號 1號' }).filter({ hasText: '合成合作' });
        await first.getByRole('button', { name: '查看／修正' }).click();
        await page.fill('#score-edit-delta', '6'); await page.fill('#score-edit-reason', '合成誤按更正'); await page.click('#score-edit-commit');
        await page.waitForSelector('#score-operation-modal:not(.visible)', { state: 'attached' });
        const second = page.locator('#history-detail tr').filter({ hasText: '2號 2號' }).filter({ hasText: '合成合作' });
        await second.getByRole('button', { name: '查看／修正' }).click();
        await page.selectOption('#score-edit-mode', 'revoke'); await page.fill('#score-edit-reason', '合成撤銷'); await page.click('#score-edit-commit');
        await page.waitForSelector('#score-operation-modal:not(.visible)', { state: 'attached' });
        await page.getByRole('button', { name: '整批復原', exact: true }).first().click();
        await page.click('.nav-tab[data-tab="students"]');
        assert.equal(await waitVal(page, 1, 'score', 1), 1);
        assert.equal(await waitVal(page, 2, 'score', 0), 0);
        assert.equal(await waitVal(page, 3, 'score', 0), 0);
        const events = await read(page, 'events');
        assert.equal(events.find(e => e.id === batch[0].id).delta, 4, 'original value retained');
        const xp = await page.evaluate(async events => { const { sumXp, xpLedger } = await import('./src/core/xp.js'); return [...sumXp(xpLedger(events)).cls.values()][0]; }, events);
        assert.equal(xp, 1);
        await score(page, { scope: 'allGroups', direction: -1, amount: 2 });
        assert.equal(await waitVal(page, 1, 'score', 1), 1, 'team ledger independent');
        await page.click('.nav-tab[data-tab="history"]');
        await page.getByRole('button', { name: '整批復原', exact: true }).first().click();
        const group = await page.evaluate(async events => { const { computeTotals } = await import('./src/core/score.js'); return [...computeTotals(events).groupTotals.values()]; }, await read(page, 'events'));
        assert.deepEqual(group, [0, 0, 0, 0]);
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});
test('overview: recent class, no class, empty class, tablet, projection privacy, real entry points and default prices', async () => {
    const app = await openApp({ viewport: { width: 1366, height: 860 } }); const { page } = app;
    try {
        assert.match(await page.textContent('#teacher-overview'), /尚未建立班級/);
        await createClass(page, '合成工作台班', 3);
        await page.click('#back-to-dashboard-btn');
        assert.match(await page.textContent('#teacher-overview'), /快速肯定/);
        await page.locator('#teacher-overview button[aria-label="1號加 1 分"]').click();
        await page.waitForFunction(() => document.querySelector('.phase-quick').textContent.includes('1 可用分數'));
        await settleScreenTransitions(page); await shot(page, 'phase1-overview-desktop');
        assert.deepEqual(await axe(page, '#teacher-overview'), []);
        assert.deepEqual(await axe(page, '#version-tag'), [], 'global version label also needs contrast against the light overview');
        await page.click('#overview-project');
        assert.equal(await page.locator('.phase-quick-grid').isVisible(), false);
        assert.equal(await page.locator('#teacher-management').isVisible(), false);
        await shot(page, 'phase1-projection');
        await page.click('#overview-project');
        await page.setViewportSize({ width: 768, height: 1024 });
        assert.deepEqual(await overflow(page), []); await shot(page, 'phase1-overview-tablet');
        await page.getByRole('button', { name: '學生與提醒 →' }).click();
        await score(page, { scope: 'student', amount: 70 });
        await cardOf(page, 1).locator('[data-act="redeem"]').click();
        assert.match(await page.textContent('#reason-grid'), /40 分.*50 分.*45 分.*40 分/s);
        await page.locator('#reason-grid .reason-btn', { hasText: '小文具' }).click();
        assert.equal(await waitVal(page, 1, 'score', 31), 31, 'new default actually redeems at 40');
        await page.click('#back-to-dashboard-btn');
        await page.click('#overview-project');
        assert.equal(await page.locator('#notice').isVisible(), false, 'a recent personal redemption toast cannot leak into projection');
        await page.click('#overview-project');
        await reloadAndSignIn(page);
        assert.equal(await page.inputValue('#overview-class'), (await read(page, 'classes'))[0].id);
        // Remove synthetic students through their normal controls to exercise the empty-class entry.
        await page.getByRole('button', { name: '學生與提醒 →' }).click();
        for (let i = 0; i < 3; i++) await page.locator('#student-grid [data-act="delete"]').first().click();
        await page.click('#back-to-dashboard-btn');
        assert.match(await page.textContent('#teacher-overview'), /尚無學生/);
        assert.equal(await page.getByRole('button', { name: '新增學生／貼上名單' }).count(), 1);
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});
test('preview rejects another tab changing the ledger; negative student batch and single team keep ledgers separate', async () => {
    const app = await openApp(); const { page, context } = app;
    try {
        await createClass(page, '合成鎖定班', 3); await score(page);
        await score(page, { direction: -1, amount: 2, reason: '合成扣分', commit: false });
        const tab = await context.newPage();
        await tab.goto(app.url); await signIn(tab); await tab.click('.class-card:has(h3:text-is("合成鎖定班"))');
        await cardOf(tab, 1).locator('[data-act="score"]').click(); await waitVal(tab, 1, 'score', 5);
        await page.click('#score-commit');
        await page.waitForFunction(() => document.querySelector('#score-error').textContent.includes('已變更'));
        assert.equal((await read(page, 'events')).length, 4, 'no part of stale preview committed');
        await page.getByRole('button', { name: '返回修改', exact: true }).click();
        assert.equal(await page.inputValue('#score-direction'), '-1', 'returning preserves deduction direction');
        // Reload the first tab to reflect the other tab's successful edit, then make a fresh preview.
        await page.keyboard.press('Escape'); await reloadAndSignIn(page); await page.click('.class-card:has(h3:text-is("合成鎖定班"))');
        await score(page, { direction: -1, amount: 2 });
        assert.equal(await waitVal(page, 1, 'score', 3), 3);
        assert.equal(await waitVal(page, 2, 'score', 2), 2);
        assert.equal(await waitVal(page, 1, 'heart', 0), 0);
        await score(page, { scope: 'group', amount: 3 });
        await score(page, { scope: 'allGroups', amount: 2 });
        const group = await page.evaluate(async events => { const { computeTotals } = await import('./src/core/score.js'); return [...computeTotals(events).groupTotals.values()]; }, await read(page, 'events'));
        assert.deepEqual(group.sort((a, b) => a - b), [2, 2, 2, 5]);
        assert.equal(await waitVal(page, 1, 'score', 3), 3);
        await tab.close(); assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});
test('scheduled Sheets sync: frozen Taipei 07/16, offline/auth recovery, restart and same-account tabs', async () => {
    const emu = createSheetsEmulator({ validTokens: [], tokenOwner: subOfAccessToken });
    const app = await openApp({ emu, signIn: false, reducedMotion: 'reduce' }); const { page, context } = app;
    const time = value => new Date(`2026-12-08T${value}:00+08:00`);
    const openSync = async () => { await page.click('#db-status-badge'); await page.waitForSelector('#sync-modal.visible'); };
    const closeSync = () => page.click('#sync-modal .modal-actions:last-child .btn');
    try {
        await page.clock.install({ time: time('06:50') });
        await signIn(page);
        await createClass(page, '合成排程班', 2); await page.click('#back-to-dashboard-btn');
        await openSync(); await page.click('#sync-connect'); await page.click('#sync-create');
        await page.waitForSelector('#sync-sheet-link'); await closeSync();
        await page.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('已同步'));
        const tab = await context.newPage(); tab.on('dialog', d => d.accept());
        await tab.goto(app.url); await signIn(tab); await tab.click('#db-status-badge'); await tab.click('#sync-connect');
        await tab.waitForFunction(() => document.querySelector('#sync-now')?.disabled === false);
        // Authorization enables the button before connect's manual sync ends.
        // Finish that setup write before counting the scheduled run's writes.
        await tab.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('已同步'));
        await tab.click('#sync-modal .modal-actions:last-child .btn');
        const before = emu.writes.length;
        await page.clock.setSystemTime(time('07:00')); await page.clock.runFor(31_000);
        await openSync(); assert.match(await page.textContent('#sync-slot-receipt'), /07:00/); assert.match(await page.textContent('#sync-next-slot'), /16:00/); await closeSync();
        await page.clock.runFor(60_000);
        assert.equal(emu.writes.slice(before).filter(w => w.sheet === 'SyncMeta' && w.kind === 'update').length, 1, 'two tabs acknowledge one scheduled run without repeating writes');
        await tab.close();
        await context.setOffline(true); await page.clock.setSystemTime(time('16:00')); await page.clock.runFor(31_000);
        await openSync(); assert.match(await page.textContent('#sync-due-slots'), /16:00/); assert.doesNotMatch(await page.textContent('#sync-slot-receipt'), /16:00/); await closeSync();
        await context.setOffline(false); await page.clock.runFor(5000);
        await page.waitForFunction(() => document.querySelector('#db-status-text').textContent.includes('需要重新連線'));
        await openSync(); await page.click('#sync-connect');
        await page.waitForFunction(() => document.querySelector('#sync-due-slots').textContent.includes('無'));
        assert.match(await page.textContent('#sync-slot-receipt'), /16:00/);
        assert.match(await page.textContent('#sync-student-channel'), /未設定學生系統|獨立管道/);
        await shot(page, 'phase1-sync-receipt'); await closeSync();
        const schedule = (await read(page, 'meta')).find(m => m.key === 'sync').value.dailySchedule;
        assert.equal(schedule.completedThrough, time('16:00').getTime());
        await reloadAndSignIn(page, TEACHER_A);
        await openSync(); assert.match(await page.textContent('#sync-due-slots'), /無/); await closeSync();
        // Sleep/reopen across a whole Taipei day, missing both next-day slots.
        await page.clock.setSystemTime(new Date('2026-12-09T17:00:00+08:00'));
        await reloadAndSignIn(page); await openSync();
        assert.match(await page.textContent('#sync-due-slots'), /2026-12-09 07:00.*2026-12-09 16:00/);
        await page.click('#sync-connect');
        await page.waitForFunction(() => document.querySelector('#sync-due-slots').textContent.includes('無'));
        const catchup = (await read(page, 'meta')).find(m => m.key === 'sync').value.dailySchedule;
        assert.equal(catchup.lastSlots.length, 2, 'one confirmed complete run covers both missed slots');
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});
