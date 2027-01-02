/* global window */
// 批次 E1：3D 全班場景本機測速（模擬平板，不是真機）。
// 用法：node scripts/avatar-bench.mjs [profile...]   profile：desktop、chromebook-sim、ipad-sim（預設全部）
//   chromebook-sim：Edge（Chromium）、1366×768、DPR 1、CPU 降速 4 倍（CDP），device=chromebook
//   ipad-sim：Playwright WebKit、1180×820、DPR 2、device=ipad
// 注意：GPU 沒辦法降速，兩種模擬都還是用這台電腦的顯示卡；真機數字一律記「未驗證」。
// 結果：test-results/avatar-bench.json
import { chromium, webkit } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'test-results'); mkdirSync(OUT, { recursive: true });
const PROFILES = {
    desktop: { engine: 'chromium', viewport: { width: 1280, height: 800 }, dpr: 1, device: 'desktop', cpu: 1, tiers: ['high', 'standard'] },
    'chromebook-sim': { engine: 'chromium', viewport: { width: 1366, height: 768 }, dpr: 1, device: 'chromebook', cpu: 4, tiers: ['standard', 'smooth', 'lite', 'auto'] },
    'ipad-sim': { engine: 'webkit', viewport: { width: 1180, height: 820 }, dpr: 2, device: 'ipad', cpu: 1, tiers: ['standard', 'smooth', 'lite', 'auto'] },
};
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PROFILES);
const SETTLE_MS = Number(process.env.BENCH_SETTLE_MS || 5000);

const { server, url } = await startServer(0);
const results = {};
try {
    for (const name of wanted) {
        const pr = PROFILES[name];
        if (!pr) throw new Error(`unknown profile ${name}`);
        const browser = pr.engine === 'webkit' ? await webkit.launch({ headless: process.env.BENCH_HEADED !== '1' })
            : await chromium.launch({ channel: process.env.E2E_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome'), headless: process.env.BENCH_HEADED !== '1' });
        results[name] = {};
        for (const tier of pr.tiers) {
            const ctx = await browser.newContext({ viewport: pr.viewport, deviceScaleFactor: pr.dpr });
            const page = await ctx.newPage();
            if (pr.cpu > 1) { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: pr.cpu }); }
            const t0 = Date.now();
            await page.goto(`${url}avatar-lab.html?mode=crowd&count=30&tier=${tier}&device=${pr.device}`);
            await page.waitForFunction(() => window.__AVATAR_LAB__?.ready || window.__AVATAR_LAB__?.error, null, { timeout: 180000 });
            const firstMs = Date.now() - t0;
            await page.waitForTimeout(tier === 'auto' ? Math.max(SETTLE_MS, 16000) : SETTLE_MS);
            const s = await page.evaluate(() => { const x = window.__AVATAR_LAB__; return { tier: x.tier, avgFps: x.avgFps, low1Fps: x.low1Fps, triangles: x.triangles, drawCalls: x.drawCalls, loadMs: x.loadMs, heapMB: x.heapMB, gpu: x.gpu, plan: x.plan, tierChanges: x.tierChanges, dpr: x.dpr, error: x.error }; });
            results[name][tier] = { ...s, firstReadyMs: firstMs };
            await page.screenshot({ path: join(OUT, `avatar-bench-${name}-${tier}.png`) });
            console.log(name.padEnd(15), tier.padEnd(9), `→ ${s.tier}`.padEnd(12), `${s.avgFps} / ${s.low1Fps} FPS`.padEnd(18), `${s.triangles} tris`, `${s.drawCalls} calls`, `ready ${firstMs} ms`, s.tierChanges?.length ? JSON.stringify(s.tierChanges) : '');
            await ctx.close();
        }
        await browser.close();
    }
} finally { server.close(); }
writeFileSync(join(OUT, 'avatar-bench.json'), JSON.stringify({ date: new Date().toISOString(), note: 'simulation on this computer, not real tablets', results }, null, 1));
