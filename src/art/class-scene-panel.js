// 批次 E6：全班場景的外框（老師大螢幕與學生平板共用）：舞台、畫質切換（自動＋四級）、目前畫質、點到的座號、
// 沒有 WebGL 時的座號清單。3D 程式（three.js 與模型）只在打開時才動態載入。
import { h, fill } from '../ui/dom.js';
import { TIERS, TIER_ORDER, initialTier, detectDeviceClass } from '../core/perf-tier.js';

export const canWebGL = () => {
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
};
const seatText = (m) => (m.seat != null ? `${m.seat}號` : '？') + (m.me ? '（你）' : '');

/**
 * @param {HTMLElement} host
 * @param {{ members: object[], myGroup?: number|null, audience: 'teacher'|'student', reducedMotion?: boolean, base?: string }} p
 * @returns {Promise<{ dispose: () => void, scene: object|null }>}
 */
export const mountClassScene = async (host, { members, myGroup = null, audience, reducedMotion = false, base }) => {
    const stage = h('div', { id: 'class-scene-stage', class: `class-scene-stage ${audience}`, dataset: { state: 'loading' } },
        h('p', { class: 'class-scene-loading', text: `載入全班 ${members.length} 位同學的角色…` }));
    const status = h('p', { id: 'class-scene-status', class: 'class-scene-status', role: 'status' });
    const picked = h('p', { id: 'class-scene-picked', class: 'class-scene-picked', 'aria-live': 'polite', text: '點一位同學，會顯示座號。' });
    const list = h('p', { id: 'class-scene-list', class: 'class-scene-list' }, `全班 ${members.length} 人：${members.map(seatText).join('、')}`);
    let mode = 'auto';
    const buttons = [['auto', '自動'], ...TIER_ORDER.map(id => [id, TIERS[id].name])].map(([id, label]) => h('button', {
        type: 'button', class: 'class-tier-btn', dataset: { tier: id }, 'aria-pressed': id === 'auto' ? 'true' : 'false', text: label,
        onclick: () => { mode = id; buttons.forEach(b => b.setAttribute('aria-pressed', b.dataset.tier === id ? 'true' : 'false')); scene?.setTier(id, start); },
    }));
    const controls = h('div', { class: 'class-tier-row', role: 'group', 'aria-label': '畫質' }, h('span', { class: 'class-tier-label', text: '畫質：' }), ...buttons);
    fill(host, stage, controls, status, picked, list);

    const deviceClass = detectDeviceClass({ userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints });
    const start = initialTier({ deviceClass, scene: 'class' });
    const showStatus = (id, reason) => {
        status.textContent = `目前畫質：${TIERS[id].name}${mode === 'auto' ? '（自動）' : '（手動）'}${reason === 'slow' ? '：畫面有點卡，已自動降低畫質' : ''}`;
    };
    let scene = null;
    if (!canWebGL()) {
        stage.dataset.state = 'fallback';
        fill(stage, h('p', { class: 'class-scene-loading', text: '這台裝置不能顯示 3D，下面列出全班座號。' }));
        controls.hidden = true;
        return { scene: null, dispose() {} };
    }
    try {
        const { createClassScene } = await import('./class-scene.js');
        if (!stage.isConnected) return { scene: null, dispose() {} };
        stage.textContent = '';
        scene = await createClassScene(stage, {
            members, myGroup, startTier: start, reducedMotion, base,
            onPick: (m) => { picked.textContent = m ? `你點了 ${seatText(m)}${m.group != null ? `（第 ${m.group} 組）` : ''}` : '點一位同學，會顯示座號。'; },
            onTier: showStatus,
        });
        stage.dataset.state = 'ready';
        showStatus(scene.tier);
    } catch (e) {
        console.warn('class scene', e);
        stage.dataset.state = 'fallback';
        fill(stage, h('p', { class: 'class-scene-loading', text: '3D 場景載入失敗，下面列出全班座號。' }));
        controls.hidden = true;
    }
    return { scene, dispose() { scene?.dispose(); } };
};
