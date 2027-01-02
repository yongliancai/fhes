// 批次 E2：教師端「配件申請」（ADR-035）。學生在學生系統申請，老師在這裡一鍵確認、拒絕、免費給予或撤回。
// 順序（一鍵確認）：① 用這台最新的資料檢查餘額與是否已擁有 → ② 學生系統條件式同意（學生已取消或過期 → 409，什麼都不寫）
//                   → ③ 在同一筆 IndexedDB 交易內重讀資料、寫授予紀錄（記下 requestId）。③ 沒寫成（關頁、當機）→ 下次打開時對帳補寫。
// 確認一定要連線（後端要先同意）；給予與撤回只改這台的資料，下次發布學生就看得到。
import { h, fill } from './dom.js';
import { rarityById } from '../data/catalog.js';
import { accessoryById, ACCESSORIES, SLOT_NAMES } from '../data/avatar-catalog.js';
import { accountBook } from '../core/accounts.js';
import { revokeGrant } from '../core/collection.js';
import {
    confirmCheck, makeAccessoryGrant, reconcileApproved, handledRequestIds, accessoryCosts, REJECT_REASONS, rejectReasonText,
} from '../core/accessory-requests.js';

class Skip extends Error {}

/** 不碰畫面的流程（tests/accessory-flow.test.mjs 用假的 app 與真的後端測） */
export const createAccessoryFlow = ({ app, api, now = () => Date.now() }) => {
    const snapshot = (cls) => ({ c: app.S.classes.find(x => x.id === cls.id) || cls, students: app.S.students, events: app.S.events, grants: app.S.grants });
    const check = (cls, r) => {
        const f = snapshot(cls);
        return confirmCheck({ book: accountBook({ c: f.c, events: f.events, grants: f.grants }), grants: f.grants, c: f.c, studentId: r.studentId, request: r, students: f.students });
    };
    /** 寫授予：交易內重讀；這筆申請已經寫過、或已經擁有 → 不寫、不扣分（回傳 null） */
    const writeGrant = async (cls, r, { cost, source }) => {
        try {
            return await app.grantTransaction(cls.id, (fresh) => {
                if (!fresh.c || fresh.c.deleted) throw new Error('班級已變更，請重新整理頁面。');
                if (handledRequestIds(fresh.grants).has(r.id)) throw new Skip();
                const g = makeAccessoryGrant({ c: fresh.c, studentId: r.studentId, itemId: r.itemId, requestId: r.id, cost, source,
                    note: source === 'teacher' ? '老師免費給予（學生申請）' : '學生申請，老師確認', now: now() }, fresh.grants);
                if (!g) throw new Skip();
                return g;
            });
        } catch (e) { if (e instanceof Skip) return null; throw e; }
    };

    const flow = {
        check,
        /** 一鍵確認（free：餘額不夠時老師選擇免費給） → { outcome: approved|auto-rejected|blocked|gone, … } */
        async confirm(cls, r, { free = false } = {}) {
            const chk = check(cls, r);
            const gone = { outcome: 'gone', reason: '學生已經取消、申請過期，或已經處理過了' };
            if (!chk.ok && chk.autoReject) {
                try { await api.rejectAccessory(cls, r.id, chk.autoReject); } catch (e) { if (e.status === 409) return { ...gone, status: e.body?.status || null }; throw e; }
                return { outcome: 'auto-rejected', reason: chk.reason };
            }
            if (!chk.ok && !(free && chk.code === 'balance')) return { outcome: 'blocked', code: chk.code, reason: chk.reason };
            let res;
            try { res = await api.approveAccessory(cls, r.id, { charged: free ? 0 : chk.cost, free }); }
            catch (e) { if (e.status === 409) return { ...gone, status: e.body?.status || null }; throw e; }
            const grant = await writeGrant(cls, r, { cost: res.free ? 0 : res.charged ?? chk.cost, source: res.free ? 'teacher' : 'points' });
            return { outcome: 'approved', grant, replay: !!res.replay };
        },
        async reject(cls, r, reason) { await api.rejectAccessory(cls, r.id, reason); return { outcome: 'rejected' }; },
        /** 對帳：後端已同意、這台還沒有授予 → 補寫（冪等）。回傳補寫的件數 */
        async reconcile(cls, requests) {
            const f = snapshot(cls);
            let n = 0;
            for (const x of reconcileApproved({ requests, grants: f.grants, c: f.c })) if (await writeGrant(cls, x.request, { cost: x.cost, source: x.source })) n++;
            return n;
        },
        /** 已經擁有、配件下架 → 自動拒絕（不扣分）。回傳處理的件數 */
        async autoReject(cls, requests) {
            let n = 0;
            for (const r of requests.filter(x => x.status === 'pending')) {
                const chk = check(cls, r);
                if (!chk.ok && chk.autoReject) { try { await api.rejectAccessory(cls, r.id, chk.autoReject); n++; } catch (e) { if (e.status !== 409) throw e; } }
            }
            return n;
        },
        /** 全部確認：一筆一筆來（每筆都重新檢查餘額）；餘額不夠的留給老師決定 */
        async confirmAll(cls, requests) {
            const out = { approved: 0, skipped: 0, gone: 0 };
            for (const r of requests.filter(x => x.status === 'pending')) {
                const res = await flow.confirm(cls, r);
                if (res.outcome === 'approved') out.approved++; else if (res.outcome === 'gone') out.gone++; else out.skipped++;
            }
            return out;
        },
        /** 老師直接免費給（不用申請） */
        async give(cls, studentId, itemId, note) {
            if (!String(note || '').trim()) throw new Error('請填寫原因');
            return app.grantTransaction(cls.id, (fresh) => {
                if (!fresh.students.some(s => String(s.id) === String(studentId) && s.classId === cls.id && !s.removed)) throw new Error('這位學生不在名單上了');
                const g = makeAccessoryGrant({ c: fresh.c, studentId, itemId, source: 'teacher', note: String(note).trim(), now: now() }, fresh.grants);
                if (!g) throw new Error('已經有這個配件了');
                return g;
            });
        },
        /** 撤回（誤發）：必填原因、保留紀錄、退回點數 */
        async revoke(cls, grant, note) {
            return app.grantTransaction(cls.id, (fresh) => {
                const cur = fresh.grants.find(x => x.id === grant.id);
                if (!cur || cur.revoked) throw new Error('這個配件已經撤回了，請重新整理頁面。');
                return revokeGrant(cur, note, now());
            });
        },
    };
    return flow;
};

const itemText = (id) => { const a = accessoryById.get(id); return a ? `${rarityById.get(a.rarity)?.icon || ''} ${a.name}` : `（已下架）${id}`; };

/** 學生系統視窗裡的「配件申請」區塊 */
export const accessorySection = async ({ app, api, cls, say, rerender }) => {
    const flow = createAccessoryFlow({ app, api });
    const box = h('div', { class: 'stu-accessory', id: 'stu-accessory' });
    const run = async (fn) => { try { await fn(); } catch (e) { say(e.message || '操作失敗', 'error'); } rerender(); };
    try {
        let { requests } = await api.listAccessoryRequests(cls);
        const fixed = await flow.reconcile(cls, requests);
        const auto = await flow.autoReject(cls, requests);
        if (auto) ({ requests } = await api.listAccessoryRequests(cls));
        if (fixed || auto) app.notify(`配件申請：${fixed ? `補記 ${fixed} 件已同意的配件` : ''}${fixed && auto ? '、' : ''}${auto ? `自動拒絕 ${auto} 筆（已擁有或已下架）` : ''}`);
        const pending = requests.filter(r => r.status === 'pending');
        const students = app.studentsOf(cls.id);
        const byId = new Map(students.map(s => [String(s.id), s]));
        const costs = accessoryCosts(app.S.classes.find(x => x.id === cls.id) || cls);
        const book = accountBook({ c: cls, events: app.S.events, grants: app.S.grants });
        const who = (sid) => { const s = byId.get(String(sid)); return s ? `${s.seat ?? ''} 號 ${s.name}` : '（已不在名單）'; };
        const rows = pending.map(r => {
            const chk = flow.check(cls, r);
            const reason = h('select', { class: 'stu-select', 'aria-label': `拒絕 ${who(r.studentId)} 的原因` }, REJECT_REASONS.filter(x => !x.auto).map(x => h('option', { value: x.id, text: x.text })));
            const cur = costs[accessoryById.get(r.itemId)?.rarity];
            return h('tr', { dataset: { request: r.id } },
                h('td', { class: 'left', text: who(r.studentId) }),
                h('td', { class: 'left', text: itemText(r.itemId) }),
                h('td', { text: cur != null && cur !== r.price ? `${r.price} → ${Math.min(cur, r.price)}` : String(r.price) }),
                h('td', { text: String(book.collection(r.studentId).available) }),
                h('td', { class: chk.ok ? '' : 'warn-text', text: chk.ok ? '可以確認' : chk.reason }),
                h('td', {},
                    chk.ok ? h('button', { class: 'btn btn-primary btn-sm', type: 'button', text: `✔ 確認（扣 ${chk.cost}）`, dataset: { action: 'approve' }, onclick: () => run(async () => {
                        const res = await flow.confirm(cls, r);
                        app.notify(res.outcome === 'approved' ? `已確認：${who(r.studentId)} 得到 ${itemText(r.itemId)}` : res.reason, 5000);
                    }) }) : null,
                    chk.code === 'balance' ? h('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: '🎁 免費給', dataset: { action: 'free' }, onclick: () => run(async () => {
                        if (!confirm(`不扣分，直接把 ${itemText(r.itemId)} 給 ${who(r.studentId)}？`)) return;
                        const res = await flow.confirm(cls, r, { free: true });
                        app.notify(res.outcome === 'approved' ? '已免費給予' : res.reason, 5000);
                    }) }) : null,
                    reason,
                    h('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: '拒絕', dataset: { action: 'reject' }, onclick: () => run(async () => {
                        try { await flow.reject(cls, r, reason.value); app.notify(`已拒絕（${rejectReasonText(reason.value)}）`); }
                        catch (e) { if (e.status === 409) app.notify('學生已經取消或申請過期了'); else throw e; }
                    }) })));
        });
        const okCount = pending.filter(r => flow.check(cls, r).ok).length;
        // 給予與撤回
        const owned = students.map(s => ({ s, grants: app.S.grants.filter(g => g.classId === cls.id && g.ownerType === 'student' && String(g.ownerId) === String(s.id) && !g.revoked && accessoryById.has(g.itemId)) })).filter(x => x.grants.length);
        const giveWho = h('select', { id: 'acc-give-student', class: 'stu-select', 'aria-label': '給哪位學生' }, students.map(s => h('option', { value: String(s.id), text: `${s.seat ?? ''} 號 ${s.name}` })));
        const giveWhat = h('select', { id: 'acc-give-item', class: 'stu-select', 'aria-label': '哪個配件' }, ACCESSORIES.map(a => h('option', { value: a.id, text: `${SLOT_NAMES[a.slot]}・${itemText(a.id)}` })));
        fill(box,
            h('div', { class: 'stu-row' },
                h('strong', { text: `🎒 配件申請（待確認 ${pending.length}）` }),
                okCount > 1 ? h('button', { id: 'acc-approve-all', class: 'btn btn-primary btn-sm', type: 'button', text: `全部確認（${okCount} 筆）`, onclick: () => run(async () => {
                    if (!confirm(`確認 ${okCount} 筆配件申請？每筆都會從學生的收藏帳戶扣分。`)) return;
                    const o = await flow.confirmAll(cls, pending);
                    app.notify(`已確認 ${o.approved} 筆${o.skipped ? `，${o.skipped} 筆要個別處理` : ''}${o.gone ? `，${o.gone} 筆學生已取消或過期` : ''}`, 6000);
                }) }) : null),
            h('p', { class: 'muted small', text: '學生在學生系統申請配件，確認後才從「收藏帳戶」扣分（和動物收藏共用，不影響禮物帳戶）。價格改低會用低的價格；已經擁有的自動拒絕、不扣分；14 天沒處理自動過期。確認需要連線。' }),
            rows.length ? h('table', { class: 'stu-table stu-acc-requests' },
                h('thead', {}, h('tr', {}, h('th', { text: '學生' }), h('th', { text: '配件' }), h('th', { text: '分數' }), h('th', { text: '收藏帳戶' }), h('th', { text: '檢查' }), h('th', { text: '操作' }))),
                h('tbody', {}, rows)) : h('p', { class: 'muted small', text: '目前沒有待確認的配件申請。' }),
            h('details', { class: 'stu-acc-manage' }, h('summary', { text: '給予或撤回配件' }),
                h('div', { class: 'stu-row' }, giveWho, giveWhat, h('button', { id: 'acc-give', class: 'btn btn-secondary btn-sm', type: 'button', text: '🎁 免費給予', onclick: () => run(async () => {
                    const note = prompt('老師直接給予（不扣收藏帳戶的分數）。請填寫原因：', '');
                    if (note == null) return;
                    await flow.give(cls, giveWho.value, giveWhat.value, note);
                    app.notify('已給予');
                }) })),
                owned.length ? h('ul', { class: 'stu-acc-owned' }, owned.map(({ s, grants }) => h('li', {}, `${s.seat ?? ''} 號 ${s.name}：`,
                    grants.map(g => h('span', { class: 'stu-acc-chip', dataset: { grant: g.id } }, `${itemText(g.itemId)}${g.source === 'points' ? `（${g.cost} 分）` : '（免費）'} `,
                        h('button', { class: 'btn btn-secondary btn-sm', type: 'button', text: '撤回', dataset: { action: 'revoke' }, onclick: () => run(async () => {
                            const note = prompt('撤回這個配件（只用於「誤發」；點數會退回，紀錄保留）。請填寫原因：', '');
                            if (note == null) return;
                            await flow.revoke(cls, g, note);
                            app.notify('已撤回，點數已退回');
                        }) })))))) : h('p', { class: 'muted small', text: '還沒有學生擁有配件。' })));
    } catch (e) { fill(box, h('p', { class: 'muted', text: e.status === 404 ? '學生系統主機尚未更新，還不能收配件申請。' : (e.message || '讀取配件申請失敗') })); }
    return box;
};

