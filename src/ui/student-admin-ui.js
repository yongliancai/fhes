// v6.2 教師端「學生系統」：發放學生帳號、發布每生資料、查看小組照顧（ADR-017～020）。
// STUDENT_API_BASE 沒設定時完全不出現。初始密碼只在畫面上出現一次，關閉視窗就從記憶體清掉。
import { h, fill, makeModal, $ } from './dom.js';
import { assertScoreRevisions } from '../core/score-revisions.js';
import { createStudentApi, StudentApiError } from '../sync/student-api.js';
import { CARE_BADGES } from '../core/care.js';
import { registrationsToEvents } from '../core/hw-helper.js';
import { accessorySection } from './accessory-admin-ui.js';
import { encodeQr, qrPath } from '../vendor/qr.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** QR 用 DOM API 畫成 SVG（不經過 innerHTML） */
const qrSvg = (text, label) => {
    const { d, viewBox } = qrPath(encodeQr(text));
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', viewBox); svg.setAttribute('class', 'stu-qr'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label);
    const bg = document.createElementNS(SVG_NS, 'rect'); bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%'); bg.setAttribute('fill', '#fff');
    const p = document.createElementNS(SVG_NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', '#000');
    svg.append(bg, p);
    return svg;
};

const LS_AUTO = 'fhes.studentAutoPublish.v1';
const AUTO_DELAY_MS = 30_000;
const PULL_EVERY_MS = 5 * 60_000;            // 小老師登記：每 5 分鐘自動收取一次
const META_INBOX = 'studentInbox';           // S.meta.studentInbox = { [classId]: 已收取到的 seq }（只存游標，不存登記內容）
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 無痕視窗 */ } };

const PERSONAL_HIDDEN = '學生端主機尚未更新，個人收藏暫不顯示';

/**
 * @param {{ app, base: string, handoff?: {credential, nonce}, fetchFn?: typeof fetch }} opts
 * @returns {{ markDirty(): void, api, ready: Promise<void> }}
 */
export const initStudentAdminUI = ({ app, base, handoff, fetchFn }) => {
    const btn = $('student-system-btn');
    if (!base) { if (btn) btn.hidden = true; return { markDirty() {}, api: null, ready: Promise.resolve() }; }
    if (btn) btn.hidden = false;
    const api = createStudentApi({ base, fetchFn, publicationGuard: app.publicationGuard });
    const state = { status: 'connecting', message: '正在連線學生系統…', publishError: '', dirty: new Set(), published: new Map(), stale: null, slips: [], invite: null };
    let timer = null;

    const ready = (async () => {
        try { await api.connect(handoff); state.status = 'ok'; state.message = ''; }
        catch (e) { state.status = 'error'; state.message = e instanceof StudentApiError ? e.message : '無法連線學生系統'; }
        finally { handoff = null; }          // 憑證用完就丟
        if (modal.el.classList.contains('visible')) render();
        if (state.status === 'ok') { await pullAll(); setInterval(pullAll, PULL_EVERY_MS); }
    })();
    /** 第一次收取完成（或連不上）之後才 resolve；逾期愛心要等它（BUG-027）。最多等 20 秒 */
    const firstPull = Promise.race([ready.catch(() => {}), new Promise(ok => setTimeout(ok, 20_000))]);

    // ------------------------------------------------------------ 小老師登記：自動收取
    const inboxOf = () => ({ ...(app.S.meta[META_INBOX] || {}) });
    /** 收取一個班級；回傳新增的作業事件數。只收「已經連結過學生系統」的班級（有游標紀錄） */
    const pull = async (cls) => {
        const cursor = inboxOf()[cls.id] ?? 0;
        const { registrations, next } = await api.pullRegistrations(cls, cursor);
        let applied = 0;
        if (registrations.length) {
            const out = registrationsToEvents({ regs: registrations, hwEvents: app.S.hwEvents, assignments: app.S.hwAssignments, studentIds: app.studentsOf(cls.id).map(s => s.id), classId: cls.id });
            if (out.events.length) await app.addHomeworkEvents(out.events);
            applied = out.applied;
        }
        if (next !== cursor) await app.setMeta(META_INBOX, { ...inboxOf(), [cls.id]: next });
        state.lastPull = { at: Date.now(), applied };
        if (applied) { app.notify(`收到小老師登記 ${applied} 筆（${cls.name}）`); state.dirty.add(cls.id); }
        return applied;
    };
    let pulling = false;
    const pullAll = async () => {
        if (pulling || !api.connected) return;
        pulling = true;
        try {
            const linked = Object.keys(app.S.meta[META_INBOX] || {});
            for (const id of linked) { const cls = app.S.classes.find(x => x.id === id && !x.deleted); if (cls) { try { await pull(cls); } catch { /* 網路問題：下次再收 */ } } }
            if (lsGet(LS_AUTO) === '1') for (const id of [...state.dirty]) { const cls = app.S.classes.find(x => x.id === id && !x.deleted); if (cls && state.published.has(id)) await publish(cls, { quiet: true, skipPull: true }); }
        } finally { pulling = false; }
    };
    /** 第一次連結這個班級：建立游標（之後才會自動收取） */
    const link = async (cls) => { if (!(cls.id in (app.S.meta[META_INBOX] || {}))) await app.setMeta(META_INBOX, { ...inboxOf(), [cls.id]: 0 }); };

    const modal = makeModal('student-modal', { wide: true, label: '學生系統' });
    /** 初始密碼只能出現一次：不論怎麼關閉（按鈕、點背景、Esc），都從記憶體與 DOM 清掉 */
    const wipeSlips = () => { state.slips = []; state.invite = null; $('student-slips')?.remove(); fill(modal.card); };
    new MutationObserver(() => { if (!modal.el.classList.contains('visible')) wipeSlips(); }).observe(modal.el, { attributes: true, attributeFilter: ['class'] });
    const close = () => modal.close();

    const classData = (cls) => ({ cls, ...Object.fromEntries(['students', 'events', 'hwAssignments', 'hwEvents', 'xpEvents', 'grants', 'specialItems'].map(k => [k, app.S[k]])) });
    const nameModeOf = (cls) => cls.studentSystem?.nameMode === 'seat' ? 'seat' : 'name';
    const say = (text, kind = 'info') => { const el = $('student-msg'); if (el) { el.textContent = text; el.dataset.kind = kind; } };

    const publish = async (cls, { overrideVersion, quiet = false, skipPull = false } = {}) => {
        try {
            state.publishError = '';
            await app.publicationGuard?.();
            assertScoreRevisions(app.S.events, cls.id);
            await link(cls);
            if (!skipPull) { try { await pull(cls); } catch { /* 收取失敗不擋發布；下次再收 */ } }   // 先收小老師的登記，發布的資料才會包含它們
            const r = await api.publish(classData(cls), { today: app.localDate(), nameMode: nameModeOf(cls), overrideVersion, inboxSeq: inboxOf()[cls.id] ?? 0 });
            const newlyHidden = r.personalHidden && !state.published.get(cls.id)?.personalHidden;
            state.published.set(cls.id, { at: r.publishedAt, version: r.version, students: r.projection.students.length, personalHidden: r.personalHidden });
            state.dirty.delete(cls.id); state.stale = null;
            if (r.personalHidden) { if (!quiet || newlyHidden) app.notify(`已發布到學生系統。${PERSONAL_HIDDEN}`, 6000); }      // 自動發布只在第一次提醒，畫面上的提示會一直留著
            else if (!quiet) app.notify(r.unchanged ? '學生系統的資料已經是最新的' : `已發布到學生系統（${r.projection.students.length} 位學生）`);
            return true;
        } catch (e) {
            state.publishError = e.message || '發布失敗';
            if (e instanceof StudentApiError && e.status === 409) state.stale = { classId: cls.id, currentVersion: e.body?.currentVersion || 0 };
            if (!quiet) say(e.message || '發布失敗', 'error');
            return false;
        } finally { if (modal.el.classList.contains('visible')) render(); }
    };

    const markDirty = () => {
        const c = app.getCurrentClass?.();
        if (c) state.dirty.add(c.id);
        if (lsGet(LS_AUTO) !== '1' || !api.connected) return;
        clearTimeout(timer);
        timer = setTimeout(() => { for (const id of [...state.dirty]) { const cls = app.S.classes.find(x => x.id === id && !x.deleted); if (cls && state.published.has(id)) publish(cls, { quiet: true }); } }, AUTO_DELAY_MS);
    };

    const fmt = (t) => t ? `${app.localDate(t)} ${app.localTime(t)}` : '尚未發布';

    const accountsSection = async (cls) => {
        const box = h('div', { class: 'stu-accounts' }, h('p', { class: 'muted', text: '讀取帳號中…' }));
        try {
            await link(cls);
            const { accounts, publishedAt } = await api.listAccounts(cls);
            if (publishedAt && !state.published.has(cls.id)) state.published.set(cls.id, { at: publishedAt, version: null });
            const byStudent = new Map(accounts.map(a => [a.localStudentId, a]));
            const students = app.studentsOf(cls.id);
            const missing = students.filter(s => !byStudent.has(String(s.id)));
            const CONFIRM = {
                reset: (a) => `重發 ${a.username} 的初始密碼？學生還沒登入過，舊的帳號單會作廢。`,
                disable: (a) => `停用 ${a.username || '這位學生'}？學生在這個班級的畫面會立即失效。`,
                remove: (a) => `把 ${a.username || '這位學生'} 移出本班？他在本班的畫面立即失效（他的帳號和其他班級不受影響），之後可以用綁定碼或邀請碼重新加入。`,
                'reset-request': () => '學生已經登入過，老師不能直接重設密碼。要送出「重設申請」給管理員嗎？核准後管理員會給你新的初始密碼。',
            };
            const act = (a, action, label) => h('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: label, dataset: { action }, onclick: async () => {
                if (CONFIRM[action] && !confirm(CONFIRM[action](a))) return;
                try {
                    const r = await api.accountAction(cls, a.accountId, action);
                    if (action === 'reset') { const s = students.find(x => String(x.id) === a.localStudentId); state.slips = [{ seat: s?.seat, name: s?.name || '', username: r.username, password: r.initialPassword }]; }
                    if (action === 'reset-request') { app.notify(r.replay ? '這位學生的重設申請還在等管理員處理' : '已送出重設申請，等管理員核准'); return; }
                    render();
                } catch (e) { say(e.message, 'error'); }
            } });
            /** D3：還沒登入過、本班發的帳密 → 老師可以重發；其他情況只能送申請給管理員 */
            const resetBtn = (a) => a.username && a.signedInBefore === false ? act(a, 'reset', '重發密碼') : act(a, 'reset-request', '重設申請');
            const statusText = (a) => a.status === 'disabled' ? '已停用' : a.username && !a.signedInBefore ? '等待首次登入' : a.mustChangePassword ? '等待改密碼' : '使用中';
            const claimBtn = missing.length ? h('button', { id: 'stu-claim-codes', class: 'btn btn-secondary btn-sm', type: 'button', text: `為 ${missing.length} 位學生產生綁定碼`,
                title: '給已經有學生系統帳號（例如在別的班級）的學生：輸入綁定碼就直接成為本班的這位學生', onclick: async () => {
                    try {
                        const r = await api.createClaimCodes(cls, missing.map(s => s.id));
                        const byId = new Map(students.map(s => [String(s.id), s]));
                        state.slips = r.codes.map(c => ({ seat: byId.get(c.localStudentId)?.seat, name: byId.get(c.localStudentId)?.name || '', code: c.code, expiresAt: c.expiresAt }));
                        render();
                    } catch (e) { say(e.message, 'error'); }
                } }) : null;
            fill(box,
                h('div', { class: 'stu-row' },
                    h('strong', { text: `學生帳號（${accounts.length}/${students.length}）` }),
                    missing.length ? h('button', { id: 'stu-create-all', class: 'btn btn-primary btn-sm', type: 'button', text: `為 ${missing.length} 位學生建立帳號`, onclick: async () => {
                        try {
                            const r = await api.createAccounts(cls, missing.map(s => s.id));
                            const byId = new Map(students.map(s => [String(s.id), s]));
                            state.slips = r.created.map(c => ({ seat: byId.get(c.localStudentId)?.seat, name: byId.get(c.localStudentId)?.name || '', username: c.username, password: c.initialPassword }));
                            render();
                        } catch (e) { say(e.message, 'error'); }
                    } }) : null, claimBtn),
                h('p', { class: 'muted small', text: '小老師可以在學生系統登記全班作業（繳交、未繳交、未訂正、已訂正），但不能登記自己的；看不到分數和愛心。登記每 5 分鐘自動收到這台電腦。' }),
                h('table', { class: 'stu-table' },
                    h('thead', {}, h('tr', {}, h('th', { text: '座號' }), h('th', { text: '姓名' }), h('th', { text: '帳號' }), h('th', { text: '狀態' }), h('th', { text: '小老師' }), h('th', { text: '操作' }))),
                    h('tbody', {}, students.map(s => {
                        const a = byStudent.get(String(s.id));
                        return h('tr', { dataset: { sid: s.id } },
                            h('td', { text: s.seat ?? '' }), h('td', { class: 'left', text: s.name }),
                            h('td', { class: 'mono', text: a ? (a.username || '（自己的帳號）') : '—' }),
                            h('td', { text: !a ? '未建立' : statusText(a) }),
                            h('td', {}, a ? h('input', { type: 'checkbox', class: 'stu-helper', 'aria-label': `${s.name} 是小老師`, checked: a.helper ? true : null, onchange: async (e) => {
                                const on = e.target.checked;
                                try { await api.setHelper(cls, a.accountId, on); app.notify(on ? `${s.name} 設為小老師` : `${s.name} 不再是小老師`); }
                                catch (err) { e.target.checked = !on; say(err.message, 'error'); }
                            } }) : null),
                            h('td', {}, a ? [resetBtn(a), a.status === 'disabled' ? act(a, 'enable', '啟用') : act(a, 'disable', '停用'), act(a, 'remove', '移出')] : null));
                    }))));
        } catch (e) { fill(box, h('p', { class: 'error-text', text: e.message || '讀取帳號失敗' })); }
        return box;
    };

    /** 邀請碼（QR）與加入申請：學生用邀請碼只會送出申請，由老師在這裡選定是哪一位學生（T25） */
    const joinSection = async (cls) => {
        const box = h('div', { class: 'stu-join' });
        try {
            const [{ invitations }, { requests }, { accounts }] = await Promise.all([api.listInvitations(cls), api.listJoinRequests(cls), api.listAccounts(cls)]);
            const bound = new Set(accounts.map(a => a.localStudentId));
            const free = app.studentsOf(cls.id).filter(s => !bound.has(String(s.id)));
            const live = invitations.filter(i => i.active);
            const inv = state.invite?.classId === cls.id ? state.invite : null;
            fill(box,
                h('div', { class: 'stu-row' },
                    h('strong', { text: `邀請碼（有效 ${live.length}/3）` }),
                    h('button', { id: 'stu-invite-create', class: 'btn btn-secondary btn-sm', type: 'button', text: '＋ 建立邀請碼（7 天）', disabled: live.length >= 3 || null, onclick: async () => {
                        try { const r = await api.createInvitation(cls); state.invite = { classId: cls.id, code: r.code, link: api.joinLink(r.code), expiresAt: r.expiresAt }; render(); }
                        catch (e) { say(e.message, 'error'); }
                    } })),
                h('p', { class: 'muted small', text: '學生用邀請碼只能「申請」加入；你要在下面選定他是名單上的哪一位，他才看得到本班資料。邀請碼不要貼在公開的地方。' }),
                inv ? h('div', { id: 'stu-invite-new', class: 'stu-new stu-invite' },
                    qrSvg(inv.link, `加入 ${cls.name} 的 QR Code`),
                    h('div', {},
                        h('p', { class: 'warn-text', text: '邀請碼只會顯示這一次（關閉視窗後就看不到了）。' }),
                        h('p', {}, '邀請碼：', h('span', { id: 'stu-invite-code', class: 'mono big', text: inv.code })),
                        h('p', { class: 'muted small', text: `到期：${fmt(inv.expiresAt)}。學生用手機相機掃 QR，或在學生系統輸入邀請碼。` }))) : null,
                live.length ? h('ul', { class: 'stu-invite-list' }, live.map(i => h('li', {},
                    `建立於 ${fmt(i.createdAt)}，到期 ${fmt(i.expiresAt)}，已用 ${i.usedCount}/${i.maxUses} 次 `,
                    h('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: '關閉', dataset: { invite: i.id }, onclick: async () => {
                        try { await api.revokeInvitation(cls, i.id); render(); } catch (e) { say(e.message, 'error'); }
                    } })))) : null,
                h('strong', { text: `加入申請（${requests.length}）` }),
                requests.length ? h('table', { class: 'stu-table stu-requests' },
                    h('thead', {}, h('tr', {}, h('th', { text: '學生填的名字' }), h('th', { text: '座號（學生填的）' }), h('th', { text: '時間' }), h('th', { text: '他是名單上的…' }), h('th', { text: '操作' }))),
                    h('tbody', {}, requests.map(r => {
                        const sel = h('select', { class: 'stu-select', 'aria-label': `${r.displayName} 是名單上的哪一位` },
                            h('option', { value: '', text: '請選擇' }), free.map(s => h('option', { value: String(s.id), text: `${s.seat ?? ''} 號 ${s.name}` })));
                        return h('tr', { dataset: { request: r.id } },
                            h('td', { class: 'left', text: r.displayName }), h('td', { text: r.seatHint ?? '' }), h('td', { text: fmt(r.createdAt) }), h('td', {}, sel),
                            h('td', {},
                                h('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '核准', onclick: async () => {
                                    if (!sel.value) { say('請先選擇他是名單上的哪一位學生', 'error'); return; }
                                    try { await api.decideJoinRequest(cls, r.id, sel.value); app.notify('已加入本班'); render(); } catch (e) { say(e.message, 'error'); }
                                } }),
                                h('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: '拒絕', onclick: async () => {
                                    if (!confirm(`拒絕「${r.displayName}」的加入申請？`)) return;
                                    try { await api.decideJoinRequest(cls, r.id, null); render(); } catch (e) { say(e.message, 'error'); }
                                } })));
                    }))) : h('p', { class: 'muted small', text: '目前沒有待確認的申請。' }));
        } catch (e) { fill(box, h('p', { class: 'muted', text: e.message || '讀取邀請失敗' })); }
        return box;
    };

    // 批次 E6：全班角色場景（老師大螢幕；預設「高」，FPS 不足自動降級）。全螢幕覆蓋層，Esc 或「關閉」離開並釋放 WebGL。
    const openClassScene = async (cls) => {
        let members;
        try { ({ members } = await api.classAvatars(cls)); } catch (err) { say(err.message || '讀取全班角色失敗', 'error'); return; }
        const host = h('div', { class: 'class-scene-host' });
        let panel = null;
        // Esc 只關覆蓋層：用捕捉階段先攔下來，不讓底下的「學生系統」視窗也跟著關掉
        const onKeydown = (ev) => { const { key: pressed } = ev; if (pressed !== 'Escape') return; ev.stopPropagation(); ev.preventDefault(); close(); };
        const close = () => { panel?.dispose(); overlay.remove(); document.removeEventListener('keydown', onKeydown, true); $('stu-class-scene-open')?.focus(); };
        const overlay = h('div', { id: 'class-scene-overlay', class: 'class-scene-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': '全班角色場景' },
            h('div', { class: 'class-scene-bar' },
                h('h2', { text: `🏫 ${cls.name || ''} 全班角色場景` }),
                h('button', { id: 'class-scene-close', class: 'btn btn-secondary', type: 'button', text: '✕ 關閉', onclick: close })),
            host);
        document.body.append(overlay);
        document.addEventListener('keydown', onKeydown, true);
        $('class-scene-close').focus();
        const { mountClassScene } = await import('../art/class-scene-panel.js');
        panel = await mountClassScene(host, { members, audience: 'teacher', reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });
        if (!overlay.isConnected) panel.dispose();
    };
    const TIER_CHOICES = [['auto', '自動（建議）：依平板效能自動調整'], ['standard', '固定「標準」'], ['smooth', '固定「流暢」'], ['lite', '固定「精簡」（最省電）'], ['off', '關閉學生的全班場景']];
    const classSceneSection = async (cls) => {
        let current = 'auto';
        try { ({ studentTier: current } = await api.sceneSettings(cls)); } catch { current = null; }
        const select = h('select', { id: 'stu-scene-tier', class: 'stu-select', 'aria-label': '學生平板的全班場景畫質', disabled: current == null || null,
            onchange: async (ev) => {
                const value = ev.target.value;
                try { await api.setSceneSettings(cls, value); app.notify(`學生平板的全班場景：${TIER_CHOICES.find(x => x[0] === value)[1]}`); } catch (err) { say(err.message || '儲存失敗', 'error'); }
            } }, TIER_CHOICES.map(([v, label]) => h('option', { value: v, text: label, selected: v === current || null })));
        return h('div', { class: 'stu-class-scene' },
            h('strong', { text: '🏫 全班角色場景（大螢幕）' }),
            h('p', { class: 'muted', text: '全班同學的 3D 角色（學生自己設定的外觀與配件），頭上只顯示座號。投影時使用；畫面卡時會自動降低畫質。' }),
            h('button', { id: 'stu-class-scene-open', class: 'btn btn-secondary', type: 'button', text: '打開全班場景', onclick: () => openClassScene(cls) }),
            h('label', { class: 'stu-scene-tier-label' }, '學生平板的全班場景：', select),
            current == null ? h('p', { class: 'warn-text', text: '學生端主機尚未更新，暫時不能設定平板畫質。' }) : null);
    };

    const careSection = async (cls) => {
        const box = h('div', { class: 'stu-care' });
        try {
            const { groups } = await api.careSummary(cls);
            if (!groups.length) return fill(box, h('p', { class: 'muted', text: '發布後就能看到各小組的照顧情形。' }));
            fill(box, h('strong', { text: '小組照顧（只影響心情與裝飾，不影響 XP 或分數）' }),
                h('ul', { class: 'stu-care-list' }, groups.map(g => h('li', {},
                    `${g.name}：累計 ${g.care.total} 次、團隊星 ${g.care.teamStars} 顆、今天 ${g.care.today.participants}/${g.care.today.members} 人參與`,
                    g.care.badges.length ? ` · ${g.care.badges.map(id => CARE_BADGES.find(b => b.id === id)?.icon || '').join('')}` : ''))));
        } catch (e) { fill(box, h('p', { class: 'muted', text: e.message })); }
        return box;
    };

    const slipsView = () => {
        if (!state.slips.length) return null;
        const claim = !!state.slips[0].code;
        const slips = h('div', { id: 'student-slips', class: 'stu-slips' },
            state.slips.map(s => h('div', { class: 'stu-slip' },
                h('div', { class: 'stu-slip-name', text: `${s.seat ?? ''} 號 ${s.name}` }),
                s.code ? [
                    h('div', {}, '班級綁定碼：', h('span', { class: 'mono', text: s.code })),
                    h('div', { class: 'stu-slip-note', text: `用你自己的學生帳號登入後，在「加入班級」輸入這個綁定碼。只能用一次，${app.localDate(s.expiresAt)} 到期。` }),
                ] : [
                    h('div', {}, '帳號：', h('span', { class: 'mono', text: s.username })),
                    h('div', {}, '初始密碼：', h('span', { class: 'mono', text: s.password })),
                    h('div', { class: 'stu-slip-note', text: '第一次登入後要改成自己的密碼。不要把密碼告訴別人。' }),
                ])));
        const old = $('student-slips'); if (old) old.remove();
        document.body.appendChild(slips);
        return h('div', { class: 'stu-new' },
            h('p', { class: 'warn-text', text: `新的${claim ? '綁定碼' : '帳號密碼'}（${state.slips.length} 位）只會顯示這一次。請現在列印或抄下來，關閉視窗後就看不到了。` }),
            h('table', { class: 'stu-table' }, h('tbody', {}, state.slips.map(s => h('tr', {}, h('td', { text: s.seat ?? '' }), h('td', { class: 'left', text: s.name }),
                s.code ? h('td', { class: 'mono', text: s.code }) : [h('td', { class: 'mono', text: s.username }), h('td', { class: 'mono', text: s.password })])))),
            h('button', { class: 'btn btn-secondary', type: 'button', text: claim ? '🖨️ 列印綁定碼' : '🖨️ 列印帳號單', onclick: () => window.print() }));
    };

    /** 隱私：從學生系統刪除這個班級。伺服器上本班的帳號、每生資料、照顧與小老師紀錄都刪掉；這台電腦裡的班級資料不動 */
    const deleteSection = (cls) => h('details', { class: 'stu-danger' }, h('summary', { text: '從學生系統刪除這個班級' }),
        h('p', { class: 'muted small', text: '學生系統上這個班的資料會全部刪除：學生帳號（只在這個班的）、姓名與分數、照顧紀錄、小老師登記、邀請碼。學生在其他老師班上的帳號不受影響。這台電腦裡的班級、學生、分數都不會刪除。' }),
        h('button', { id: 'stu-delete-class', class: 'btn btn-danger btn-sm', type: 'button', text: '🗑️ 刪除學生系統上的這個班級', onclick: async () => {
            if (!confirm(`確定要從學生系統刪除「${cls.name}」？\n本班學生會立即無法看到這個班級，只在這個班的學生帳號會被刪除，無法復原。\n（這台電腦裡的班級資料不受影響；之後如果再發布，會建立一個全新的班級，學生要重新發帳號）`)) return;
            try {
                const r = await api.deleteClass(cls);
                state.published.delete(cls.id); state.dirty.delete(cls.id); state.stale = null;
                const inbox = inboxOf(); delete inbox[cls.id]; await app.setMeta(META_INBOX, inbox);
                close();
                app.notify(`已從學生系統刪除「${cls.name}」（刪除 ${r.accountsDeleted} 個學生帳號）`);
            } catch (e) { say(e.message || '刪除失敗', 'error'); }
        } }));

    const render = async () => {
        const cls = app.getCurrentClass?.();
        if (!cls) return;
        const p = state.published.get(cls.id);
        const header = h('div', { class: 'stu-head' },
            h('h2', { text: `🎓 學生系統：${cls.name}` }),
            h('p', { id: 'student-status', class: 'stu-status', dataset: { status: state.status }, text: state.status === 'ok' ? '已連線學生系統' : state.message }),
            h('p', { class: 'muted small', text: '學生只看得到自己的分數（不含愛心）與作業，以及所屬小組的園區。照顧動物不會影響 XP、分數或收藏。' }));
        fill(modal.card, header,
            h('p', { id: 'student-msg', class: 'stu-msg', role: 'status', text: state.publishError ? `上次發布未完成：${state.publishError}` : '' }),
            h('p', { id: 'student-version-gate', role: 'status', class: 'setup-note', text: app.publicationVersionStatus?.().message || '舊老師裝置須先升級再同步；未被觀察到或仍跑舊程式的發布無法攔截。' }),
            h('button', { class: 'btn btn-secondary', id: 'student-open-sync-details', text: '查看同步詳情／處理舊裝置', onclick: () => { close(); app.openSyncDetails?.(); } }),
            state.status !== 'ok' ? h('div', {}, h('button', { class: 'btn btn-secondary', type: 'button', text: '關閉', onclick: close })) : [
                h('div', { class: 'stu-publish' },
                    h('label', { class: 'stu-row' }, '學生畫面顯示：', h('select', { id: 'stu-name-mode', class: 'stu-select', onchange: async (e) => { cls.studentSystem = { ...(cls.studentSystem || {}), nameMode: e.target.value }; await app.saveClass(cls); state.dirty.add(cls.id); render(); } },
                        h('option', { value: 'name', text: '姓名', selected: nameModeOf(cls) === 'name' || null }), h('option', { value: 'seat', text: '只顯示座號', selected: nameModeOf(cls) === 'seat' || null }))),
                    h('div', { class: 'stu-row' },
                        h('button', { id: 'stu-publish', class: 'btn btn-primary', type: 'button', text: '📤 發布到學生系統', onclick: () => publish(cls) }),
                        h('span', { id: 'stu-published-at', class: 'muted', text: `上次發布：${fmt(p?.at)}` }),
                        h('button', { id: 'stu-pull', class: 'btn btn-secondary btn-sm', type: 'button', text: '📥 收取小老師登記', onclick: async () => {
                            try { await link(cls); const n = await pull(cls); if (!n) app.notify('沒有新的小老師登記'); render(); } catch (e) { say(e.message, 'error'); }
                        } }),
                        state.dirty.has(cls.id) ? h('span', { class: 'warn-text', text: '資料有變更，尚未發布' }) : null),
                    p?.personalHidden ? h('p', { id: 'stu-personal-hidden', class: 'warn-box', role: 'status', text: `${PERSONAL_HIDDEN}。分數、作業與小組資料已正常發布；主機更新後請再按一次「發布到學生系統」。` }) : null,
                    state.stale?.classId === cls.id ? h('div', { class: 'warn-box' },
                        h('p', { text: '學生系統上有另一台裝置發布的較新版本。如果這台的資料才是正確的，可以用這台的資料覆蓋。' }),
                        h('button', { class: 'btn btn-secondary', type: 'button', text: '以這台的資料覆蓋', onclick: () => publish(cls, { overrideVersion: state.stale.currentVersion + 1 }) })) : null,
                    h('label', { class: 'stu-check' }, h('input', { id: 'stu-auto', type: 'checkbox', checked: lsGet(LS_AUTO) === '1' || null, onchange: (e) => lsSet(LS_AUTO, e.target.checked ? '1' : '0') }),
                        ' 這台電腦：資料變更 30 秒後自動發布（只發布本次已手動發布過的班級）')),
                slipsView(),
                await accountsSection(cls),
                await joinSection(cls),
                await accessorySection({ app, api, cls, say, rerender: render }),
                await careSection(cls),
                await classSceneSection(cls),
                deleteSection(cls),
                h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-secondary', type: 'button', text: '關閉', onclick: close })),
            ]);
    };

    btn?.addEventListener('click', async () => { modal.open(); await render(); });
    const summary = classId => {
        const p = state.published.get(classId);
        if (state.status !== 'ok') return `學生系統：${state.message || '尚未連線'}；與試算表同步分開。`;
        return `學生系統發布：${p ? fmt(p.at) : '本次尚未發布／需到學生系統確認'}${state.dirty.has(classId) ? '，資料有變更，待發布' : ''}${p?.personalHidden ? `。${PERSONAL_HIDDEN}` : ''}。試算表同步不會改變發布狀態。`;
    };
    return { markDirty, api, ready, firstPull, publish, pull, pullAll, summary };
};
