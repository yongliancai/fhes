// 優化前 scoreRevisionView 的原始實作（取自 main 33a733e，只供測試逐筆比對；請勿在正式程式使用）
import { entityHash } from '../../src/core/ids.js';
const counted = e => (e.status || 'confirmed') === 'confirmed';
const revision = e => e.kind === 'score' && e.undoOf && e.correction && counted(e);
const valueOf = e => e.correction && e.undoOf ? e.correction.to : e.delta;
export const scoreRevisionStamp = e => entityHash({ ...Object.fromEntries(['id', 'classId', 'targetType', 'targetId', 'kind', 'delta', 'ts', 'date', 'confirmedAt', 'confirmedDate', 'xpv', 'correction'].map(k => [k, e[k]])), reason: e.reason || '', status: e.status || 'confirmed', redeem: !!e.redeem, xpGroup: e.xpGroup ?? null, undoOf: e.undoOf ?? null });

export const scoreRevisionView = events => {
    const byId = new Map(events.map(e => [e.id, e]));
    // Bind acknowledgements to the whole connected source chain, not just one row.
    // New descendants/changed sources must require a new preview and confirmation.
    const fingerprints = new Map(), components = new Map();
    const fingerprint = e => {
        if (fingerprints.has(e.id)) return fingerprints.get(e.id);
        const ids = new Set([e.id]); let size;
        do { size = ids.size; for (const row of events) if (row.undoOf && (ids.has(row.id) || ids.has(row.undoOf))) { ids.add(row.id); ids.add(row.undoOf); } } while (size !== ids.size);
        const hash = entityHash(events.filter(row => ids.has(row.id)).map(row => ({ id: row.id, stamp: scoreRevisionStamp(row), undone: !!row.undone, revoked: !!row.revoked })).sort((a, b) => a.id.localeCompare(b.id)));
        ids.forEach(id => { fingerprints.set(id, hash); components.set(id, ids); }); return hash;
    };
    const revisions = events.filter(revision);
    const children = new Map();
    for (const e of revisions) { if (!children.has(e.undoOf)) children.set(e.undoOf, []); children.get(e.undoOf).push(e); }
    const state = new Map(), issues = [];
    const fail = (e, reason, parent) => {
        state.set(e.id, false);
        issues.push({ id: e.id, sourceId: e.undoOf, classId: e.classId, targetType: e.targetType, targetId: e.targetId, reason, expected: e.correction?.from, to: e.correction?.to, actual: parent ? valueOf(parent) : null, fingerprint: fingerprint(e) });
        return false;
    };
    const valid = e => {
        if (state.has(e.id)) return state.get(e.id) === true;
        state.set(e.id, 'visiting');
        const parent = byId.get(e.undoOf), audit = e.correction;
        if (e.revisionResolution) {
            if (e.revisionResolution.fingerprint !== fingerprint(e)) return fail(e, '處理後來源鏈已變更，請重新核對', parent);
            state.set(e.id, false); return false;
        }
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
    for (const issue of issues) {
        const current = byId.get(issue.id);
        const prefix = safe.filter(e => components.get(issue.id)?.has(e.id) && e.kind === 'score' && counted(e) && e.classId === issue.classId && e.targetType === issue.targetType && String(e.targetId) === String(issue.targetId) && !!e.redeem === !!current.redeem);
        issue.verified = prefix.length ? prefix.reduce((sum, e) => sum + e.delta, 0) : null;
    }
    const superseded = new Set(safe.filter(revision).map(e => e.undoOf));
    const staleSources = new Set(revisions.filter(e => state.get(e.id) === false).map(e => e.undoOf));
    const legacyReversed = new Set(safe.filter(e => e.undoOf && !e.correction && counted(e)).map(e => e.undoOf));
    const xpEvents = safe.map(e => superseded.has(e.id) ? { ...e, undone: true } : staleSources.has(e.id) && !legacyReversed.has(e.id) ? { ...e, undone: false } : e);
    return { events: safe, xpEvents, issues };
};
