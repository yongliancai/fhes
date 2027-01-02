// 批次 E4：學生頁「我的角色」（試衣間）。髮型 4、膚色 4、上衣 8、褲子 4（主人決定 D3），穿脫自己擁有的配件。
// - 只送目錄裡的 id；能不能穿由後端用老師發布的「已擁有」判斷（撤回的配件讀取時就自動脫下）。
// - 3D 預覽動態載入（src/art/avatar-viewer.js）；不能用 WebGL 或載入失敗 → 2D 色塊卡片，照樣可以改、可以存。
// - DOM 一律 textContent（不用 HTML 字串）。
import { h, fill } from '../ui/dom.js';
import { AVATAR_SLOTS, SLOT_NAMES, ACCESSORIES, HAIRSTYLES, SKIN_COLORS, TOP_COLORS, BOTTOM_COLORS, accessoryById } from '../data/avatar-catalog.js';

export const canWebGL = () => {
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
};
const GROUPS = [['hair', '髮型', HAIRSTYLES], ['skin', '膚色', SKIN_COLORS], ['top', '上衣', TOP_COLORS], ['bottom', '褲子', BOTTOM_COLORS]];
const nameOf = (list, id) => list.find(x => x.id === id)?.name || '';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * @param {HTMLElement} body
 * @param {{ get: (sub: string) => Promise<any>, put: (sub: string, body: object) => Promise<any>, live: () => boolean,
 *           msg: (text: string, kind?: string) => HTMLElement, notPublished: (body: HTMLElement) => void, fail: (e: any) => void,
 *           goGrowth: () => void, reducedMotion: () => boolean, webgl?: boolean }} ctx
 */
export const renderAvatarRoom = async (body, ctx) => {
    const v = await ctx.get('avatar');
    if (!v.published) return ctx.notPublished(body);
    let saved = { appearance: { ...v.appearance }, equipped: { ...v.equipped } };
    const look = structuredClone(saved);
    let version = v.version;
    let owned = v.owned;

    const stage = h('div', { id: 'stu-avatar-stage', class: 'stu-avatar-stage', role: 'img', dataset: { state: 'loading' } });
    const caption = h('p', { id: 'stu-avatar-caption', class: 'stu-sub stu-avatar-caption' });
    const note = h('div', { id: 'stu-avatar-msg', role: 'status' });
    const saveBtn = h('button', { id: 'stu-avatar-save', class: 'stu-btn stu-btn-primary', type: 'button', text: '儲存我的角色' });
    let viewer = null;

    const describe = () => {
        const a = look.appearance;
        const worn = AVATAR_SLOTS.map(s => look.equipped[s]).filter(Boolean).map(id => accessoryById.get(id)?.name).filter(Boolean);
        const text = `${nameOf(HAIRSTYLES, a.hair)}、${nameOf(SKIN_COLORS, a.skin)}膚色、${nameOf(TOP_COLORS, a.top)}上衣、${nameOf(BOTTOM_COLORS, a.bottom)}褲子${worn.length ? `，戴著${worn.join('、')}` : ''}`;
        stage.setAttribute('aria-label', `我的角色：${text}`);
        caption.textContent = text;
        const dirty = !same(look, saved);
        saveBtn.disabled = !dirty;
        saveBtn.textContent = dirty ? '儲存我的角色' : '已儲存 ✔';
    };
    /** 2D 退回：色塊（膚色／上衣／褲子）＋髮型與配件文字 */
    const flat = () => {
        const sw = (list, id, part) => h('span', { class: `stu-flat-${part}`, style: `background:${list.find(x => x.id === id)?.hex || '#ccc'}` });
        fill(stage, h('div', { class: 'stu-flat-avatar', 'aria-hidden': 'true' }, sw(SKIN_COLORS, look.appearance.skin, 'head'), sw(TOP_COLORS, look.appearance.top, 'top'), sw(BOTTOM_COLORS, look.appearance.bottom, 'bottom')),
            h('p', { class: 'stu-sub', text: stage.dataset.state === 'fallback' ? '這台裝置不能顯示 3D，先用簡單的圖代替；設定一樣會存起來。' : '' }));
    };
    let rebuildTimer = null;
    const refresh = ({ rebuild = false } = {}) => {
        describe();
        if (!viewer) { flat(); return; }
        if (!rebuild) { viewer.setColors(look.appearance); return; }
        clearTimeout(rebuildTimer);
        rebuildTimer = setTimeout(() => {
            stage.dataset.state = 'loading';
            viewer.show(look.appearance, look.equipped).then(() => { stage.dataset.state = 'ready'; }).catch(() => { stage.dataset.state = 'error'; });
        }, 120);
    };

    const choice = (key, label, list) => {
        const color = key !== 'hair';
        const btns = list.map(o => h('button', {
            type: 'button', class: `stu-choice${color ? ' swatch' : ''}`, 'aria-pressed': String(look.appearance[key] === o.id), dataset: { key, value: o.id }, title: o.name,
            'aria-label': `${label}：${o.name}`,
            onclick: (e) => {
                look.appearance[key] = o.id;
                e.currentTarget.parentElement.querySelectorAll('.stu-choice').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
                refresh({ rebuild: key === 'hair' });
            },
        }, color ? h('span', { class: 'stu-swatch', style: `background:${o.hex}` }) : null, h('span', { class: color ? 'stu-choice-name' : '', text: o.name })));
        return h('fieldset', { class: 'stu-card stu-choices', dataset: { group: key } }, h('legend', { text: `${label}（${list.length}）` }), h('div', { class: 'stu-choice-row' }, btns));
    };
    const slotPicker = () => {
        const mine = ACCESSORIES.filter(a => owned.includes(a.id));
        if (!mine.length) return h('div', { class: 'stu-card stu-wear' }, h('h3', { text: '🎒 穿戴配件' }),
            h('p', { text: '你還沒有配件。' }), h('button', { class: 'stu-btn', type: 'button', text: '去「我的成長」申請配件', onclick: ctx.goGrowth }));
        return h('div', { class: 'stu-card stu-wear' }, h('h3', { text: `🎒 穿戴配件（擁有 ${mine.length} 件）` }),
            h('div', { class: 'stu-wear-grid' }, AVATAR_SLOTS.map(s => {
                const opts = mine.filter(a => a.slot === s);
                const sel = h('select', { class: 'stu-select', id: `stu-wear-${s}`, disabled: opts.length ? null : true, onchange: (e) => { look.equipped[s] = e.target.value || null; refresh({ rebuild: true }); } },
                    h('option', { value: '', text: opts.length ? '不戴' : '（還沒有）' }), opts.map(a => h('option', { value: a.id, text: a.name, selected: look.equipped[s] === a.id ? true : null })));
                return h('label', { class: 'stu-wear-slot', for: `stu-wear-${s}` }, h('span', { text: SLOT_NAMES[s] }), sel);
            })),
            h('p', { class: 'stu-sub', text: '想要更多配件，可以在「我的成長」申請，老師確認後就能穿。' }));
    };

    saveBtn.onclick = async () => {
        saveBtn.disabled = true;
        try {
            const r = await ctx.put('avatar', { appearance: look.appearance, equipped: look.equipped, version });
            if (!ctx.live()) return;
            version = r.version; owned = r.owned; saved = { appearance: { ...r.appearance }, equipped: { ...r.equipped } };
            Object.assign(look.equipped, r.equipped);
            fill(note, ctx.msg('角色已儲存！', 'ok'));
            describe();
        } catch (e) {
            if (!ctx.live()) return;
            if (e.status === 401 || e.status === 403) return ctx.fail(e);
            fill(note, ctx.msg(e.status === 409 && e.body?.error === 'stale' ? '你在別的地方改過角色了，請重新整理這一頁再改。' : e.message, 'error'));
            describe();
        }
    };

    fill(body,
        h('h2', { text: '我的角色' }),
        h('p', { class: 'stu-sub', text: '選好髮型、顏色和配件，按「儲存」就完成了。只有你自己改得到。' }),
        h('div', { class: 'stu-card stu-avatar-card' }, stage, caption),
        note, saveBtn,
        ...GROUPS.map(([k, label, list]) => choice(k, label, list)),
        slotPicker());
    describe();

    if (ctx.webgl === false || !canWebGL()) { stage.dataset.state = 'fallback'; flat(); return; }
    flat();
    try {
        const { createViewer } = await import('../art/avatar-viewer.js');
        if (!ctx.live()) return;
        fill(stage);
        viewer = await createViewer(stage, { reducedMotion: ctx.reducedMotion() });
        if (!ctx.live()) { viewer.dispose(); return; }
        await viewer.show(look.appearance, look.equipped);
        stage.dataset.state = 'ready';
    } catch {
        viewer?.dispose(); viewer = null;
        if (!ctx.live()) return;
        stage.dataset.state = 'fallback'; flat();
    }
};
