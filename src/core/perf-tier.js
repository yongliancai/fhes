// 批次 E：3D 場景畫質分級（純邏輯；主人決定 D5：老師大螢幕與學生平板都顯示全班 25–30 人）
// 目標裝置（主人 2027-01-02）：學校 Chromebook（Chrome）與 iPad（Safari/WebKit）。
// 四級：高（大螢幕、單人試衣）→ 標準（平板預設）→ 流暢 → 精簡。FPS 不足自動降一級，回升不超過起始級別。

export const TIER_ORDER = Object.freeze(['high', 'standard', 'smooth', 'lite']);

/**
 * 各級參數（角色與配件的 LOD 見 assets/3d/manifest.json）
 *  - lod：近處角色、髮型、配件用哪一級；farLod：遠處（nearCount 以外）用哪一級
 *  - farSlots：遠處角色只顯示這些部位的配件
 *  - animHz / farAnimHz：動畫更新頻率；maxWalking：同時走動的人數上限（其他人原地待機）
 *  - frozenFar：遠處角色不算骨架（精簡級，定格）
 */
export const TIERS = Object.freeze({
    high: Object.freeze({ id: 'high', name: '高', lod: 'full', farLod: 'full', nearCount: Infinity, farSlots: null, shadows: true, blobShadow: false, animHz: 60, farAnimHz: 60, maxWalking: Infinity, frozenFar: false, maxDpr: 2 }),
    standard: Object.freeze({ id: 'standard', name: '標準', lod: 'lod1', farLod: 'lod1', nearCount: Infinity, farSlots: null, shadows: false, blobShadow: true, animHz: 30, farAnimHz: 30, maxWalking: Infinity, frozenFar: false, maxDpr: 1 }),
    smooth: Object.freeze({ id: 'smooth', name: '流暢', lod: 'lod1', farLod: 'lod2', nearCount: 8, farSlots: Object.freeze(['head', 'back']), shadows: false, blobShadow: true, animHz: 30, farAnimHz: 10, maxWalking: 12, frozenFar: false, maxDpr: 1 }),
    lite: Object.freeze({ id: 'lite', name: '精簡', lod: 'lod1', farLod: 'lod2', nearCount: 6, farSlots: Object.freeze(['head', 'back']), shadows: false, blobShadow: true, animHz: 30, farAnimHz: 0, maxWalking: 6, frozenFar: true, maxDpr: 1 }),
});

/**
 * 由瀏覽器提供的資訊判斷裝置類別（呼叫端傳入 navigator 的值，本模組不碰全域）
 * @param {{ userAgent?: string, platform?: string, maxTouchPoints?: number }} info
 * @returns {'chromebook'|'ipad'|'android-tablet'|'phone'|'desktop'}
 */
export const detectDeviceClass = ({ userAgent = '', platform = '', maxTouchPoints = 0 } = {}) => {
    if (/\bCrOS\b/.test(userAgent)) return 'chromebook';
    if (/\biPad\b/.test(userAgent) || ((/Macintosh/.test(userAgent) || platform === 'MacIntel') && maxTouchPoints > 1)) return 'ipad';
    if (/\biPhone\b|\biPod\b/.test(userAgent) || (/Android/.test(userAgent) && /Mobile/.test(userAgent))) return 'phone';
    if (/Android/.test(userAgent)) return 'android-tablet';
    return 'desktop';
};

export const isTablet = (deviceClass) => deviceClass !== 'desktop';

/**
 * 起始級別
 * @param {{ deviceClass: string, scene: 'single'|'group'|'class', forced?: string|null }} p forced＝老師在設定強制的級別（avatar.classScene）
 */
export const initialTier = ({ deviceClass, scene, forced = null }) => {
    if (forced && TIERS[forced]) return forced;
    if (scene === 'single') return 'high';
    return isTablet(deviceClass) ? 'standard' : 'high';
};

export const GOVERNOR_RULES = Object.freeze({ windowMs: 3000, downBelowFps: 28, upAboveFps: 50, upSustainMs: 20000, minGapMs: 10000 });

/**
 * 自動降級／回升：每幀呼叫 sample(frameMs, nowMs)
 *  - 最近 3 秒平均 < 28 FPS → 降一級（最低到精簡）
 *  - 連續 20 秒平均 > 50 FPS → 升一級，但不超過起始級別
 *  - 兩次切換至少隔 10 秒；forced 時完全不動
 */
export const createGovernor = ({ tier, forced = false, rules = GOVERNOR_RULES, startMs = 0 }) => {
    const ceiling = TIER_ORDER.indexOf(tier);
    if (ceiling < 0) throw new Error(`unknown tier ${tier}`);
    let idx = ceiling;
    let lastSwitch = startMs;
    let frames = [];            // [nowMs, frameMs]
    let fastSince = null;
    return {
        get tier() { return TIER_ORDER[idx]; },
        sample(frameMs, nowMs) {
            if (forced) return { tier: TIER_ORDER[idx], changed: false };
            frames.push([nowMs, frameMs]);
            while (frames.length && nowMs - frames[0][0] > rules.windowMs) frames.shift();
            const span = frames.length > 1 ? nowMs - frames[0][0] : 0;
            if (span < rules.windowMs * 0.9) return { tier: TIER_ORDER[idx], changed: false };
            const avgMs = frames.reduce((a, f) => a + f[1], 0) / frames.length;
            const fps = 1000 / avgMs;
            fastSince = fps > rules.upAboveFps ? (fastSince ?? nowMs) : null;
            if (nowMs - lastSwitch < rules.minGapMs) return { tier: TIER_ORDER[idx], changed: false, fps };
            if (fps < rules.downBelowFps && idx < TIER_ORDER.length - 1) {
                idx++; lastSwitch = nowMs; frames = []; fastSince = null;
                return { tier: TIER_ORDER[idx], changed: true, reason: 'slow', fps };
            }
            if (fastSince !== null && nowMs - fastSince >= rules.upSustainMs && idx > ceiling) {
                idx--; lastSwitch = nowMs; frames = []; fastSince = null;
                return { tier: TIER_ORDER[idx], changed: true, reason: 'fast', fps };
            }
            return { tier: TIER_ORDER[idx], changed: false, fps };
        },
    };
};

/**
 * 依到鏡頭距離排序，決定每個人用哪一級（近處 nearCount 人用 tier.lod，其餘 farLod；走動名額給最近的 maxWalking 人）
 * @param {number[]} distances 每個角色到鏡頭的距離
 * @returns {{ lod: string, slots: string[]|null, walking: boolean, animHz: number }[]}
 */
export const planCrowd = (distances, tierId) => {
    const t = TIERS[tierId];
    const order = distances.map((d, i) => [d, i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const rank = new Array(distances.length);
    order.forEach((i, r) => { rank[i] = r; });
    return distances.map((_, i) => {
        const near = rank[i] < t.nearCount;
        return {
            lod: near ? t.lod : t.farLod,
            slots: near ? null : t.farSlots,
            walking: rank[i] < t.maxWalking,
            animHz: near ? t.animHz : (t.frozenFar ? 0 : t.farAnimHz),
        };
    });
};

/** 距離 LOD 的切換緩衝（公尺）：已經是近處的人要再遠 0.5 m 才會換成遠處，避免在邊界來回閃 */
export const LOD_MARGIN = 0.5;

/**
 * 全班場景每個人用什麼畫（在 planCrowd 之上加：緩衝、優先名單、看板）
 *  - prevNear：上次是近處的人（索引），距離先減 margin
 *  - favour：一定排在最前面的人（學生平板＝自己的小組；精簡級只有這些人是 3D）
 *  - billboard：精簡級的遠處角色改用一次算好的看板（不算骨架）
 * @returns {{ lod: string, slots: string[]|null, walking: boolean, animHz: number, near: boolean, billboard: boolean }[]}
 */
export const planScene = (distances, tierId, { prevNear = new Set(), favour = new Set(), margin = LOD_MARGIN } = {}) => {
    const t = TIERS[tierId];
    const adj = distances.map((d, i) => (favour.has(i) ? d - 1e6 : prevNear.has(i) ? d - margin : d));
    const order = adj.map((d, i) => [d, i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const rank = new Array(distances.length);
    order.forEach((i, r) => { rank[i] = r; });
    return planCrowd(adj, tierId).map((p, i) => {
        const near = rank[i] < t.nearCount;
        return { ...p, near, billboard: t.frozenFar && !near };
    });
};
