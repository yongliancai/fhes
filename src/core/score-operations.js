// Teacher score operations. Original events stay intact; undoOf entries compensate them.
import { isCounted, computeTotals, effTs } from './score.js';
import { entityHash } from './ids.js';
import { scoreRevisionStamp, assertScoreRevisions } from './score-revisions.js';

export const scoreValue = e => e.correction && e.undoOf ? e.correction.to : e.delta;
export const scoreChild = (e, events) => e ? (Array.isArray(events) ? events : []).find(x => x.undoOf === e.id || x.id === `fix|${e.id}`) : undefined;
export const OCCUPIED_SCORE_MESSAGE = '這筆已有後續更正（含失配或已處理紀錄），不能改寫或整批復原；原 ID、數值與處理記號均保留。如需調整，請新增獨立加扣分並註明原因。';
// Candidates deliberately include occupied sources so a batch rejects atomically.
export const scoreCandidate = e => !!e && e.kind === 'score' && isCounted(e) && !e.undone && !e.revoked && !e.revisionResolution && (!e.undoOf || !!e.correction) && scoreValue(e) !== 0 && (e.recordedBy || 'teacher') === 'teacher' && !String(e.source || '').startsWith('hw-auto') && e.batchId !== 'migrate-v4';
export const editableScore = (e, events) => scoreCandidate(e) && Array.isArray(events) && !scoreChild(e, events);
export const assertNewScoreEvents = (events, added) => {
    const ids = new Set(events.map(e => e.id));
    for (const e of added) { if (ids.has(e.id)) throw new Error('新增紀錄 ID 已存在，整批已取消；不會覆寫任何原事件，請重新核對歷史。'); ids.add(e.id); }
};
export const scoreTargets = (cls, students, scope, targetId) => {
    if (!cls || cls.deleted) throw new Error('班級已變更，請重新選擇。');
    const personal = ['student', 'allStudents'].includes(scope);
    if (!personal && !['group', 'allGroups'].includes(scope)) throw new Error('請選擇操作範圍。');
    const ids = personal ? students.filter(s => s.classId === cls.id && !s.removed).map(s => String(s.id)).sort() : Array.from({ length: cls.groupCount || 4 }, (_, i) => String(i + 1));
    const chosen = scope.startsWith('all') ? ids : ids.filter(id => id === String(targetId));
    if (!chosen.length) throw new Error('沒有可操作的對象，請先建立學生或小隊。');
    return chosen.map(id => ({ targetType: personal ? 'student' : 'group', targetId: id }));
};
export const planScoreBatch = ({ cls, students, events, scope, targetId, amount, direction, reason = '' }) => {
    if (!Number.isSafeInteger(amount) || amount <= 0 || ![1, -1].includes(direction)) throw new Error('固定量請輸入安全範圍內的正整數。');
    const targets = scoreTargets(cls, students, scope, targetId);
    assertScoreRevisions(events, cls.id, targets);
    if (!Number.isSafeInteger(amount * targets.length)) throw new Error('總影響超出安全整數範圍。');
    const { totals, groupTotals } = computeTotals(events);
    const rows = targets.map(t => {
        const before = t.targetType === 'student' ? totals.get(t.targetId)?.score || 0 : groupTotals.get(`${cls.id}|${t.targetId}`) || 0;
        const delta = amount * direction;
        if (!Number.isSafeInteger(before + delta)) throw new Error('結果超出安全整數範圍。');
        const st = students.find(s => String(s.id) === t.targetId);
        return { ...t, before, after: before + delta, delta, xpGroup: t.targetType === 'student' ? st?.group ?? null : null, label: t.targetType === 'student' ? `${st?.seat ?? ''}號 ${st?.name || ''}` : `第 ${t.targetId} 小隊` };
    });
    const sorted = list => [...list].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    return { classId: cls.id, scope, targetId, amount, direction, reason: reason.trim(), rows, fingerprint: entityHash({ cls, students: sorted(students.filter(s => s.classId === cls.id)), events: sorted(events.filter(e => e.classId === cls.id)) }) };
};
export const batchEvents = (plan, { uid, now, date, session, xpv = 1 }) => {
    const batchId = uid();
    return plan.rows.map(r => ({ id: uid(), classId: plan.classId, targetType: r.targetType, targetId: r.targetId, kind: 'score', delta: r.delta, reason: plan.reason, batchId, ts: now, date, session, status: 'confirmed', recordedBy: 'teacher', undone: false, undoOf: null, redeem: false, xpv, xpGroup: r.xpGroup }));
};
export const reviseScoreEvent = (event, { delta = null, reason, now, date, session }, events = [event]) => {
    if (scoreChild(event, events)) throw new Error(OCCUPIED_SCORE_MESSAGE);
    if (!editableScore(event, events)) throw new Error('此紀錄已處理或不允許更正，請重新查看歷史。');
    if (!reason?.trim()) throw new Error('請填寫更正或撤銷原因。');
    if (delta !== null && (!Number.isSafeInteger(delta) || delta === 0)) throw new Error('更正分數請輸入不為零的安全整數。');
    const original = { ...event, undone: true, updatedAt: now };
    const audit = { from: scoreValue(event), to: delta ?? 0, reason: reason.trim(), at: now, xpAt: event.correction?.xpAt ?? effTs(event), sourceHash: scoreRevisionStamp(event) };
    const common = { classId: event.classId, targetType: event.targetType, targetId: event.targetId, kind: 'score', ts: now, date, session, status: 'confirmed', recordedBy: 'teacher', reviewNote: '', xpv: event.xpv, xpGroup: event.xpGroup ?? null, batchId: event.batchId, redeem: !!event.redeem, undone: false };
    // The same source always has the same correction ID. Offline concurrent revisions
    // meet at the existing row conflict mechanism, rather than reversing the source twice.
    const reverse = { ...common, id: `fix|${event.id}`, delta: audit.to - audit.from, reason: `${delta === null ? '撤銷' : '更正'}：${reason.trim()}`, undoOf: event.id, correction: audit };
    if (!Number.isSafeInteger(reverse.delta)) throw new Error('更正差額超出安全整數範圍。');
    return { originals: [original], added: [reverse] };
};
export const undoScoreBatch = (events, classId, batchId, options) => {
    const active = events.filter(e => e.classId === classId && e.batchId === batchId && scoreCandidate(e));
    if (active.some(e => scoreChild(e, events))) throw new Error(OCCUPIED_SCORE_MESSAGE);
    assertScoreRevisions(events, classId, active);
    if (!active.length) throw new Error('此批次沒有尚未復原的成員。');
    const changes = active.map(e => reviseScoreEvent(e, { ...options, delta: null }, events));
    return { originals: changes.flatMap(x => x.originals), added: changes.flatMap(x => x.added) };
};
