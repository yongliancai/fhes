// Read-only validation/projection: an orphaned or stale correction is retained as evidence,
// but cannot silently contribute to score/XP. No event is deleted or repaired here.
import { entityHash } from './ids.js';
const counted = e => (e.status || 'confirmed') === 'confirmed';
const revision = e => e.kind === 'score' && e.undoOf && e.correction && counted(e);
const valueOf = e => e.correction && e.undoOf ? e.correction.to : e.delta;
export const scoreRevisionStamp = e => entityHash({ ...Object.fromEntries(['id', 'classId', 'targetType', 'targetId', 'kind', 'delta', 'ts', 'date', 'confirmedAt', 'confirmedDate', 'xpv', 'correction'].map(k => [k, e[k]])), reason: e.reason || '', status: e.status || 'confirmed', redeem: !!e.redeem, xpGroup: e.xpGroup ?? null, undoOf: e.undoOf ?? null });

export const scoreRevisionView = events => {
    const byId = new Map(events.map(e => [e.id, e]));
    const revisions = events.filter(revision);
    const children = new Map();
    for (const e of revisions) { if (!children.has(e.undoOf)) children.set(e.undoOf, []); children.get(e.undoOf).push(e); }
    const state = new Map(), issues = [];
    const fail = (e, reason, parent) => {
        state.set(e.id, false);
        issues.push({ id: e.id, sourceId: e.undoOf, classId: e.classId, targetType: e.targetType, targetId: e.targetId, reason, expected: e.correction?.from, actual: parent ? valueOf(parent) : null });
        return false;
    };
    const valid = e => {
        if (state.has(e.id)) return state.get(e.id) === true;
        state.set(e.id, 'visiting');
        const parent = byId.get(e.undoOf), audit = e.correction;
        if (!parent) return fail(e, '找不到來源事件', parent);
        if (state.get(parent.id) === 'visiting') return fail(e, '來源鏈形成循環', parent);
        if (revision(parent) && !valid(parent)) return fail(e, '上游更正需處理', parent);
        if (children.get(e.undoOf).length > 1) return fail(e, '同一來源有多筆更正，無法決定版本', parent);
        if (parent.kind !== 'score' || !counted(parent) || (parent.undoOf && !parent.correction) || parent.classId !== e.classId || parent.targetType !== e.targetType || String(parent.targetId) !== String(e.targetId) || !!parent.redeem !== !!e.redeem) return fail(e, '來源對象或分帳不一致', parent);
        if (![audit.from, audit.to, e.delta].every(Number.isSafeInteger) || audit.to - audit.from !== e.delta || audit.from !== valueOf(parent) || (parent.correction && parent.correction.to === 0)) return fail(e, '來源值與後續更正的改前值不一致', parent);
        if (audit.sourceHash && audit.sourceHash !== scoreRevisionStamp(parent)) return fail(e, '來源版本已被其他裝置更換', parent);
        state.set(e.id, true); return true;
    };
    revisions.forEach(valid);
    const safe = events.filter(e => state.get(e.id) !== false);
    const superseded = new Set(safe.filter(revision).map(e => e.undoOf));
    const staleSources = new Set(issues.map(i => i.sourceId));
    const legacyReversed = new Set(safe.filter(e => e.undoOf && !e.correction && counted(e)).map(e => e.undoOf));
    const xpEvents = safe.map(e => superseded.has(e.id) ? { ...e, undone: true } : staleSources.has(e.id) && !legacyReversed.has(e.id) ? { ...e, undone: false } : e);
    return { events: safe, xpEvents, issues };
};

export const assertScoreRevisions = (events, classId) => {
    const issues = scoreRevisionView(events).issues.filter(i => i.classId === classId);
    if (issues.length) throw new Error(`分數更正鏈需處理，暫停本班分數操作／發布：${issues.map(i => `${i.id} ← ${i.sourceId}（${i.reason}）`).join('；')}。事件均保留，請先恢復一致來源版本。`);
};
