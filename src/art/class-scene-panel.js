// 批次 E6：全班場景的外框（老師大螢幕與學生平板共用）：舞台、畫質切換（自動＋四級）、目前畫質、點到的座號、座號清單。
// 先 2D 後 3D：一打開就用外觀顏色畫出全班的 2D 小卡（不用下載任何東西），3D 模型載好再換掉；沒有 WebGL 時就停在 2D。
// 老師可以替學生平板固定畫質（forcedTier），這時學生看不到切換按鈕。3D 程式（three.js 與模型）只在打開時才動態載入。
import { h, fill } from '../ui/dom.js';
import { TIERS, TIER_ORDER, initialTier, detectDeviceClass } from '../core/perf-tier.js';
import { SKIN_COLORS, TOP_COLORS, BOTTOM_COLORS } from '../data/avatar-catalog.js';

export const canWebGL = () => {
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
};
const seatText = (m) => (m.seat != null ? `${m.seat}號` : '？') + (m.me ? '（你）' : '');
const hexOf = (list, id) => (list.find(x => x.id === id) || list.find(x => x.default) || list[0]).hex;

/** 2D 小卡：頭（膚色）、上衣、褲子的顏色＋座號；CSSOM 設定顏色（學生頁 CSP 不允許 inline style 屬性） */
export const flatRoster = (members) => h('div', { class: 'class-flat-grid', dataset: { count: String(members.length) } }, members.map((m) => h('div', { class: `class-flat-card${m.me ? ' me' : ''}` },
    h('span', { class: 'class-flat-head', style: `background:${hexOf(SKIN_COLORS, m.appearance?.skin)}` }),
    h('span', { class: 'class-flat-top', style: `background:${hexOf(TOP_COLORS, m.appearance?.top)}` }),
    h('span', { class: 'class-flat-bottom', style: `background:${hexOf(BOTTOM_COLORS, m.appearance?.bottom)}` }),
    h('span', { class: 'class-flat-seat', text: seatText(m) }))));

/**
 * @param {HTMLElement} host
 * @param {{ members: object[], myGroup?: number|null, audience: 'teacher'|'student', forcedTier?: string|null, reducedMotion?: boolean, base?: string }} p
 * @returns {Promise<{ dispose: () => void, scene: object|null }>}
 */
export const mountClassScene = async (host, { members, myGroup = null, audience, forcedTier = null, reducedMotion = false, base }) => {
    const t0 = performance.now();
    const stage = h('div', { id: 'class-scene-stage', class: `class-scene-stage ${audience}`, dataset: { state: 'preview' } }, flatRoster(members));
    const status = h('p', { id: 'class-scene-status', class: 'class-scene-status', role: 'status', text: `載入全班 ${members.length} 位同學的 3D 角色…（先顯示 2D）` });
    const picked = h('p', { id: 'class-scene-picked', class: 'class-scene-picked', 'aria-live': 'polite', text: '點一位同學，會顯示座號。' });
    const list = h('p', { id: 'class-scene-list', class: 'class-scene-list' }, `全班 ${members.length} 人：${members.map(seatText).join('、')}`);
    let mode = forcedTier ? 'teacher' : 'auto';
    const buttons = [['auto', '自動'], ...TIER_ORDER.map(id => [id, TIERS[id].name])].map(([id, label]) => h('button', {
        type: 'button', class: 'class-tier-btn', dataset: { tier: id }, 'aria-pressed': id === 'auto' ? 'true' : 'false', text: label,
        onclick: () => { mode = id; buttons.forEach(b => b.setAttribute('aria-pressed', b.dataset.tier === id ? 'true' : 'false')); scene?.setTier(id, start); },
    }));
    const controls = h('div', { class: 'class-tier-row', role: 'group', 'aria-label': '畫質' }, h('span', { class: 'class-tier-label', text: '畫質：' }), ...buttons);
    controls.hidden = true;                             // 3D 好了才顯示；老師固定畫質時一直不顯示
    fill(host, stage, controls, status, picked, list);
    stage.dataset.previewMs = String(Math.round(performance.now() - t0));

    const deviceClass = detectDeviceClass({ userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints });
    const start = initialTier({ deviceClass, scene: 'class' });
    const showStatus = (id, reason) => {
        const how = mode === 'teacher' ? '（老師設定）' : mode === 'auto' ? '（自動）' : '（手動）';
        status.textContent = `目前畫質：${TIERS[id].name}${how}${reason === 'slow' ? '：畫面有點卡，已自動降低畫質' : ''}`;
    };
    let scene = null;
    if (!canWebGL()) {
        stage.dataset.state = 'fallback';
        status.textContent = '這台裝置不能顯示 3D，用 2D 小卡顯示全班。';
        return { scene: null, dispose() {} };
    }
    try {
        const { createClassScene } = await import('./class-scene.js');
        if (!stage.isConnected) return { scene: null, dispose() {} };
        // 3D 在隱藏的舞台上組好再換上來，2D 小卡不會先被清掉
        const live = h('div', { class: 'class-scene-live' });
        stage.append(live);
        scene = await createClassScene(live, {
            members, myGroup, startTier: start, forcedTier, reducedMotion, base,
            onPick: (m) => { picked.textContent = m ? `你點了 ${seatText(m)}${m.group != null ? `（第 ${m.group} 組）` : ''}` : '點一位同學，會顯示座號。'; },
            onTier: showStatus,
        });
        if (!stage.isConnected) { scene.dispose(); return { scene: null, dispose() {} }; }
        stage.querySelector('.class-flat-grid')?.remove();
        live.classList.add('on');
        stage.dataset.state = 'ready';
        stage.dataset.readyMs = String(Math.round(performance.now() - t0));
        // 場景的量測值（FPS、三角形、畫質）會一直更新：同步到外框，測試與畫面都看外框
        Object.assign(stage.dataset, live.dataset);
        const sync = new MutationObserver(() => { Object.assign(stage.dataset, live.dataset); });
        sync.observe(live, { attributes: true });
        controls.hidden = !!forcedTier;
        showStatus(scene.tier);
    } catch (e) {
        console.warn('class scene', e);
        stage.querySelector('.class-scene-live')?.remove();
        stage.dataset.state = 'fallback';
        status.textContent = '3D 場景載入失敗，用 2D 小卡顯示全班。';
    }
    return { scene, dispose() { scene?.dispose(); } };
};
