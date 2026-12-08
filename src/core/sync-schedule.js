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
