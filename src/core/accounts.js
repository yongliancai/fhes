// 個人的兩個帳戶（批次 D，ADR-032；主人 2026-12-11 定案）：學生每得 1 分，禮物帳戶與收藏帳戶各加 1 分，各花各的。
//
//  - 餘額不儲存，每次由紀錄推算：
//      禮物帳戶＝可用分數（computeTotals 的 score，規則不變；兌換禮物只扣這裡）
//      收藏帳戶＝得到的分數（不含禮物兌換）− 該生所有有效的 source:'points' 收藏花費
//  - 老師扣分不是「花掉」：兩個帳戶都扣。可以扣到負數；負數時不能再換，已收藏的不收回。
//  - 花費不看收藏物種類：之後的配件（批次 E）存同一張 grants 表、同樣用 source:'points'，就自動共用收藏帳戶。
//  - 起算日（since）：null＝以前的分數全部算；有值＝只算這個時刻以後得到的分數。
//    更正與撤銷跟著「原始那一筆」判斷，起算日以前的分數事後更正，不會跑進收藏帳戶。
import { computeTotals, effTs, isCounted } from './score.js';
import { scoreRevisionView } from './score-revisions.js';
import { xpEntriesOfEvent } from './xp.js';

/** 全站預設起算日：null＝全部算；要改成「從啟用日起算」時填該日 00:00（Asia/Taipei）的時間戳。寫死在程式裡，各裝置結果才會一致 */
export const PERSONAL_SINCE_DEFAULT = null;

/** 某班的起算日：班級設定 collection.personal.since（數字或 null）優先，沒設定用全站預設 */
export const personalSince = (c, fallback = PERSONAL_SINCE_DEFAULT) => {
    const v = c?.collection?.personal?.since;
    if (v === null || Number.isFinite(v)) return v;
    return Number.isFinite(fallback) ? fallback : null;
};

/**
 * 一個班級的帳本（只讀；資料變了就重新建立）。
 * @param {{ c, events, grants, since?: number|null }} p since 不給時依班級設定
 */
export const accountBook = ({ c, events, grants, since = personalSince(c) }) => {
    const mine = events.filter(e => e.classId === c.id && e.targetType === 'student');
    const view = scoreRevisionView(mine);
    const { totals } = computeTotals(mine);
    const byId = new Map(mine.map(e => [e.id, e]));
    const originTs = (e) => {
        const seen = new Set();
        let x = e;
        while (x.undoOf && byId.has(x.undoOf) && !seen.has(x.id)) { seen.add(x.id); x = byId.get(x.undoOf); }
        return effTs(x);
    };
    const add = (m, k, n) => m.set(k, (m.get(k) || 0) + n);
    const earned = new Map();
    for (const e of view.events) {
        if (e.kind !== 'score' || e.redeem || !isCounted(e)) continue;
        if (since !== null && originTs(e) < since) continue;
        add(earned, String(e.targetId), e.delta);
    }
    const spent = new Map();
    for (const g of grants) {
        if (g.classId === c.id && g.ownerType === 'student' && g.source === 'points' && !g.revoked) add(spent, String(g.ownerId), g.cost || 0);
    }
    let gains = null;     // 成長用：每位學生得到的正分（時間、分數）；多數畫面用不到，需要時才算
    const gainsOf = (id) => {
        if (!gains) {
            gains = new Map();
            for (const e of view.xpEvents) for (const x of xpEntriesOfEvent(e)) {
                if (x.scope !== 'class') continue;
                const k = String(e.targetId); if (!gains.has(k)) gains.set(k, []);
                gains.get(k).push(x);
            }
        }
        return gains.get(String(id)) || [];
    };
    const gift = (id) => totals.get(id)?.score ?? totals.get(String(id))?.score ?? 0;
    const collection = (id) => {
        const e = earned.get(String(id)) || 0; const s = spent.get(String(id)) || 0;
        return { earned: e, spent: s, available: e - s };
    };
    return {
        since, gift, collection,
        /** 某時刻之後得到的正分（個人收藏的成長） */
        gainedSince: (id, ts) => gainsOf(id).reduce((n, x) => n + (x.ts >= ts ? x.delta : 0), 0),
        /** 全班兩個帳戶各自的餘額合計（之後的全班紀念物用；分開提供，不混在一起） */
        classTotals: (studentIds) => [...studentIds].reduce((t, id) => ({ gift: t.gift + gift(id), collection: t.collection + collection(id).available }), { gift: 0, collection: 0 }),
    };
};
