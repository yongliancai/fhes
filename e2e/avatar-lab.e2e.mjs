// 批次 E1：3D 角色測試頁（avatar-lab.html）—— 載入、掛骨不歪、換色、全班分級。只用合成資料，不碰正式頁面。
// CI 的 Firefox／WebKit 相容工作也會跑；沒有 WebGL 的環境只檢查退回 2D 的訊息。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, teardown, shot, ENGINE } from './helpers.mjs';

after(teardown);

const open = async (query, viewport = { width: 1280, height: 800 }) => {
    const { browser, url } = await setup();
    const context = await browser.newContext({ viewport });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${url}avatar-lab.html?${query}`);
    await page.waitForFunction(() => window.__AVATAR_LAB__?.ready || window.__AVATAR_LAB__?.error, null, { timeout: 240000 });
    const state = await page.evaluate(() => { const s = window.__AVATAR_LAB__; return { webgl: s.webgl, error: s.error, tier: s.tier, plan: s.plan, count: s.count, triangles: s.triangles }; });
    return { context, page, errors, state };
};

test('single preview: character, hairstyle and 5 accessories stay locked to their bones through Idle and Walk; colours change', { timeout: 300000 }, async () => {
    const { context, page, errors, state } = await open('mode=single&shot=1&top=top-sky');
    try {
        assert.equal(state.error, null);
        if (!state.webgl) { assert.match(await page.textContent('#lab-hud'), /不能顯示 3D/); return; }
        const audit = await page.evaluate(() => window.__AVATAR_LAB__.audit(12));
        assert.deepEqual(audit.mounts.sort(), ['back', 'face', 'feet', 'hair', 'hand', 'head']);
        assert.ok(audit.drift < 1e-6, `drift ${audit.drift}`);
        assert.equal((await page.evaluate(() => window.__AVATAR_LAB__.current.appearance.top)), 'top-sky');
        await page.selectOption('select[aria-label="褲子"]', 'bottom-khaki');
        assert.equal(await page.evaluate(() => window.__AVATAR_LAB__.current.appearance.bottom), 'bottom-khaki');
        await page.selectOption('select[aria-label="頭部"]', 'acc-head-04');
        await page.waitForFunction(() => window.__AVATAR_LAB__.current.equipped.head === 'acc-head-04');
        await page.selectOption('select[aria-label="髮型"]', 'hair-02');
        await page.waitForFunction(() => window.__AVATAR_LAB__.current.appearance.hair === 'hair-02');
        const again = await page.evaluate(() => window.__AVATAR_LAB__.audit(8));
        assert.ok(again.drift < 1e-6, `after changing: drift ${again.drift}`);
        await page.evaluate(() => { window.__AVATAR_LAB__.pause(); window.__AVATAR_LAB__.setTime(0.35); });
        await shot(page, `avatar-lab-single-${ENGINE}`);
        assert.deepEqual(errors, []);
    } finally { await context.close(); }
});

test('class scene tiers: standard = all LOD1 without shadows; smooth = 8 near LOD1, the rest LOD2 with head and back only', { timeout: 300000 }, async () => {
    for (const [tier, check] of [
        ['standard', (s) => { assert.deepEqual(s.plan, { lod1: 12 }); }],
        ['smooth', (s) => { assert.deepEqual(s.plan, { lod1: 8, 'lod2-head+back': 4 }); }],
    ]) {
        const { context, page, errors, state } = await open(`mode=crowd&count=12&tier=${tier}&device=ipad`, { width: 1180, height: 820 });
        try {
            assert.equal(state.error, null);
            if (!state.webgl) return;
            assert.equal(state.tier, tier); assert.equal(state.count, 12);
            check(state);
            assert.equal(await page.evaluate(() => window.__AVATAR_LAB__.dpr), 1, 'tablet tiers render at DPR 1');
            await shot(page, `avatar-lab-crowd-${tier}-${ENGINE}`);
            assert.deepEqual(errors, []);
        } finally { await context.close(); }
    }
});
