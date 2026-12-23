// 批次 D：個人收藏與兩個帳戶（教師端）。用「舊格式」的合成 v6 備份載入，證明不必轉檔。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { openApp, teardown, shot, signIn, reloadAndSignIn, importFile, overflow, axe, settleScreenTransitions, OUT } from './helpers.mjs';

after(teardown);

const NAME = '合成個人收藏班';
const backup = () => {
    const now = Date.now();
    const ev = (id, targetId, delta, i) => ({ id, classId: 'pc-1', targetType: 'student', targetId, kind: 'score', delta, reason: '合成', ts: now - 60_000 + i, date: new Intl.DateTimeFormat('sv', { timeZone: 'Asia/Taipei' }).format(now), session: '其他', status: 'confirmed', recordedBy: 'teacher', reviewNote: '', redeem: false, undone: false, undoOf: null, batchId: null, xpv: 1, xpGroup: 1 });
    return { _synthetic: true, format: 'classroom-powerhouse', version: 6, appVersion: 'v6.2.3', exportedAt: now,
        classes: [{ id: 'pc-1', name: NAME, groupCount: 2, createdAt: 1, updatedAt: 1, deleted: false, scoreReasons: [], collection: { mode: 'sequential', costs: { common: 10, rare: 20, epic: 35, legendary: 60 }, periodStart: 0 } }],
        students: [1, 2, 3].map(i => ({ id: `pc-s${i}`, classId: 'pc-1', seat: i, name: `代號${'甲乙丙'[i - 1]}`, group: 1, removed: false })),
        events: [ev('pe1', 'pc-s1', 25, 1), ev('pe2', 'pc-s2', 12, 2)], dailySnapshots: [], hwAssignments: [], hwEvents: [], xpEvents: [], specialItems: [], grants: [], meta: { lastSettledDate: {} } };
};
const openPersonal = async (page, sid) => {
    await page.click('.nav-tab[data-tab="collection"]'); await page.waitForSelector('#collection-tab .col-grid');
    await page.click('.col-owner[data-owner="student"]'); await page.selectOption('#col-student', sid);
};
const energy = async (page) => Number(await page.textContent('#col-energy'));
const confirmBuy = async (page) => { await page.click('#col-unlock'); await page.waitForSelector('#col-celebrate.visible'); await page.click('#col-celebrate .btn'); };
const buy = async (page, id) => { await page.click(`.col-card[data-item="${id}"]`); await confirmBuy(page); };
const enter = async (page) => { await page.click(`.class-card:has(h3:text-is("${NAME}"))`); };

test('personal collection: old data works, two accounts are spent separately, teacher prices, revoke, two tabs cannot spend twice', async () => {
    const app = await openApp(); const { page } = app;
    const file = join(OUT, 'batchD-backup.json'); writeFileSync(file, JSON.stringify(backup()));
    try {
        await importFile(page, file); await enter(page);
        await openPersonal(page, 'pc-s1');
        assert.equal(await energy(page), 25, 'points earned before the upgrade count (default start date)');
        assert.match(await page.textContent('#col-gift'), /禮物帳戶 25 分/);
        await buy(page, 'land-01');
        assert.equal(await energy(page), 15); assert.match(await page.textContent('#col-gift'), /禮物帳戶 25 分/);
        assert.equal(await page.locator('.zoo .zoo-actor').count(), 1);
        await settleScreenTransitions(page); await page.evaluate(() => scrollTo(0, 0)); await page.waitForFunction(() => !document.querySelector('#confetti-container')?.childElementCount);
        await shot(page, 'batchD-teacher-personal');
        const a11y = await axe(page, '#collection-tab'); assert.deepEqual(a11y, []);
        // 小隊能量不受影響；別的學生沒有這件收藏
        await page.click('.col-owner[data-owner="1"]'); assert.equal(await energy(page), 37);
        await page.click('.col-owner[data-owner="student"]'); await page.selectOption('#col-student', 'pc-s2');
        assert.equal(await energy(page), 12); assert.equal(await page.locator('.col-card.owned').count(), 0);
        // 換禮物只扣禮物帳戶
        await page.click('.nav-tab[data-tab="students"]');
        const card = page.locator('.student-card[data-id="pc-s1"]');
        await card.locator('[data-act="redeem"]').click();
        assert.match(await page.textContent('#reason-sub'), /禮物帳戶可用 ⭐ 25 分/);
        await page.click('#reason-grid button.wide'); await page.fill('#reason-other-name', '合成貼紙'); await page.fill('#reason-other-cost', '5'); await page.click('#reason-other-ok');
        await page.waitForFunction(() => document.querySelector('.student-card[data-id="pc-s1"] .score-num .val').textContent === '20');
        await openPersonal(page, 'pc-s1');
        assert.equal(await energy(page), 15); assert.match(await page.textContent('#col-gift'), /禮物帳戶 20 分/);
        // 老師改個人價格；小隊價格不變；已換到的不受影響
        await page.click('#col-settings');
        await page.fill('.col-pcost-in[data-r="common"]', '1.5');
        await page.click('#col-settings-ok');
        assert.match(app.dialogs.at(-1), /1–500 的整數/);
        await page.fill('.col-pcost-in[data-r="common"]', '15');
        await page.locator('.col-pcost-in[data-r="common"]').scrollIntoViewIfNeeded(); await shot(page, 'batchD-teacher-settings');
        await page.click('#col-settings-ok');
        await page.waitForFunction(() => document.querySelector('.col-card[data-item="land-02"] .col-cost')?.textContent.includes('15'));
        assert.equal(await energy(page), 15);
        await page.click('.col-owner[data-owner="1"]'); assert.match(await page.textContent('.col-card[data-item="land-02"] .col-cost'), /10/);

        // 兩個分頁都看到 15 分，各換一隻：只有一個成功
        const tab = await app.context.newPage(); const said = []; tab.on('dialog', d => { said.push(d.message()); d.accept().catch(() => {}); });
        await tab.goto(app.url); await signIn(tab); await enter(tab); await openPersonal(tab, 'pc-s1');
        await openPersonal(page, 'pc-s1');
        assert.deepEqual([await energy(page), await energy(tab)], [15, 15]);
        await page.click('.col-card[data-item="land-02"]'); await tab.click('.col-card[data-item="land-03"]');
        await confirmBuy(page);
        await tab.click('#col-unlock');
        await tab.waitForFunction(() => !document.querySelector('#col-celebrate.visible'));
        for (let i = 0; i < 50 && !said.length; i++) await tab.waitForTimeout(50);
        assert.match(said.join(), /收藏帳戶分數不足（還差 15 分）/);
        await tab.close();

        await reloadAndSignIn(page); await enter(page); await openPersonal(page, 'pc-s1');
        assert.equal(await energy(page), 0); assert.equal(await page.locator('.col-card.owned').count(), 2, 'saved, and only one of the two tabs bought');
        // 撤銷誤發：紀錄保留，退回當時的 10 分（不是現在的價格 15）
        app.prompts.push('合成誤發'); await page.click('.col-card[data-item="land-01"]'); await page.click('#col-revoke');
        await page.waitForFunction(() => document.getElementById('col-energy').textContent === '10');
        assert.equal(await page.locator('.col-card.owned').count(), 1);
        app.prompts.push('合成頒發'); await page.click('.col-card[data-item="land-04"]'); await page.click('#col-teacher-grant'); await page.waitForSelector('#col-celebrate.visible'); await page.click('#col-celebrate .btn');
        assert.equal(await energy(page), 10, 'a teacher gift is free'); assert.equal(await page.locator('.col-card.owned').count(), 2);
        for (const width of [390, 768]) { await page.setViewportSize({ width, height: 844 }); assert.deepEqual(await overflow(page), [], `fits at ${width}`); }
        await shot(page, 'batchD-teacher-personal-tablet');
        assert.deepEqual(app.errors, []);
    } finally { rmSync(file, { force: true }); await app.close(); }
});
