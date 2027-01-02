// 批次 E1：平板分級（Chromebook／iPad）與自動降級規則
import test from 'node:test';
import assert from 'node:assert/strict';
import { TIERS, TIER_ORDER, detectDeviceClass, initialTier, createGovernor, planCrowd, GOVERNOR_RULES } from '../src/core/perf-tier.js';

const UA = {
    chromebook: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ipadOld: 'Mozilla/5.0 (iPad; CPU OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
    ipadDesktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
    androidTab: 'Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    androidPhone: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
};

test('device class: Chromebook, iPad (old and desktop-style UA), phones, Android tablet, desktop', () => {
    assert.equal(detectDeviceClass({ userAgent: UA.chromebook }), 'chromebook');
    assert.equal(detectDeviceClass({ userAgent: UA.ipadOld }), 'ipad');
    assert.equal(detectDeviceClass({ userAgent: UA.ipadDesktop, platform: 'MacIntel', maxTouchPoints: 5 }), 'ipad');
    assert.equal(detectDeviceClass({ userAgent: UA.ipadDesktop, platform: 'MacIntel', maxTouchPoints: 0 }), 'desktop', 'a real Mac has no touch points');
    assert.equal(detectDeviceClass({ userAgent: UA.iphone }), 'phone');
    assert.equal(detectDeviceClass({ userAgent: UA.androidPhone }), 'phone');
    assert.equal(detectDeviceClass({ userAgent: UA.androidTab }), 'android-tablet');
    assert.equal(detectDeviceClass({ userAgent: UA.windows }), 'desktop');
    assert.equal(detectDeviceClass(), 'desktop');
});

test('initial tier: tablets start at standard, the teacher screen at high, single preview at high, teacher override wins', () => {
    assert.equal(initialTier({ deviceClass: 'chromebook', scene: 'class' }), 'standard');
    assert.equal(initialTier({ deviceClass: 'ipad', scene: 'group' }), 'standard');
    assert.equal(initialTier({ deviceClass: 'desktop', scene: 'class' }), 'high');
    assert.equal(initialTier({ deviceClass: 'ipad', scene: 'single' }), 'high');
    assert.equal(initialTier({ deviceClass: 'desktop', scene: 'class', forced: 'lite' }), 'lite');
    assert.equal(initialTier({ deviceClass: 'ipad', scene: 'class', forced: 'bogus' }), 'standard');
});

test('tiers: tablets never use real-time shadows; each step down is lighter', () => {
    for (const id of ['standard', 'smooth', 'lite']) { assert.equal(TIERS[id].shadows, false, id); assert.equal(TIERS[id].maxDpr, 1, id); }
    assert.deepEqual([...TIER_ORDER], ['high', 'standard', 'smooth', 'lite']);
    assert.ok(TIERS.smooth.nearCount < TIERS.standard.nearCount && TIERS.lite.farAnimHz === 0);
});

/** 以固定 FPS 餵 governor 一段時間 */
const feed = (g, fps, fromMs, toMs) => { let r; for (let t = fromMs; t <= toMs; t += 1000 / fps) r = g.sample(1000 / fps, t); return r; };

test('governor: slow for 3 s → one step down; then waits 10 s before the next step; stops at lite', () => {
    const g = createGovernor({ tier: 'standard', startMs: -GOVERNOR_RULES.minGapMs });
    assert.equal(feed(g, 40, 0, 5000).tier, 'standard', 'fast enough: stays');
    feed(g, 20, 5001, 9000);
    assert.equal(g.tier, 'smooth');
    feed(g, 20, 9001, 16000);
    assert.equal(g.tier, 'smooth', 'within 10 s of the last switch (it switched at about 7.7 s)');
    feed(g, 20, 16001, 21000);
    assert.equal(g.tier, 'lite');
    feed(g, 5, 21001, 60000);
    assert.equal(g.tier, 'lite', 'nothing below lite');
});

test('governor: climbs back only after 20 s above 50 FPS, never above the starting tier; forced never moves', () => {
    const g = createGovernor({ tier: 'standard', startMs: -GOVERNOR_RULES.minGapMs });
    feed(g, 20, 0, 4000);
    assert.equal(g.tier, 'smooth');
    feed(g, 60, 4001, 20000);
    assert.equal(g.tier, 'smooth', 'fast but not yet 20 s');
    feed(g, 60, 20001, 30000);
    assert.equal(g.tier, 'standard');
    feed(g, 60, 30001, 90000);
    assert.equal(g.tier, 'standard', 'ceiling = starting tier');
    const f = createGovernor({ tier: 'high', forced: true });
    feed(f, 5, 0, 30000);
    assert.equal(f.tier, 'high');
    assert.throws(() => createGovernor({ tier: 'ultra' }));
});

test('planCrowd: nearest get the near LOD and walk; far ones only head/back, slower or frozen', () => {
    const d = Array.from({ length: 30 }, (_, i) => 30 - i);   // 最後一個最近
    const smooth = planCrowd(d, 'smooth');
    assert.equal(smooth.filter(p => p.lod === 'lod1').length, 8);
    assert.equal(smooth.filter(p => p.walking).length, 12);
    assert.deepEqual(smooth[0], { lod: 'lod2', slots: ['head', 'back'], walking: false, animHz: 10 });
    assert.deepEqual(smooth[29], { lod: 'lod1', slots: null, walking: true, animHz: 30 });
    const lite = planCrowd(d, 'lite');
    assert.equal(lite.filter(p => p.animHz === 0).length, 24);
    assert.ok(planCrowd(d, 'standard').every(p => p.lod === 'lod1' && p.slots === null && p.walking));
    assert.ok(planCrowd(d, 'high').every(p => p.lod === 'full'));
});
