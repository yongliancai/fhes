// Validation/projection never mutates history. Explicit acknowledgements return marked
// copies; stale descendants remain retained evidence and never contribute to score/XP.
import { entityHash } from './ids.js';
const counted = e => (e.status || 'confirmed') === 'confirmed';
const revision = e => e.undoOf && e.correction && e.kind === 'score' && counted(e);   // 少數事件才有 undoOf，先擋掉多數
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
    const excluded = revisions.some(e => state.get(e.id) === false);
    const safe = excluded ? events.filter(e => state.get(e.id) !== false) : events.slice();
    for (const issue of issues) {
        const current = byId.get(issue.id);
        const prefix = safe.filter(e => components.get(issue.id)?.has(e.id) && e.kind === 'score' && counted(e) && e.classId === issue.classId && e.targetType === issue.targetType && String(e.targetId) === String(issue.targetId) && !!e.redeem === !!current.redeem);
        issue.verified = prefix.length ? prefix.reduce((sum, e) => sum + e.delta, 0) : null;
    }
    const superseded = new Set(revisions.filter(e => state.get(e.id) !== false).map(e => e.undoOf));
    const staleSources = new Set(revisions.filter(e => state.get(e.id) === false).map(e => e.undoOf));
    const legacyReversed = new Set(!staleSources.size ? [] : safe.filter(e => e.undoOf && !e.correction && counted(e)).map(e => e.undoOf));
    const xpEvents = safe.map(e => superseded.has(e.id) ? { ...e, undone: true } : staleSources.has(e.id) && !legacyReversed.has(e.id) ? { ...e, undone: false } : e);
    return { events: safe, xpEvents, issues };
};

export const assertScoreRevisions = (events, classId, targets = null) => {
    const issues = scoreRevisionView(events).issues.filter(i => i.classId === classId && (!targets || targets.some(t => t.targetType === i.targetType && String(t.targetId) === String(i.targetId))));
    if (issues.length) throw new Error(`分數更正鏈需處理，暫停受影響對象操作／本班發布：${issues.map(i => `${i.id} ← ${i.sourceId}（${i.reason}）`).join('；')}。事件均保留，請從同步詳情核對處理。`);
};

export const planRevisionResolution = (events, classId) => ({ classId, issues: scoreRevisionView(events).issues.filter(i => i.classId === classId).sort((a, b) => a.id.localeCompare(b.id)) });
export const applyRevisionResolution = (events, plan, now) => {
    const current = planRevisionResolution(events, plan.classId);
    if (!current.issues.length && plan.issues.length && plan.issues.every(i => events.find(e => e.id === i.id)?.revisionResolution?.fingerprint === i.fingerprint)) return [];
    if (!plan.issues.length || entityHash(current) !== entityHash(plan)) throw new Error('更正來源或後續版本已變更，請重新開啟同步詳情核對。');
    return plan.issues.map(i => ({ ...events.find(e => e.id === i.id), revisionResolution: { fingerprint: i.fingerprint, at: now, reason: '老師確認以目前可驗證版本為準；失配後續不計入', sourceId: i.sourceId, actual: i.actual, verified: i.verified, from: i.expected, to: i.to } }));
};

export const unsettledRevisionTargets = snapshot => (snapshot.revisionPending || []).filter(t => !Object.hasOwn(t.targetType === 'student' ? snapshot.students : snapshot.groups, t.targetId));
export const completeRevisionSnapshot = (previous, current, added) => {
    const { revisionPending: _pending, ...base } = current;
    const remaining = unsettledRevisionTargets(previous).filter(t => (current.revisionPending || []).some(p => p.targetType === t.targetType && String(p.targetId) === String(t.targetId)));
    const sessionTotals = Object.fromEntries(Object.keys(current.sessionTotals).map(k => [k, { penalty: (previous.sessionTotals?.[k]?.penalty || 0) + (added.sessionTotals?.[k]?.penalty || 0), clear: (previous.sessionTotals?.[k]?.clear || 0) + (added.sessionTotals?.[k]?.clear || 0) }]));
    return { ...base, students: { ...added.students, ...previous.students }, groups: { ...added.groups, ...previous.groups }, sessionTotals, ...(remaining.length ? { revisionPending: remaining } : {}) };
};
