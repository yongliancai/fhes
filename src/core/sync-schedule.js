// Taipei is UTC+8, without daylight saving. Slot timestamps are persisted per spreadsheet/account.
const DAY = 86_400_000;
const OFFSET = 8 * 3_600_000;
export const taipeiDayStart = now => Math.floor((now + OFFSET) / DAY) * DAY - OFFSET;
export const scheduledSlots = (schedule, now) => {
    if (!schedule || !Number.isFinite(schedule.startedAt)) return [];
    const out = [];
    for (let day = taipeiDayStart(schedule.startedAt); day <= taipeiDayStart(now); day += DAY) {
        for (const hour of [7, 16]) {
            const at = day + hour * 3_600_000;
            if (at <= now && at > (schedule.completedThrough || 0)) out.push(at);
        }
    }
    return out;
};
export const nextScheduledSlot = (now, completedThrough = 0) => {
    const after = Math.max(now, completedThrough);
    const day = taipeiDayStart(after);
    return [day + 7 * 3_600_000, day + 16 * 3_600_000, day + DAY + 7 * 3_600_000].find(at => at > after);
};
export const completeScheduledSlots = (schedule, due, stats, completedAt) => {
    if (!due.length || !stats || stats.conflicts || stats.raced || stats.badRows) return schedule;
    return { ...schedule, completedThrough: Math.max(schedule.completedThrough || 0, ...due), lastCompletedAt: completedAt, lastSlots: due, source: '頁面開啟期間完成試算表同步' };
};

export const SCHEDULE_RETRY_MIN_MS = 10 * 60_000;
export const SCHEDULE_RETRY_MAX_MS = 15 * 60_000;
export const deferScheduledSync = (schedule, stats, now) => {
    const retryAttempt = Math.min(2, (schedule?.retryAttempt || 0) + 1);
    const reason = stats.conflicts ? '有未解衝突或更正鏈需處理' : stats.badRows ? '有無法讀取的資料列' : stats.raced ? '有並發變更' : '同步失敗';
    return { ...schedule, retryAttempt, lastAttemptAt: now, retryAt: now + (retryAttempt === 1 ? SCHEDULE_RETRY_MIN_MS : SCHEDULE_RETRY_MAX_MS), retryReason: reason };
};
export const scheduledRetryReady = (schedule, now) => !schedule?.retryAt || now >= schedule.retryAt;
export const scheduleText = ({ schedule, now, connected, online, format }) => {
    const due = scheduledSlots(schedule, now);
    const unavailable = [!online ? '等待網路' : '', !connected ? '需重新連線' : ''].filter(Boolean).join('、');
    if (due.length) {
        const reason = unavailable || (!scheduledRetryReady(schedule, now) ? `${schedule.retryReason}，${format(schedule.retryAt)} 後再試` : '等待同步');
        return `${due.map(format).join('、')} 待補：${reason}`;
    }
    const next = format(nextScheduledSlot(now, schedule?.completedThrough));
    return unavailable ? `預定台北 ${next}：${unavailable}才可執行（頁面須開啟）` : `下次台北 ${next}（頁面開啟期間）`;
};
