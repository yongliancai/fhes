// v6.2 作業自動愛心（純函式）。
// 規則（主人 2026-12-11 定案，取代 2026-11-26 的「一登記就開始計時」）：自動加愛心只有兩種情況，其他一律老師手動加減。
//   (a) 未繳交：作業有期限（dueDate，期限日 23:59 結束＝隔天 00:00 Asia/Taipei），期限已過且被登記「未繳交」；
//       從「期限過了」與「登記未繳交」兩者較晚的時間點起算。沒有期限的作業不會因未繳交加愛心。
//   (b) 未訂正：被登記「未訂正」後，滿一個上課日仍未消除就加第一顆（有沒有期限都一樣）。
//   - 起算後每滿 hours（預設 24）小時的上課日時間 +1 顆，不設上限。只算上課日：週六、週日與班級放假日整天不算。
//   - 之後補交或訂正：已經加的保留（老師可以手動消除），只停止繼續加。
//   - 老師電腦關著的期間，下次執行時一次補上（依時間本來就該累積的）。
//   - 功能關閉再打開（since）：之前就在等待的，從重新打開那一刻起算，不回溯關閉期間。
//   - skipBefore：在這之前就開始等待的完全不算（升級前的舊資料不追溯，BUG-028）。舊班級沒有這個欄位時＝since。
//   - 老師「延長時間」的期間不計時（src/core/hw-extend.js）；封存的作業不再加。
//   - 後來收到「更早」的登記，已加但其實不該加的愛心會被撤回（BUG-027，withdrawnHomeworkHearts）。
//   - 舊資料相容：已依舊規則加過的愛心不收回、不重算；id 規則相同，所以新規則不會再重複加同一顆。
// 每顆愛心的 id 是固定的（由開始狀態的事件 id ＋第幾顆組成）：多台裝置、重複執行都不會重複加；
// 老師撤銷或刪除後也不會再自動加回來（呼叫端用所有既有事件 id 判斷）。
import { localDate, addDays } from './dates.js';
import { SUBMISSION, CORRECTION, simpleOf, DEFAULT_HW_AUTO_HEART } from './homework.js';
import { extensionWindows } from './hw-extend.js';

const TZ_OFFSET_MS = 8 * 3600_000;                     // 台灣沒有日光節約時間
export const MAX_DAYS_SCANNED = 800;
const dayStart = (ds) => Date.parse(`${ds}T00:00:00Z`) - TZ_OFFSET_MS;
const weekday = (ds) => new Date(`${ds}T00:00:00Z`).getUTCDay();
export const isSchoolDay = (ds, holidays = new Set()) => { const w = weekday(ds); return w !== 0 && w !== 6 && !holidays.has(ds); };

/** 設定補值與範圍檢查 */
export const autoHeartConfig = (cls) => {
    const c = { ...DEFAULT_HW_AUTO_HEART, ...(cls?.hwAutoHeart || {}) };
    const hours = Number(c.hours);
    return {
        enabled: !!c.enabled,
        hours: Number.isFinite(hours) ? Math.min(168, Math.max(1, Math.round(hours))) : 24,
        holidays: new Set((Array.isArray(c.holidays) ? c.holidays : []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))),
        since: Number.isFinite(c.since) ? c.since : null,
        // 舊班級（2026-12-11 之前）沒有 skipBefore：維持「since 之前開始的等待不算」
        skipBefore: Number.isFinite(c.skipBefore) ? c.skipBefore : (Number.isFinite(c.since) ? c.since : null),
    };
};

/** [s, e) 扣掉暫停區間後剩下的片段（pauses 依開始時間排序） */
const minusPauses = (s, e, pauses) => {
    let segs = [[s, e]];
    for (const p of pauses) {
        if (p.end <= s || p.start >= e) continue;
        segs = segs.flatMap(([a, b]) => (p.end <= a || p.start >= b) ? [[a, b]] : [[a, Math.min(b, p.start)], [Math.max(a, p.end), b]].filter(([x, y]) => y > x));
    }
    return segs;
};

/**
 * 從 from 到 upto，每累計 periodMs 的「上課日時間」產生一個時刻。
 * pauses：[{ start, end }] 延長（暫停）區間，這段時間不計時。
 * 回傳時刻陣列（第 1 顆、第 2 顆…）
 */
export const accrualTimes = (from, upto, periodMs, holidays = new Set(), pauses = []) => {
    const ps = [...pauses].filter(p => p.end > p.start).sort((a, b) => a.start - b.start);
    const out = [];
    if (!(upto > from) || !(periodMs > 0)) return out;
    let acc = 0; let ds = localDate(from);
    for (let i = 0; i < MAX_DAYS_SCANNED; i++) {
        const next = addDays(ds, 1);
        const s = Math.max(from, dayStart(ds)); const e = Math.min(upto, dayStart(next));
        if (s >= upto) break;
        if (e > s && isSchoolDay(ds, holidays)) {
            for (const [ss, se] of minusPauses(s, e, ps)) {
                let t = ss;
                while (acc + (se - t) >= periodMs) { t += periodMs - acc; acc = 0; out.push(t); }
                acc += se - t;
            }
        }
        ds = next;
    }
    return out;
};

const byTsId = (a, b) => (a.ts - b.ts) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const PENDING = new Set(['missing', 'needs']);

/**
 * 一格（某生×某作業）的「待處理」區間：[{ state: 'missing'|'needs', start, end, startId }]。
 * 重算規則與 projectRecords 相同（不合法的事件略過）。end = null 表示到現在仍未處理。
 */
export const pendingIntervals = (cellEvents) => {
    const out = []; let sub = 'unchecked'; let cor = null; let open = null;
    for (const ev of [...cellEvents].sort(byTsId)) {
        if (ev.field === 'submission') {
            if (!(ev.value in SUBMISSION)) continue;
            const before = sub; sub = ev.value;
            if (sub === 'submitted' && before !== 'submitted') cor = 'ungraded';
            else if (sub !== 'submitted') cor = null;
        } else if (ev.field === 'correction') {
            if (sub !== 'submitted' || !(ev.value in CORRECTION)) continue;
            cor = ev.value;
        } else continue;
        const st = simpleOf(sub, cor);
        if (open && open.state !== st) { open.end = ev.ts; out.push(open); open = null; }
        if (!open && PENDING.has(st)) open = { state: st, start: ev.ts, end: null, startId: ev.id };
    }
    if (open) out.push(open);
    return out;
};

/** epoch：功能重新打開的時間（等待被 since 截斷時才有），避免和關閉前的愛心同號 */
export const heartId = (startEventId, n, epoch = null) => `hwheart|${startEventId}${epoch === null ? '' : `@${epoch}`}|${n}`;

/** 期限日結束的時刻（隔天 00:00 Asia/Taipei）；沒有或格式不對 → null */
export const dueEndOf = (dueDate) => (typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dayStart(addDays(dueDate, 1)) : null);

/** 依新規則，一段等待從什麼時候開始累計；不會自動加 → null */
export const accrualStart = (iv, dueDate) => {
    if (iv.state === 'needs') return iv.start;
    if (iv.state !== 'missing') return null;
    const dueEnd = dueEndOf(dueDate);
    return dueEnd === null ? null : Math.max(iv.start, dueEnd);
};

/**
 * 計算現在應該存在、但還沒建立的自動愛心。
 * @param {{ cls, hwEvents, assignments, studentIds: Iterable<string>, existingIds: Set<string>, now: number }} p
 * @returns {Array<{ id, assignmentId, studentId, state, accruedAt, n }>}
 */
export const dueHomeworkHearts = ({ cls, hwEvents, assignments, studentIds, existingIds, now }) => {
    const cfg = autoHeartConfig(cls);
    if (!cfg.enabled || cfg.since === null) return [];
    const period = cfg.hours * 3600_000;
    const live = new Map(assignments.filter(a => a.classId === cls.id && !a.archived).map(a => [a.id, a]));
    const sids = new Set([...studentIds].map(String));
    const cells = new Map();
    for (const e of hwEvents) {
        if (e.classId !== cls.id || !live.has(e.assignmentId) || !sids.has(String(e.studentId))) continue;
        const k = `${e.assignmentId}|${e.studentId}`;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(e);
    }
    const out = [];
    for (const evs of cells.values()) {
        const { assignmentId, studentId } = evs[0];
        const pauses = extensionWindows(evs);
        const { dueDate } = live.get(assignmentId);
        for (const iv of pendingIntervals(evs)) {
            if (cfg.skipBefore !== null && iv.start < cfg.skipBefore) continue;
            const ruleStart = accrualStart(iv, dueDate);
            if (ruleStart === null) continue;
            const from = Math.max(ruleStart, cfg.since);
            const epoch = ruleStart < cfg.since ? cfg.since : null;
            const to = Math.min(iv.end ?? now, now);
            accrualTimes(from, to, period, cfg.holidays, pauses).forEach((t, i) => {
                const id = heartId(iv.startId, i + 1, epoch);
                if (!existingIds.has(id)) out.push({ id, assignmentId, studentId: String(studentId), state: iv.state, accruedAt: t, n: i + 1 });
            });
        }
    }
    return out.sort((a, b) => a.accruedAt - b.accruedAt || (a.id < b.id ? -1 : 1));
};

/** 由自動愛心 id 取回「開始等待的事件 id」與第幾顆 */
export const parseHeartId = (id) => {
    const m = /^hwheart\|(.+)\|(\d+)$/.exec(String(id)); if (!m) return null;
    const e = /^(.+)@(\d+)$/.exec(m[1]);
    return e ? { startId: e[1], n: Number(m[2]), epoch: Number(e[2]) } : { startId: m[1], n: Number(m[2]), epoch: null };
};

/**
 * 已經建立、但依現在的事件來看不該存在的自動愛心（BUG-027）：
 * 等待其實在愛心時刻之前就結束了（較晚才收到的較早登記／另一台裝置的同步），或開始等待的事件已不再開始一段等待。
 * 老師已經撤銷（undone）或已撤回過的不再處理。
 * @param {{ cls, hwEvents, autoHearts: Array<{ id, accruedAt, undone? }>, now: number }} p
 */
export const withdrawnHomeworkHearts = ({ cls, hwEvents, autoHearts, now }) => {
    const cells = new Map();
    for (const e of hwEvents) if (e.classId === cls.id) { const k = `${e.assignmentId}|${e.studentId}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(e); }
    const intervals = new Map(); void now;
    const byEvent = new Map(hwEvents.filter(e => e.classId === cls.id).map(e => [e.id, e]));
    const out = [];
    for (const h of autoHearts) {
        if (h.undone || h.revoked || !Number.isFinite(h.accruedAt)) continue;
        const p = parseHeartId(h.id); if (!p) continue;
        const start = byEvent.get(p.startId); if (!start) continue;          // 事件還沒同步到這台：不判斷
        const k = `${start.assignmentId}|${start.studentId}`;
        if (!intervals.has(k)) intervals.set(k, pendingIntervals(cells.get(k) || []));
        const iv = intervals.get(k).find(x => x.startId === p.startId);
        // 只看「等待是否在這顆愛心的時刻之前就結束了」；之後改了時數設定，已經加的不會因此被撤回
        if (!iv || (iv.end !== null && iv.end <= h.accruedAt)) out.push(h);
    }
    return out;
};

export const HEART_REASONS = Object.freeze({ missing: '未繳交', needs: '未訂正' });

/**
 * 已經加上、仍然有效的作業自動愛心（沒有被撤銷或撤回），附上是哪份作業、哪種原因。
 * 教師統計的「作業愛心」欄與學生投影共用。fromDate（YYYY-MM-DD，含）之前的不列。
 * @returns {Array<{ id, studentId, assignmentId: string|null, reason: 'missing'|'needs', date, accruedAt, n }>}（新到舊）
 */
export const homeworkHeartItems = ({ classId, events, hwEvents, fromDate = null }) => {
    const byEvent = new Map((hwEvents || []).filter(e => e.classId === classId).map(e => [e.id, e]));
    const out = [];
    for (const e of events || []) {
        if (e.classId !== classId || e.source !== 'hw-auto' || e.kind !== 'heart' || !(e.delta > 0) || e.undone || e.revoked || e.undoOf) continue;
        if (fromDate && !(String(e.date || '') >= fromDate)) continue;
        const p = parseHeartId(e.id); if (!p) continue;
        const start = byEvent.get(p.startId);
        // 開始等待的事件：繳交狀態 → 未繳交；訂正狀態 → 未訂正。還沒同步到時用原因文字判斷
        const reason = start ? (start.field === 'correction' ? 'needs' : 'missing') : (String(e.reason || '').includes('未訂正') ? 'needs' : 'missing');
        out.push({ id: e.id, studentId: String(e.targetId), assignmentId: start ? String(start.assignmentId) : null, reason, date: e.date || null, accruedAt: Number.isFinite(e.accruedAt) ? e.accruedAt : e.ts, n: p.n });
    }
    return out.sort((a, b) => (b.accruedAt - a.accruedAt) || (a.id < b.id ? -1 : 1));
};
