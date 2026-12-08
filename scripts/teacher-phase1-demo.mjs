// Local synthetic trial only. The E2E harness blocks external data services,
// substitutes fake Google/Sheets, and blanks the production student API setting.
import { createInterface } from 'node:readline/promises';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createSheetsEmulator } from '../tests/helpers/sheets-emulator.mjs';
import { subOfAccessToken } from '../tests/helpers/fake-google.mjs';
const smoke = process.argv.includes('--smoke');
if (!smoke) process.env.E2E_HEADED = '1';
const { openApp, signIn, createClass, teardown, settleScreenTransitions } = await import('../e2e/helpers.mjs');
const emu = createSheetsEmulator({ validTokens: [], tokenOwner: subOfAccessToken });
const app = await openApp({ emu, signIn: false, viewport: { width: 1366, height: 860 }, reducedMotion: 'reduce' });
const { page } = app;
let closed = false;
const close = async () => { if (closed) return; closed = true; await app.close().catch(() => {}); await teardown(); };
process.once('SIGINT', () => { close().finally(() => process.exit(0)); });
const clockTime = hour => new Date(`2026-12-08T${hour}:00:00+08:00`);
try {
    await page.clock.install({ time: clockTime('06') });
    await signIn(page);
    await createClass(page, '合成工作台試用班', 12);
    await page.click('.nav-tab[data-tab="groups"]'); await page.click('#random-group-btn');
    await page.click('#open-score-btn'); await page.selectOption('#score-scope', 'allStudents'); await page.fill('#score-amount', '70'); await page.fill('#score-reason', '合成期初試用分數');
    await page.click('#score-next'); await page.click('#score-commit');
    await page.waitForSelector('#score-operation-modal:not(.visible)', { state: 'attached' });
    await page.click('#back-to-dashboard-btn');
    await page.click('#db-status-badge'); await page.click('#sync-connect'); await page.click('#sync-create');
    await page.waitForSelector('#sync-sheet-link');
    await page.click('#sync-modal .modal-actions:last-child .btn');
    await page.waitForFunction(() => globalThis.document.querySelector('#db-status-text').textContent.includes('已同步'));
    await settleScreenTransitions(page);
    console.log('本機合成試用已開啟：假 Google、12 位合成學生、記憶體試算表；所有外部資料服務均阻擋。');
    console.log('首頁／加扣分與歷史／個人兌換／同步詳情皆可操作；此視窗不是正式站，也不會保存到一般瀏覽器。');
    if (smoke) {
        assert.equal(emu.rows([...emu.books.keys()][0], 'ScoreEvents').length, 12);
        assert.deepEqual(app.errors, []);
        await mkdir('qa-evidence/phase1', { recursive: true });
        await page.clock.runFor(5000);
        await page.screenshot({ path: 'qa-evidence/phase1/demo-desktop.png' });
        await page.setViewportSize({ width: 1280, height: 720 });
        const firstScreen = await page.locator('#overview-score').boundingBox();
        assert.ok(firstScreen.y + firstScreen.height <= 720, 'main score action fits the laptop first screen');
        await page.screenshot({ path: 'qa-evidence/phase1/demo-laptop.png' });
        console.log('PASS: synthetic demo started, 12 local score rows, no page errors.');
    } else {
        console.log('終端指令：07、16（跳台北時段），offline、online、expire、quit。授權過期後請在畫面按重新連線。');
        const input = createInterface({ input: process.stdin, output: process.stdout });
        page.once('close', () => input.close());
        for await (const raw of input) {
            const command = raw.trim().toLowerCase();
            if (command === 'quit') break;
            if (command === '07' || command === '16') { await page.clock.setSystemTime(clockTime(command)); await page.clock.runFor(31_000); }
            else if (command === 'offline' || command === 'online') { await app.context.setOffline(command === 'offline'); await page.clock.runFor(2000); }
            else if (command === 'expire') { const fake = await page.evaluate(() => { const t = globalThis.__fakeGoogle.lastAccessToken; globalThis.__fakeGoogle.tokenGen++; return t; }); if (fake) emu.revokeToken(fake); await page.click('#db-status-badge'); await page.click('#sync-now'); }
            else console.log('可用指令：07、16、offline、online、expire、quit');
        }
        input.close();
    }
} finally { await close(); }
