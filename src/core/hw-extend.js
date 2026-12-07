// v6.4 作業延長時間（純函式）。
// 規則（使用者 2026-12-03 決定）：
//   - 老師可以替某位學生的某份作業「延長」：延長期間暫停自動加愛心的計時。
//   - 延長結束後「接著原本累計的時間」繼續算，不重新開始。
//   - 延長之前已經加上的愛心不會自動收回（老師可以手動消除）。
//   - 選項：+1／+2／+3 個上課日、到指定日期（當天結束）；可以批次（勾選多位）或整份作業全班延長。
// 資料：寫成一筆不可變的作業事件 { field: 'extend', value: 延長到的時刻(ms) | null(取消), prev, reason, ... }，
// 和繳交／訂正事件放在同一個 hwEvents（同步、備份格式不變；舊版讀到會忽略這個欄位）。
// 同一格可以有多筆延長事件：每一筆從它的時間開始，取代前一筆（前一筆在這一刻結束）。
import { localDate, addDays } from './dates.js';

export const EXTEND_FIELD = 'extend';
export const EXTEND_REASONS = Object.freeze(['請假', '生病', '公假／比賽', '其他']);
export const EXTEND_DAY_OPTIONS = Object.freeze([1, 2, 3]);
/** 最長可以延長多久（避免輸入錯誤讓計時永遠停止） */
export const MAX_EXTEND_DAYS = 60;

const TZ_OFFSET_MS = 8 * 3600_000;
const dayStart = (ds) => Date.parse(`${ds}T00:00:00Z`) - TZ_OFFSET_MS;
const isSchoolDay = (ds, holidays) => { const w = new Date(`${ds}T00:00:00Z`).getUTCDay(); return w !== 0 && w !== 6 && !holidays.has(ds); };
const byTsId = (a, b) => (a.ts - b.ts) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const validUntil = (v) => Number.isFinite(v) ? v : null;

/**
 * 從 now 往後數 n 個上課日（週末、放假日跳過），回傳同一個時刻。
 * 例：週四 10:00 +2 → 下週一 10:00。
 */
export const addSchoolDays = (now, n, holidays = new Set()) => {
    const days = Math.max(1, Math.min(MAX_EXTEND_DAYS, Math.round(Number(n)) || 1));
    const today = localDate(now);
    const offset = now - dayStart(today);
    let ds = today;
    for (let i = 0; i < days; ) { ds = addDays(ds, 1); if (isSchoolDay(ds, holidays)) i++; }
    return dayStart(ds) + offset;
};
/** 「到指定日期」：延長到那一天結束（當天 23:59:59.999，台灣時間；顯示時仍是那一天） */
export const untilEndOf = (ds) => /^\d{4}-\d{2}-\d{2}$/.test(String(ds)) ? dayStart(addDays(ds, 1)) - 1 : null;

/**
 * 一格（某生×某作業）的延長區間：[{ start, end, reason, eventId }]（end 是延長到的時刻；被後來的事件取代就提早結束）
 */
export const extensionWindows = (cellEvents) => {
    const out = []; let open = null;
    for (const ev of [...cellEvents].filter(e => e.field === EXTEND_FIELD).sort(byTsId)) {
        if (open) { open.end = Math.min(open.end, ev.ts); if (open.end > open.start) out.push(open); open = null; }
        const until = validUntil(ev.value);
        if (until !== null && until > ev.ts) open = { start: ev.ts, end: until, reason: String(ev.reason || ''), eventId: ev.id };
    }
    if (open) out.push(open);
    return out;
};

/** 現在是否在延長中：回傳 { until, reason, eventId } 或 null */
export const activeExtension = (cellEvents, now) => {
    const w = extensionWindows(cellEvents).find(x => x.start <= now && now < x.end);
    return w ? { until: w.end, reason: w.reason, eventId: w.eventId } : null;
};

/** 這個班級所有格子目前的延長狀態：Map(`${assignmentId}|${studentId}` → { until, reason }) */
export const activeExtensionsByCell = (hwEvents, now) => {
    const cells = new Map();
    for (const e of hwEvents) if (e.field === EXTEND_FIELD) { const k = `${e.assignmentId}|${e.studentId}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(e); }
    const out = new Map();
    for (const [k, evs] of cells) { const a = activeExtension(evs, now); if (a) out.set(k, a); }
    return out;
};

/**
 * 產生延長（或取消延長：until = null）事件。
 * 已經是同樣的延長、或本來就沒有延長卻要取消的學生略過。
 * @returns {{ events, unchanged, batchId }}
 */
export const buildExtendEvents = ({ hwEvents, classId, assignmentId, studentIds, until, reason = '', batchId = null }, ctx) => {
    const u = until === null ? null : validUntil(until);
    if (until !== null && (u === null || u <= ctx.now)) throw new Error('延長的時間要比現在晚');
    if (u !== null && u - ctx.now > (MAX_EXTEND_DAYS + 30) * 86400_000) throw new Error(`最多只能延長約 ${MAX_EXTEND_DAYS} 個上課日`);
    const why = String(reason || '').slice(0, 40);
    const bid = batchId || (studentIds.length > 1 ? `hwext-${ctx.uid()}` : null);
    const events = []; let unchanged = 0;
    for (const sid of studentIds) {
        const cell = hwEvents.filter(e => e.classId === classId && e.assignmentId === assignmentId && String(e.studentId) === String(sid));
        const cur = activeExtension(cell, ctx.now);
        if ((u === null && !cur) || (cur && u !== null && cur.until === u && cur.reason === why)) { unchanged++; continue; }
        const prevIds = cell.filter(e => e.field === EXTEND_FIELD).sort(byTsId).slice(-1).map(e => e.id);
        events.push({ id: ctx.uid(), classId, assignmentId, studentId: sid, field: EXTEND_FIELD, value: u, prev: cur ? cur.until : null,
            prevIds, ts: ctx.now, date: ctx.date, batchId: bid, deviceId: ctx.deviceId || '', reason: u === null ? '取消延長' : why });
    }
    return { events, unchanged, batchId: bid };
};
