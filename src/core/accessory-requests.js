// 批次 E2：配件的價格、學生申請、老師一鍵確認、給予與撤回（ADR-035；主人 2027-01-02 決定 D1、D2，Chief 預設 C1、C2）。
// 純函式：教師端（瀏覽器）與學生系統後端（Node）共用同一份規則。
//
// 不變量：
//  - 配件價格與動物分開存：班級設定 collection.personal.accessoryCosts（預設 10/20/35/60）；沒設定過不改寫班級資料。
//  - 配件和個人動物收藏共用「收藏帳戶」（批次 D，ADR-033）：授予紀錄一樣寫在 grants、source:'points'、cost 在確認當下凍結。
//  - 學生只能「申請」；扣分一定由老師在教師端確認才發生（教師端資料才是正本）。後端只保存申請，不計算、不修改分數。
//  - 申請時先保留點數：可用＝收藏帳戶餘額 − 自己待確認申請的價格 −（老師已同意、還沒發布到學生系統的價格）。
//  - 確認時的價格＝min(申請時的價格, 現在的價格)：老師改價不會讓學生多付。
//  - 已經擁有 → 自動拒絕、不扣分；配件已下架（目錄沒有）→ 自動拒絕。
//  - 撤回（誤發）沿用 revokeGrant：必填原因、保留紀錄、退回點數；撤回後可以重新申請。
//  - 同一筆申請只會變成一件授予：授予紀錄記下 requestId（重新啟用時舊的移到 pastRequestIds），對帳時據此判斷。
import { DEFAULT_COSTS, makeGrant, grantId, activeGrants } from './collection.js';
import { accessoryById, isAccessoryId, ACCESSORIES } from '../data/avatar-catalog.js';

export const ACCESSORY_LIMITS = Object.freeze({
    pendingPerStudent: 3,       // Chief 預設 C2：每人最多 3 筆待確認
    expireDays: 14,             // Chief 預設 C1：14 天沒處理自動過期
    perMinute: 5,               // 每人每分鐘最多送出 5 筆（含之後取消的）
    perDay: 30,                 // 每人每天最多 30 筆（資料列不會被灌爆）
    recentDays: 30,             // 學生與老師看得到最近 30 天處理過的申請
    maxPrice: 500,
});
export const REQUEST_STATUSES = Object.freeze(['pending', 'approved', 'rejected', 'cancelled', 'expired']);
/** 老師拒絕時從選單挑原因（學生看得到文字） */
export const REJECT_REASONS = Object.freeze([
    Object.freeze({ id: 'balance', text: '餘額不足' }),
    Object.freeze({ id: 'owned', text: '已擁有' }),
    Object.freeze({ id: 'teacher', text: '老師另有安排' }),
    Object.freeze({ id: 'other', text: '其他' }),
    Object.freeze({ id: 'removed', text: '配件已下架', auto: true }),
]);
export const rejectReasonText = (id) => REJECT_REASONS.find(r => r.id === id)?.text || '';

/** 配件價格（各稀有度的收藏帳戶分數）；與 personalCosts（動物）分開 */
export const accessoryCosts = (c) => ({ ...DEFAULT_COSTS, ...(c?.collection?.personal?.accessoryCosts || {}) });
export const accessoryPrice = (c, itemId) => { const a = accessoryById.get(itemId); return a ? accessoryCosts(c)[a.rarity] : null; };
export const validCosts = (costs) => !!costs && typeof costs === 'object' && !Array.isArray(costs)
    && Object.keys(costs).length === 4 && Object.keys(DEFAULT_COSTS).every(k => Number.isInteger(costs[k]) && costs[k] >= 1 && costs[k] <= ACCESSORY_LIMITS.maxPrice);

/** 某學生目前擁有的配件 ID（有效的授予，不分來源） */
export const ownedAccessories = (grants, classId, studentId) =>
    activeGrants(grants, classId, 'student', studentId).filter(g => isAccessoryId(g.itemId)).map(g => g.itemId);

/** 已經處理過（寫成授予）的申請 ID：含撤回的、含重新啟用前的 */
export const handledRequestIds = (grants) => {
    const s = new Set();
    for (const g of grants) { if (g.requestId) s.add(g.requestId); for (const id of g.pastRequestIds || []) s.add(id); }
    return s;
};

/**
 * 學生能不能申請？（後端用最新的投影與自己的申請判斷；學生頁也用同一份規則先提示）
 * @param {{ balance:number|null, owned:string[], costs:object, requests:{itemId,price,status,counted?:boolean}[], itemId:string }} p
 *   requests：這位學生還占用點數的申請（pending，以及已同意但還沒發布的 approved，counted:true）
 * @returns {{ ok:boolean, code?:string, reason?:string, price?:number, available?:number }}
 */
export const canRequest = ({ balance, owned, costs, requests, itemId }) => {
    const item = accessoryById.get(itemId);
    if (!item) return { ok: false, code: 'unknown_item', reason: '找不到這個配件' };
    if (!Number.isInteger(balance) || !validCosts(costs)) return { ok: false, code: 'not_published', reason: '老師還沒有發布收藏帳戶' };
    const price = costs[item.rarity];
    if (owned.includes(itemId)) return { ok: false, code: 'owned', reason: '你已經有這個配件了', price };
    const holding = requests.filter(r => r.status === 'pending' || r.counted);
    if (holding.some(r => r.itemId === itemId)) return { ok: false, code: 'duplicate', reason: '這個配件已經在申請中了', price };
    if (requests.filter(r => r.status === 'pending').length >= ACCESSORY_LIMITS.pendingPerStudent) return { ok: false, code: 'too_many', reason: `最多同時申請 ${ACCESSORY_LIMITS.pendingPerStudent} 個，請等老師確認`, price };
    const available = balance - holding.reduce((n, r) => n + (r.price || 0), 0);
    if (available < price) return { ok: false, code: 'balance', reason: `收藏帳戶的分數不夠（還差 ${price - available} 分）`, price, available };
    return { ok: true, price, available };
};

/**
 * 老師按「確認」之前（教師端，用最新的本機資料）：要扣多少、或應該自動拒絕。
 * @returns {{ ok:true, cost:number } | { ok:false, code:'removed'|'owned'|'balance'|'gone', reason:string, autoReject?:string, cost?:number, available?:number }}
 */
export const confirmCheck = ({ book, grants, c, studentId, request, students }) => {
    if (students && !students.some(s => String(s.id) === String(studentId) && s.classId === c.id && !s.removed)) return { ok: false, code: 'gone', reason: '這位學生不在名單上了' };
    const now = accessoryPrice(c, request.itemId);
    if (now == null) return { ok: false, code: 'removed', reason: '配件已下架', autoReject: 'removed' };
    if (ownedAccessories(grants, c.id, studentId).includes(request.itemId)) return { ok: false, code: 'owned', reason: '已經擁有這個配件', autoReject: 'owned' };
    const cost = Math.min(Number.isInteger(request.price) ? request.price : now, now);
    const available = book.collection(studentId).available;
    if (available < cost) return { ok: false, code: 'balance', reason: `收藏帳戶的分數不夠（有 ${available} 分，需要 ${cost} 分）`, cost, available };
    return { ok: true, cost };
};

/**
 * 配件的授予紀錄（source：points＝扣收藏帳戶；teacher＝老師免費給）。已經擁有 → null。
 * 重新啟用曾撤回的同一件時，舊的 requestId 留在 pastRequestIds（對帳不會重複授予）。
 */
export const makeAccessoryGrant = ({ c, studentId, itemId, requestId = null, cost = 0, source = 'points', note = '', now }, existing = []) => {
    if (!isAccessoryId(itemId)) throw new Error('不是配件');
    if (!['points', 'teacher'].includes(source)) throw new Error('不明的來源');
    const g = makeGrant({ c, ownerType: 'student', ownerId: studentId, itemId, source, cost, note, now }, existing);
    if (!g) return null;
    const old = existing.find(x => x.id === g.id);
    const past = [...new Set([...(old?.pastRequestIds || []), ...(old?.requestId ? [old.requestId] : [])])];
    return { ...g, requestId, ...(past.length ? { pastRequestIds: past } : {}) };
};

/**
 * 對帳（冪等）：後端顯示「已同意」，但這台的授予紀錄還沒有這筆申請 → 要補寫。
 * requests：後端的申請（studentId、itemId、status、charged＝老師確認時扣的分數、free＝老師免費給）。
 * 回傳 [{ request, cost, source }]；已經擁有（別的途徑給過）的略過、不扣分。
 */
export const reconcileApproved = ({ requests, grants, c }) => {
    const done = handledRequestIds(grants);
    return requests.filter(r => r.status === 'approved' && !done.has(r.id) && isAccessoryId(r.itemId))
        .filter(r => !ownedAccessories(grants, c.id, r.studentId).includes(r.itemId))
        .map(r => ({ request: r, source: r.free ? 'teacher' : 'points', cost: r.free ? 0 : Math.max(0, Number.isInteger(r.charged) ? r.charged : r.price | 0) }));
};

export { grantId, ACCESSORIES };
