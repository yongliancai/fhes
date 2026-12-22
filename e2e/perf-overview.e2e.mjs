// 效能優化不變量：總覽沒有顯示時不重畫，但切回來時必須是最新內容；作業中的加分、待同步數不受影響（合成資料）
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, teardown, createClass, cardOf, waitVal } from './helpers.mjs';
after(teardown);

test('hidden overview defers repaint, and shows current scores as soon as it is visible again', async () => {
    const app = await openApp(); const { page } = app;
    try {
        await createClass(page, '合成效能班', 3);
        await page.click('#back-to-dashboard-btn');
        const quick = () => page.textContent('.phase-quick');
        const todayOps = () => page.textContent('.phase-metric strong');
        assert.match(await quick(), /0 可用分數/); assert.equal(await todayOps(), '0');
        await page.click('.class-card:has(h3:text-is("合成效能班"))'); await page.waitForSelector('#class-view.active');
        await page.evaluate(() => { window.__paints = 0; new MutationObserver(() => { window.__paints++; }).observe(document.getElementById('teacher-overview'), { childList: true }); });
        for (let i = 1; i <= 3; i++) { await cardOf(page, 1).locator('[data-act="score"]').click(); await waitVal(page, 1, 'score', i); }
        await page.waitForTimeout(100);
        assert.equal(await page.evaluate(() => window.__paints), 0, '隱藏時不重畫總覽');
        await page.click('#back-to-dashboard-btn'); await page.waitForSelector('#class-dashboard.active');
        assert.match(await quick(), /3 可用分數/); assert.equal(await todayOps(), '3');
        // 總覽顯示中：直接加分仍會立即更新
        await page.locator('#teacher-overview button[aria-label="1號加 1 分"]').click();
        await page.waitForFunction(() => document.querySelector('.phase-quick').textContent.includes('4 可用分數'));
        assert.equal(await todayOps(), '4');
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});

test('overview formats the current date a fixed number of times, however many events exist', async () => {
    const app = await openApp(); const { page } = app;
    try {
        await createClass(page, '合成日期班', 2);
        await page.click('#back-to-dashboard-btn');
        const result = await page.evaluate(async () => {
            const { initTeacherDashboard } = await import('./src/ui/teacher-dashboard.js');
            const { localDate } = await import('./src/core/dates.js');
            const run = (n) => {
                const today = localDate(); let calls = 0;
                const events = Array.from({ length: n }, (_, i) => ({ id: `e${i}`, classId: 'c', ts: i, date: i % 2 ? today : '2026-01-01', targetType: 'student', targetId: 's', kind: 'score', delta: 1, status: 'confirmed' }));
                initTeacherDashboard({ S: { events, hwAssignments: [], hwEvents: [], meta: {} }, aliveClasses: () => [{ id: 'c', name: '合成', groupCount: 1 }], studentsOf: () => [], getTotal: () => ({ score: 0 }), getGroupTotal: () => 0, localDate: () => { calls++; return today; } }).render();
                return { calls, shown: document.querySelector('.phase-metric strong').textContent };
            };
            return [run(10), run(400)];
        });
        assert.equal(result[0].calls, result[1].calls);
        assert.deepEqual(result.map(r => r.shown), ['5', '200']);
    } finally { await app.close(); }
});
