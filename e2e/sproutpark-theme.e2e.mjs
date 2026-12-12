// 批次 C 第二段：芽芽園 SproutPark 全站淺綠白（合成資料）。
// - 全站沒有深色太空主題殘留（外部科技字型、星空粒子、掃描線、切角、🤖、左下角版本號、第一段的 sp-pilot 範圍）
// - 教師端每個分頁與對話框 axe 0 個 critical/serious（一般對比 ≥ 4.5:1）
// - 兩種投影（作業投影、今日總覽投影）在 1920×1080 與大字級：AAA 對比 ≥ 7:1、不溢出、座號不換行
// - 管理頁、隱私權頁同一套顏色且 axe 0 違規
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VIEWPORTS } from './viewports.mjs';
import { openApp, teardown, importFile, fixture, shot, overflow, axe, settleScreenTransitions, OUT } from './helpers.mjs';
import { localDate } from '../src/core/dates.js';

after(teardown);

// 合成作業資料：一份有人未訂正、有人未繳交（投影會列出座號）
const homeworkBackup = () => {
    const now = Date.now(); const day = 86400_000;
    const b = fixture('backup-v5.1.json');
    b.version = 6;
    const cid = b.classes[0].id;
    b.hwAssignments = [{ id: 'hw-sp', classId: cid, typeId: 'hwt-02', title: 'L9 芽芽園投影', note: '', assignedDate: localDate(now), dueDate: localDate(now + day), archived: false, createdAt: now, updatedAt: now }];
    const ev = (id, sid, field, value, prev) => ({ id, classId: cid, assignmentId: 'hw-sp', studentId: sid, field, value, prev, prevIds: [], ts: now - 1000, date: localDate(now), batchId: null, deviceId: 'dev-sp', reason: '' });
    b.hwEvents = [ev('sp1', 's1', 'submission', 'submitted', 'unchecked'), ev('sp2', 's1', 'correction', 'needs', 'ungraded'), ev('sp3', 's3', 'submission', 'missing', 'unchecked')];
    const file = join(OUT, 'sproutpark-homework-backup.json');
    writeFileSync(file, JSON.stringify(b));
    return file;
};
const openClass = async (page) => {
    await importFile(page, homeworkBackup());
    await page.click('#backup-reminder-later').catch(() => {});
    await page.click('.class-card:has(h3:text-is("測試五一班"))');
    await page.waitForSelector('#student-grid .student-card');
};
const settle = async (page) => { await page.waitForTimeout(450); await settleScreenTransitions(page); };
/** AAA（WCAG 1.4.6）：文字對比 ≥ 7:1（大字 ≥ 4.5:1）。只看指定範圍。 */
const enhancedContrast = async (page, include) => {
    await settleScreenTransitions(page);
    return page.evaluate(async (inc) => {
        const r = await window.axe.run({ include: [inc] }, { runOnly: { type: 'rule', values: ['color-contrast-enhanced'] }, resultTypes: ['violations'] });
        return r.violations.flatMap(v => v.nodes.map(n => `${n.target.join(' ')} — ${(n.any[0]?.message || '').slice(0, 140)}`));
    }, include);
};

test('SproutPark everywhere: no dark space-theme leftovers, light background, renamed, version moved into settings', async () => {
    const app = await openApp({ signIn: false });
    const { page } = app;
    try {
        assert.match(await page.title(), /芽芽園 SproutPark/);
        const leftovers = () => page.evaluate(() => ({
            externalFonts: [...document.querySelectorAll('link[href*="fonts.googleapis"], style')].filter(s => /fonts\.googleapis|Orbitron|Rajdhani|Share Tech/i.test(s.textContent || s.href || '')).length,
            spaceNodes: ['particle-canvas', 'scan-sweep', 'scanlines'].filter(id => document.getElementById(id)),
            pilotScope: document.querySelectorAll('.sp-pilot, .sp-student-pilot').length,
            robot: document.body.textContent.includes('🤖'),
            techFont: [...document.querySelectorAll('body *')].filter(el => /Orbitron|Rajdhani|Share Tech/i.test(getComputedStyle(el).fontFamily)).length,
            chamfer: [...document.querySelectorAll('.btn')].filter(el => getComputedStyle(el).clipPath !== 'none').length,
            bodyBg: getComputedStyle(document.body).backgroundColor,
            oldName: /動力站|COMMAND CENTER|太空基地/.test(document.title + document.body.innerText),
        }));
        assert.deepEqual(await leftovers(), { externalFonts: 0, spaceNodes: [], pilotScope: 0, robot: false, techFont: 0, chamfer: 0, bodyBg: 'rgb(237, 243, 237)', oldName: false }, 'login screen');
        await page.click('#fake-gsi-btn');
        await page.waitForSelector('#add-class-card');
        // 版本號：不在左下角固定，改放在「⚙️ 設定」區塊裡
        const version = await page.evaluate(() => {
            const v = document.getElementById('version-tag');
            return { inSettings: !!v.closest('#display-tools'), position: getComputedStyle(v).position, text: v.textContent, label: document.querySelector('#display-tools h2').textContent };
        });
        assert.equal(version.inSettings, true);
        assert.notEqual(version.position, 'fixed');
        assert.match(version.text, /^v\d+\.\d+\.\d+$/);
        assert.match(version.label, /設定/);
        assert.deepEqual(await axe(page, '#display-tools'), [], 'settings block with version label');
        await openClass(page);
        for (const tab of ['students', 'groups', 'leaderboard', 'homework', 'collection', 'history']) {
            await page.click(`.nav-tab[data-tab="${tab}"]`); await settle(page);
            const l = await leftovers();
            assert.deepEqual({ ...l, bodyBg: l.bodyBg }, { externalFonts: 0, spaceNodes: [], pilotScope: 0, robot: false, techFont: 0, chamfer: 0, bodyBg: 'rgb(237, 243, 237)', oldName: false }, `class tab ${tab}`);
        }
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});

test('axe: every teacher tab and dialog has no critical/serious violation on the light theme (AA ≥ 4.5:1)', async () => {
    const app = await openApp({ viewport: VIEWPORTS.laptop });
    const { page } = app;
    try {
        await openClass(page);
        const found = {};
        const check = async (name, include = null) => { await settle(page); const v = await axe(page, include); if (v.length) found[name] = v; };
        for (const tab of ['students', 'groups', 'leaderboard', 'collection', 'history']) { await page.click(`.nav-tab[data-tab="${tab}"]`); await check(`tab:${tab}`, `#${tab}-tab`); }
        await page.click('.nav-tab[data-tab="homework"]'); await page.waitForSelector('#homework-tab .hw-banner');
        await check('tab:homework-projection', '#homework-tab');
        await page.click('#hw-view-toggle'); await check('tab:homework-teacher', '#homework-tab');
        await page.click('#hw-view-toggle');
        await page.click('.nav-tab[data-tab="students"]');
        await check('class header', '#class-view .header');
        const dialog = async (name, open, sel) => { await open(); await page.waitForSelector(`${sel}.visible`); await check(`dialog:${name}`, sel); await page.keyboard.press('Escape'); await page.waitForSelector(`${sel}.visible`, { state: 'detached' }).catch(() => {}); };
        await dialog('class-settings', () => page.click('#reason-settings-btn'), '#labels-modal');
        await dialog('sync', () => page.click('#class-sync-badge'), '#sync-modal');
        await dialog('redeem', () => page.locator('#student-grid [data-act="redeem"]').first().click(), '#reason-modal');
        await dialog('record-start', () => page.click('#record-start-btn'), '#record-start-modal');
        await page.click('.nav-tab[data-tab="collection"]'); await page.waitForSelector('#collection-tab .col-grid');
        await dialog('collection-detail', () => page.click('.col-card[data-item="land-01"]'), '#col-detail-modal');
        // 秩序記錄畫面（全螢幕覆蓋層）
        await page.click('.nav-tab[data-tab="students"]');
        await page.click('#record-start-btn'); await page.waitForSelector('#record-start-modal.visible');
        await page.check('input[name="record-session"][value="早自修"]');
        await page.selectOption('#record-recorder', { index: 1 });
        await page.click('#record-start-ok');
        await page.waitForSelector('#record-overlay:not([hidden])');
        await check('record-overlay', '#record-overlay');
        await shot(page, 'sp2-record-overlay');
        assert.deepEqual(found, {}, JSON.stringify(found, null, 1));
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});

for (const fs of ['m', 'l', 'xl']) {
    test(`projection readability at 1920×1080, font size "${fs}": AAA contrast ≥ 7:1, no overflow, seat numbers stay on one line`, async () => {
        const app = await openApp({ viewport: VIEWPORTS.projector });
        const { page } = app;
        try {
            await openClass(page);
            await page.click(`.top-controls [data-fs="${fs}"]`);
            assert.equal((await page.getAttribute('html', 'data-fs')) ?? 'm', fs);
            // 作業投影
            await page.click('.nav-tab[data-tab="homework"]'); await page.waitForSelector('#homework-tab.sp-projection .hw-seat');
            await settle(page);
            assert.deepEqual(await axe(page, '#homework-tab'), [], 'AA homework projection');
            assert.deepEqual(await enhancedContrast(page, '#homework-tab'), [], 'AAA homework projection');
            assert.deepEqual(await overflow(page), []);
            const seats = await page.$$eval('#homework-tab .hw-seat', els => els.map(el => { const lh = parseFloat(getComputedStyle(el).lineHeight); const pad = parseFloat(getComputedStyle(el).paddingTop) + parseFloat(getComputedStyle(el).paddingBottom) + parseFloat(getComputedStyle(el).borderTopWidth) * 2; return Math.round(el.getBoundingClientRect().height - pad) <= Math.ceil(lh) + 1; }));
            assert.ok(seats.length >= 2 && seats.every(Boolean), `seat numbers wrapped: ${JSON.stringify(seats)}`);
            assert.equal(await page.locator('#homework-tab').evaluate(el => getComputedStyle(el).getPropertyValue('--sp-text').trim()), '#102420', 'projection ink token applies');
            await shot(page, `sp2-projection-homework-${fs}`);
            // 今日總覽投影
            await page.click('#back-to-dashboard-btn');
            await page.click('#overview-project'); await page.waitForSelector('.phase-projection');
            await settle(page);
            assert.deepEqual(await axe(page, '#teacher-overview'), [], 'AA overview projection');
            assert.deepEqual(await enhancedContrast(page, '#teacher-overview'), [], 'AAA overview projection');
            assert.deepEqual(await overflow(page), []);
            await shot(page, `sp2-projection-overview-${fs}`);
            assert.deepEqual(app.errors, []);
        } finally { await app.close(); }
    });
}

test('admin and privacy pages use the same light theme and pass axe', async () => {
    const admin = await openApp({ signIn: false, query: 'admin.html', waitFor: '#adm-title', context: { bypassCSP: true } });
    try {
        const p = admin.page;
        assert.match(await p.title(), /芽芽園 SproutPark/);
        assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(237, 243, 237)');
        assert.match(await p.textContent('#adm-title'), /芽芽園 SproutPark/);
        assert.deepEqual(await axe(p), [], 'admin sign-in gate');
        await p.emulateMedia({ colorScheme: 'dark' });
        assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(237, 243, 237)', 'no separate dark scheme any more');
    } finally { await admin.close(); }
    const priv = await openApp({ signIn: false, query: 'privacy.html', waitFor: 'main h1', context: { bypassCSP: true } });
    try {
        const p = priv.page;
        assert.match(await p.title(), /芽芽園 SproutPark/);
        assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(237, 243, 237)');
        assert.deepEqual(await axe(p), [], 'privacy');
        for (const vp of Object.values(VIEWPORTS)) { await p.setViewportSize(vp); assert.deepEqual(await overflow(p), [], `privacy ${vp.width}`); }
    } finally { await priv.close(); }
});
