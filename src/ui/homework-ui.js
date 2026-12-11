// 作業分頁 UI：今日作業、匿名統計（投影安全）、教師矩陣、批次登記、追蹤清單、個人歷程、作業類別設定
import { h, makeModal, pct, fill } from './dom.js';
import {
    SUBMISSION, CORRECTION, SIMPLE, SIMPLE_ICON, simpleState, simpleLabel, buildSimpleChange, projectRecords, getRecord, buildChangeEvents, buildUndoBatch, buildResolveEvent,
    assignmentStats, followUpLists, incompleteHomeworkSummary, studentHistory, lastUndoableBatch, addHwType, renameHwType, setHwTypeActive, canDeleteHwType, typeName, makeAssignment, copyAssignments,
} from '../core/homework.js';
import { homeworkHeartItems } from '../core/hw-hearts.js';
import { EXTEND_FIELD, EXTEND_REASONS, EXTEND_DAY_OPTIONS, addSchoolDays, untilEndOf, activeExtensionsByCell, buildExtendEvents } from '../core/hw-extend.js';

const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/**
 * app：index.html 傳入的應用程式介面
 *  { S, getCurrentClass, studentsOf, studentById, seatName, dbWrite, notify, uid, localDate, localTime, mdLabel, addDays,
 *    deviceId, saveClass, afterDataChange, downloadCSV, stampForFile }
 */
export const initHomeworkUI = (app) => {
    const { S } = app;
    let date = null;              // 目前檢視日期
    let teacherView = false;      // 預設投影安全（匿名）；每次進入分頁都重設
    let overviewMode = 'daily';   // 'daily'（一天一頁）| 'summary'（不分日期的所有未完成總表）
    let summaryGroup = 'student'; // 'student'（依學生）| 'assignment'（依作業）
    let showArchived = false;
    const selected = new Set();   // 批次選取的學生
    let records = new Map();

    const assignmentsOf = (c) => S.hwAssignments.filter(a => a.classId === c.id);
    const eventsOf = (c) => S.hwEvents.filter(e => e.classId === c.id);
    const refreshRecords = (c) => { records = projectRecords(eventsOf(c), assignmentsOf(c)); return records; };
    const ctx = () => { const now = Date.now(); return { uid: app.uid, now, date: app.localDate(now), deviceId: app.deviceId() }; };
    const aLabel = (c, a) => `${typeName(c, a.typeId)}${a.title ? ` ${a.title}` : ''}`;
    /** v6.4 延長中的格子：Map(`${assignmentId}|${studentId}` → { until, reason }) */
    const extensionsOf = (c) => activeExtensionsByCell(eventsOf(c), Date.now());
    const untilLabel = (ms) => `${app.mdLabel(app.localDate(ms))} ${app.localTime(ms)}`;
    const showSeats = (c) => c.hwShowSeats !== false;
    const shortMD = (ms) => { const d = app.localDate(ms); return `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`; };

    const writeEvents = async (events) => {
        if (!events.length) return;
        S.hwEvents.push(...events);
        await app.dbWrite({ hwEvents: events });
        app.afterDataChange();
    };
    const saveAssignments = async (list) => {
        list.forEach(a => { a.updatedAt = Date.now(); const i = S.hwAssignments.findIndex(x => x.id === a.id); if (i >= 0) S.hwAssignments[i] = a; else S.hwAssignments.push(a); });
        await app.dbWrite({ hwAssignments: list });
        app.afterDataChange();
    };

    /** 套用變更（單格或批次）。field = 'simple' 時 value 是 4 個簡易狀態之一（繳交／未繳交／未訂正／已訂正） */
    const change = async (c, assignmentId, studentIds, field, value) => {
        refreshRecords(c);
        const out = field === 'simple'
            ? buildSimpleChange({ hwEvents: eventsOf(c), assignments: assignmentsOf(c), records, classId: c.id, assignmentId, studentIds, state: value }, ctx())
            : buildChangeEvents({ records, classId: c.id, assignmentId, studentIds, field, value }, ctx());
        await writeEvents(out.events);
        if (out.rejected.length) app.notify(`${out.rejected.length} 位略過：${out.rejected[0].error}`, 4000);
        return out;
    };

    // ---------------------------------------------------------------- render
    const render = (c) => {
        const tab = document.getElementById('homework-tab');
        if (!tab) return;
        if (!date) date = app.localDate();
        refreshRecords(c);
        const students = app.studentsOf(c.id);
        const sids = students.map(s => s.id);
        const all = assignmentsOf(c);
        const todays = all.filter(a => a.assignedDate === date && (showArchived || !a.archived)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        const today = app.localDate();
        const inSummary = teacherView && overviewMode === 'summary';
        const summary = teacherView
            ? incompleteHomeworkSummary({ records, assignments: all, students, today, heartItems: homeworkHeartItems({ classId: c.id, events: S.events, hwEvents: S.hwEvents }) })
            : null;

        const toolbar = h('div', { class: 'hw-toolbar' },
            !inSummary ? h('div', { class: 'field inline' }, h('label', { for: 'hw-date', text: '作業日期' }),
                h('input', { type: 'date', id: 'hw-date', value: date, onchange: (e) => { if (e.target.value) { date = e.target.value; render(c); } } })) : null,
            !inSummary ? h('button', { class: 'btn btn-secondary', title: '前一天', 'aria-label': '前一天', text: '◀', onclick: () => { date = app.addDays(date, -1); render(c); } }) : null,
            !inSummary ? h('button', { class: 'btn btn-secondary', title: '後一天', 'aria-label': '後一天', text: '▶', onclick: () => { date = app.addDays(date, 1); render(c); } }) : null,
            !inSummary ? h('button', { class: 'btn btn-secondary', text: '今天', disabled: date === today ? true : null, onclick: () => { date = today; render(c); } }) : null,
            h('span', { class: 'spacer' }),
            teacherView ? h('button', { class: 'btn btn-primary', id: 'hw-add', text: '＋ 新增作業', onclick: () => openAssignmentEditor(c, null) }) : null,
            teacherView && !inSummary ? h('button', { class: 'btn btn-secondary', id: 'hw-copy-prev', text: '📋 複製前一天', onclick: () => copyPrev(c) }) : null,
            teacherView ? h('button', { class: 'btn btn-secondary', id: 'hw-settings', text: '⚙️ 作業設定', onclick: () => openSettings(c) }) : null,
            teacherView ? h('button', { class: 'btn btn-secondary', id: 'hw-stats', text: '📊 統計', onclick: () => openStats(c) }) : null,
            h('button', { class: 'btn ' + (teacherView ? 'btn-heart' : 'btn-secondary'), id: 'hw-view-toggle', 'aria-pressed': teacherView ? 'true' : 'false',
                text: teacherView ? '🙈 回到投影模式' : '🔒 教師檢視（顯示姓名）', onclick: () => { teacherView = !teacherView; if (!teacherView) overviewMode = 'daily'; selected.clear(); render(c); } }));

        const banner = teacherView
            ? h('p', { class: 'hw-banner teacher', role: 'status', text: '🔒 教師檢視：畫面會顯示學生姓名與未交紀錄，請勿投影給全班。' })
            : h('p', { class: 'hw-banner public', role: 'status', text: showSeats(c) ? '📽️ 投影模式：不會出現任何學生姓名；還沒交、還沒訂正的同學只顯示座號（⚙️ 作業設定可以關閉）。' : '📽️ 投影模式：只顯示匿名統計，不會出現任何學生姓名。' });

        const modeBar = teacherView
            ? h('div', { class: 'hw-mode-bar', role: 'group', 'aria-label': '作業總覽檢視切換' },
                h('button', { class: 'btn ' + (overviewMode === 'daily' ? 'btn-primary' : 'btn-secondary'), id: 'hw-mode-daily',
                    'aria-pressed': overviewMode === 'daily' ? 'true' : 'false', text: '📅 依日期（一天一頁）',
                    onclick: () => { overviewMode = 'daily'; render(c); } }),
                h('button', { class: 'btn ' + (overviewMode === 'summary' ? 'btn-primary' : 'btn-secondary'), id: 'hw-mode-summary',
                    'aria-pressed': overviewMode === 'summary' ? 'true' : 'false', text: `📋 所有未完成總表（${summary.totals.items}）`,
                    onclick: () => { overviewMode = 'summary'; selected.clear(); render(c); } }))
            : null;

        const ext = extensionsOf(c);
        const parts = [toolbar, banner, modeBar];
        if (inSummary) {
            parts.push(incompleteSummaryView(c, summary, ext));
        } else {
            const cards = todays.length
                ? h('div', { class: 'hw-cards' }, todays.map(a => assignmentCard(c, a, students, ext)))
                : h('p', { class: 'hw-empty', text: teacherView ? `${app.mdLabel(date)} 還沒有作業。按「＋ 新增作業」或「📋 複製前一天」。` : `${app.mdLabel(date)} 沒有作業紀錄。` });
            parts.push(cards);
            if (teacherView) {
                const visible = todays.filter(a => !a.archived);
                if (visible.length) parts.push(matrix(c, visible, students, ext));
                parts.push(followUp(c, sids));
                const archivedCount = all.filter(a => a.assignedDate === date && a.archived).length;
                if (archivedCount || showArchived) parts.push(h('label', { class: 'hw-archived-toggle' },
                    h('input', { type: 'checkbox', checked: showArchived ? true : null, onchange: (e) => { showArchived = e.target.checked; render(c); } }),
                    ` 顯示已封存（${archivedCount}）`));
            }
        }
        fill(tab, ...parts);
    };

    const statBar = (label, value, cls = '') => h('div', { class: 'hw-stat ' + cls }, h('span', { class: 'hw-stat-v', text: value }), h('span', { class: 'hw-stat-l', text: label }));
    /** v6.4 還沒交／還沒訂正的座號（投影也安全：只有座號，沒有姓名）；延長中的號碼另外標示 */
    const seatList = (c, a, students, ext, pick, cls, title) => {
        const list = students.filter(s => pick(getRecord(records, a.id, s.id))).sort((x, y) => (x.seat ?? 999) - (y.seat ?? 999));
        if (!list.length) return null;
        return h('div', { class: `hw-todo ${cls}`, dataset: { todo: cls } },
            h('p', { class: 'hw-todo-title', text: `${title} ${list.length} 人` }),
            h('ul', { class: 'hw-seats', 'aria-label': `${title}的座號` }, list.map(s => {
                const x = ext.get(`${a.id}|${s.id}`);
                return h('li', { class: 'hw-seat' + (x ? ' paused' : ''), dataset: { seat: String(s.seat ?? '') },
                    title: x ? `延長到 ${untilLabel(x.until)}` : null, 'aria-label': `${s.seat ?? '?'}號${x ? '（延長中）' : ''}`, text: String(s.seat ?? '?') });
            })));
    };
    const assignmentCard = (c, a, students, ext) => {
        const sids = students.map(s => s.id);
        const st = assignmentStats(records, a.id, sids);
        const seats = showSeats(c) && !a.archived;
        const bonusId = `hwbonus|${a.id}`;
        const bonusGiven = S.xpEvents.some(x => x.id === bonusId && !x.voided);
        return h('div', { class: 'hw-card' + (a.archived ? ' archived' : ''), dataset: { aid: a.id } },
            h('div', { class: 'hw-card-head' },
                h('span', { class: 'hw-type', text: typeName(c, a.typeId) }),
                h('span', { class: 'hw-title', text: a.title || '' }),
                a.archived ? h('span', { class: 'hw-tag', text: '已封存' }) : null),
            h('div', { class: 'hw-meta', text: [a.dueDate ? `期限 ${app.mdLabel(a.dueDate)}` : '未設期限', a.note].filter(Boolean).join('・') }),
            h('div', { class: 'hw-progress', role: 'img', 'aria-label': `已交 ${st.submitted}，應交 ${st.expected}` },
                h('div', { class: 'hw-progress-fill', style: `width:${st.expected ? Math.round((st.submitted / st.expected) * 100) : 0}%` })),
            h('div', { class: 'hw-stats' },
                statBar('已交 / 應交', `${st.submitted} / ${st.expected}`, 'big'),
                statBar('繳交率', pct(st.submitRate)),
                statBar('已登記', pct(st.coverage)),
                statBar('訂正完成', pct(st.correctionRate)),
                st.late ? statBar('補交', String(st.late)) : null),
            h('div', { class: 'hw-card-flags' },
                h('span', { class: 'hw-tag hw-unchecked' + (st.unchecked ? ' warn-tag' : ''), dataset: { unchecked: String(st.unchecked) }, text: `未登記 ${st.unchecked} 人` }),
                st.exempt ? h('span', { class: 'hw-tag hw-exempt', dataset: { exempt: String(st.exempt) }, text: `免交 ${st.exempt} 人` }) : null),
            seats ? seatList(c, a, students, ext, r => r.submission === 'submitted' && r.correction === 'needs', 'needs', '✎ 還沒訂正') : null,
            seats ? seatList(c, a, students, ext, r => r.submission === 'missing', 'missing', '✗ 還沒交') : null,
            seats && [...ext.keys()].some(k => k.startsWith(`${a.id}|`)) ? h('p', { class: 'hw-seat-note', text: '虛線＋⏸ 的號碼：老師已經延長時間，暫時不會加愛心。' }) : null,
            teacherView ? h('div', { class: 'hw-card-actions' },
                h('button', { class: 'btn btn-secondary row-btn', text: '✏️ 編輯', onclick: () => openAssignmentEditor(c, a) }),
                h('button', { class: 'btn btn-secondary row-btn', text: a.archived ? '↩ 還原' : '🗄 封存', onclick: () => toggleArchive(c, a) }),
                !a.archived ? h('button', { class: 'btn btn-secondary row-btn', dataset: { extendAll: a.id }, text: '⏸ 全班延長…', onclick: () => openExtend(c, a, sids, `全班（${sids.length} 人）`) }) : null,
                c.hwReward?.enabled && st.allIn && !bonusGiven
                    ? h('button', { class: 'btn btn-success row-btn', text: `🎉 全班交齊：全班 XP +${c.hwReward.xp}`, onclick: () => grantBonus(c, a) }) : null,
                bonusGiven ? h('span', { class: 'hw-tag good', text: '🎉 已頒發全班交齊獎勵' }) : null) : null,
            !teacherView && st.allIn ? h('div', { class: 'hw-allin', text: '🎉 全班交齊！' }) : null);
    };

    // ---------------------------------------------------------------- matrix (teacher)
    const STATE_ICON = { ...SIMPLE_ICON, unchecked: '·', exempt: '—' };
    /** 批次的名稱用 4 個按鈕的說法（「未訂正」那一批的最後一筆是訂正事件） */
    const batchLabel = (field, value) => field === 'submission' ? simpleLabel(value) : value === 'ungraded' ? SIMPLE.submitted : value === 'none' ? CORRECTION.none : simpleLabel(value);
    const cellText = (r) => { const st = simpleState(r); return [`${STATE_ICON[st] || ''} ${simpleLabel(st)}`, '']; };
    const matrix = (c, list, students, ext) => {
        const allSel = students.length > 0 && students.every(s => selected.has(s.id));
        const head = h('tr', {},
            h('th', {}, h('input', { type: 'checkbox', 'aria-label': '全選', checked: allSel ? true : null, onchange: (e) => { students.forEach(s => e.target.checked ? selected.add(s.id) : selected.delete(s.id)); render(c); } })),
            h('th', { text: '座號' }), h('th', { class: 'left', text: '姓名' }),
            list.map(a => h('th', { class: 'hw-col' }, h('div', { text: aLabel(c, a) }),
                h('button', { class: 'btn btn-secondary mini', text: '其餘未登記→未繳交', title: '把這份作業仍是「未登記」的同學設成「未繳交」',
                    onclick: async () => {
                        const rest = students.filter(s => getRecord(records, a.id, s.id).submission === 'unchecked').map(s => s.id);
                        if (!rest.length) { app.notify('沒有未登記的同學'); return; }
                        if (!confirm(`把 ${rest.length} 位「未登記」設為「未繳交」？`)) return;
                        await change(c, a.id, rest, 'submission', 'missing'); render(c);
                    } }))));
        const rows = students.map(s => h('tr', { class: selected.has(s.id) ? 'sel' : '' },
            h('td', {}, h('input', { type: 'checkbox', 'aria-label': `選取 ${s.name}`, checked: selected.has(s.id) ? true : null,
                onchange: (e) => { e.target.checked ? selected.add(s.id) : selected.delete(s.id); render(c); } })),
            h('td', { text: s.seat ?? '' }),
            h('td', { class: 'left' }, h('button', { class: 'linkish', text: s.name, title: '查看作業歷程', onclick: () => openStudent(c, s) })),
            list.map(a => {
                const r = getRecord(records, a.id, s.id);
                const [t1, t2] = cellText(r);
                const x = ext.get(`${a.id}|${s.id}`);
                return h('td', {}, h('button', {
                    class: `hw-cell sub-${r.submission}${r.correction ? ` cor-${r.correction}` : ''} st-${simpleState(r)}${r.conflict ? ' conflict' : ''}`,
                    dataset: { aid: a.id, sid: s.id }, 'aria-label': `${s.name} ${aLabel(c, a)}：${t1}${t2 ? `，${t2}` : ''}${x ? `，延長到 ${untilLabel(x.until)}` : ''}${r.conflict ? '，同步衝突' : ''}`,
                    onclick: () => openCell(c, a, s),
                }, h('span', { text: t1 }), t2 ? h('small', { text: t2 }) : null, r.late ? h('small', { class: 'late', text: '補交' }) : null,
                x ? h('small', { class: 'paused', text: `⏸ 到 ${shortMD(x.until)}` }) : null, r.conflict ? h('small', { class: 'warn', text: '⚠ 衝突' }) : null));
            })));
        const batch = h('div', { class: 'hw-batch', hidden: selected.size ? null : true },
            h('span', { text: `已選 ${selected.size} 位` }),
            list.length > 1 ? h('select', { id: 'hw-batch-assign', 'aria-label': '套用到哪份作業' }, list.map(a => h('option', { value: a.id, text: aLabel(c, a) }))) : null,
            ...Object.entries(SIMPLE).map(([k, v]) => h('button', { class: 'btn btn-secondary mini', dataset: { batch: k }, text: `${SIMPLE_ICON[k]} ${v}`, onclick: () => applyBatch(c, list, 'simple', k) })),
            h('span', { class: 'sep' }),
            ...[['exempt', '免交'], ['unchecked', '清除登記']].map(([k, v]) => h('button', { class: 'btn btn-secondary mini', dataset: { batch: k }, text: v, onclick: () => applyBatch(c, list, 'submission', k) })),
            h('span', { class: 'sep' }),
            h('button', { class: 'btn btn-secondary mini', dataset: { batch: 'extend' }, text: '⏸ 一起延長…', onclick: () => {
                const aid = list.length > 1 ? document.getElementById('hw-batch-assign').value : list[0].id;
                openExtend(c, list.find(a => a.id === aid), [...selected], `已勾選 ${selected.size} 人`);
            } }),
            h('button', { class: 'btn btn-secondary mini', text: '取消選取', onclick: () => { selected.clear(); render(c); } }));
        const lb = lastUndoableBatch(eventsOf(c), app.localDate());
        const lbLabel = lb ? `${batchLabel(lb.field, lb.value)} × ${lb.n}` : '';
        const undo = h('button', { class: 'btn btn-secondary', id: 'hw-undo-batch', disabled: lb ? null : true,
            text: lb ? `↶ 復原上一批（${lbLabel}）` : '↶ 復原上一批', title: lb ? null : '今天沒有可以復原的批次', onclick: () => undoBatch(c, lb, lbLabel) });
        return h('div', { class: 'hw-matrix-wrap' },
            h('div', { class: 'hw-matrix-tools' }, undo, h('span', { class: 'muted', text: '點格子改狀態；勾選多位可批次登記。未登記 ≠ 未繳交。未繳交、未訂正超過規定時間會自動加愛心（⚙️ 作業設定）。' })),
            batch,
            h('div', { class: 'table-wrap' }, h('table', { class: 'data-table hw-matrix' }, h('thead', {}, head), h('tbody', {}, rows))));
    };
    const applyBatch = async (c, list, field, value) => {
        const aid = list.length > 1 ? document.getElementById('hw-batch-assign').value : list[0].id;
        const out = await change(c, aid, [...selected], field, value);
        app.notify(`已更新 ${out.events.length} 位${out.unchanged ? `，${out.unchanged} 位原本就是這個狀態` : ''}`);
        selected.clear(); render(c);
    };
    const undoBatch = async (c, lb, lbLabel) => {
        if (!lb) return;
        if (!confirm(`復原上一批：${lbLabel}？\n原紀錄會保留在歷程中。`)) return;
        refreshRecords(c);
        const out = buildUndoBatch({ hwEvents: eventsOf(c), records, batchId: lb.batchId }, ctx());
        await writeEvents(out.events);
        app.notify(`已復原 ${out.events.length} 筆${out.skipped.length ? `；${out.skipped.length} 筆之後已被修改，保留不動` : ''}`, 4000);
        render(c);
    };

    // ---------------------------------------------------------------- cell editor
    const cellModal = makeModal('hw-cell-modal', { label: '作業狀態' });
    const openCell = (c, a, s) => {
        refreshRecords(c);
        const r = getRecord(records, a.id, s.id);
        const set = async (field, value) => { await change(c, a.id, [s.id], field, value); cellModal.close(); render(c); };
        const hist = eventsOf(c).filter(e => e.assignmentId === a.id && e.studentId === s.id).sort((x, y) => y.ts - x.ts);
        fill(cellModal.card, 
            h('h2', { text: `${s.seat ?? ''}號 ${s.name}` }),
            h('p', { class: 'modal-sub', text: `${aLabel(c, a)}${a.dueDate ? `（期限 ${app.mdLabel(a.dueDate)}）` : ''}` }),
            r.conflict ? h('div', { class: 'hw-conflict' },
                h('p', { text: '⚠ 兩台裝置對這一格做了不同的修改，請選擇正確的狀態：' }),
                r.conflict.options.map(o => h('button', { class: 'btn btn-heart', text: `${(r.conflict.field === 'submission' ? SUBMISSION : CORRECTION)[o.value]}（${app.localTime(o.ts)}${o.deviceId ? `・${o.deviceId.slice(0, 6)}` : ''}）`,
                    onclick: async () => { await writeEvents([buildResolveEvent({ records, classId: c.id, assignmentId: a.id, studentId: s.id, field: r.conflict.field, value: o.value }, ctx())]); cellModal.close(); render(c); } }))) : null,
            h('div', { class: 'reason-grid hw-simple-grid' }, Object.entries(SIMPLE).map(([k, v]) => h('button', {
                class: `btn reason-btn ${simpleState(r) === k ? 'btn-primary' : 'btn-secondary'}`, dataset: { simple: k }, 'aria-pressed': simpleState(r) === k ? 'true' : 'false',
                text: `${SIMPLE_ICON[k]} ${v}`, onclick: () => set('simple', k) }))),
            h('details', { class: 'hw-more' }, h('summary', { text: '更多（免交、清除登記、不需訂正）' }),
                h('div', { class: 'reason-grid' },
                    h('button', { class: `btn reason-btn ${r.submission === 'exempt' ? 'btn-primary' : 'btn-secondary'}`, dataset: { sub: 'exempt' }, 'aria-pressed': r.submission === 'exempt' ? 'true' : 'false', text: '— 免交', onclick: () => set('submission', 'exempt') }),
                    h('button', { class: `btn reason-btn ${r.submission === 'unchecked' ? 'btn-primary' : 'btn-secondary'}`, dataset: { sub: 'unchecked' }, 'aria-pressed': r.submission === 'unchecked' ? 'true' : 'false', text: '· 清除登記（未登記）', onclick: () => set('submission', 'unchecked') }),
                    h('button', { class: `btn reason-btn ${r.correction === 'none' ? 'btn-primary' : 'btn-secondary'}`, dataset: { cor: 'none' }, 'aria-pressed': r.correction === 'none' ? 'true' : 'false',
                        disabled: r.submission === 'submitted' ? null : true, text: '◇ 不需訂正', onclick: () => set('correction', 'none') }))),
            extendSection(c, a, [s.id], () => { cellModal.close(); render(c); }),
            r.submittedDate ? h('p', { class: 'muted', text: `交件：${app.mdLabel(r.submittedDate)} ${app.localTime(r.submittedAt)}${r.late ? '（補交）' : ''}${r.correctedAt ? `・訂正完成：${app.localTime(r.correctedAt)}` : ''}` }) : null,
            hist.length ? h('details', { class: 'hw-hist' }, h('summary', { text: `歷程（${hist.length}）` }),
                h('ul', {}, hist.map(e => h('li', { text: `${app.mdLabel(e.date)} ${app.localTime(e.ts)}　${fieldName(e.field)}：${label(e.field, e.prev)} → ${label(e.field, e.value)}${e.reason ? `（${e.reason}）` : ''}` })))) : null,
            h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-secondary', text: '關閉', onclick: () => cellModal.close() })));
        cellModal.open();
        cellModal.card.querySelector('[aria-pressed="true"]')?.focus();
    };
    const label = (field, v) => field === EXTEND_FIELD ? (Number.isFinite(v) ? `延長到 ${untilLabel(v)}` : '沒有延長') : v == null ? '—' : (field === 'submission' ? SUBMISSION : CORRECTION)[v] || v;
    const fieldName = (field) => field === 'submission' ? '繳交' : field === EXTEND_FIELD ? '延長' : '訂正';

    // ---------------------------------------------------------------- incomplete summary (teacher, cross-date)
    const incompleteSummaryView = (c, summary, ext) => {
        const stateTag = (state) => h('span', { class: `hw-tag hw-st-${state}`, dataset: { state }, text: state === 'missing' ? '✗ 未繳交' : '✎ 未訂正' });
        const overdueTag = (dueDate, overdue) => !dueDate
            ? h('span', { class: 'hw-tag hw-ontime', dataset: { overdue: 'none' }, text: '未設期限' })
            : overdue
                ? h('span', { class: 'hw-tag hw-overdue', dataset: { overdue: 'true' }, text: '已逾期' })
                : h('span', { class: 'hw-tag hw-ontime', dataset: { overdue: 'false' }, text: '未逾期' });
        const heartTag = (n) => h('span', { class: 'hw-tag ' + (n > 0 ? 'hw-hearts' : 'hw-hearts-zero'), dataset: { hearts: String(n) }, text: `❤️ ${n} 顆` });
        const quickActions = (it) => h('div', { class: 'hw-sum-actions' },
            it.state === 'missing'
                ? h('button', { class: 'btn btn-success mini', text: '繳交了', onclick: async () => { await change(c, it.assignmentId, [it.studentId], 'simple', 'submitted'); render(c); } })
                : h('button', { class: 'btn btn-success mini', text: '已訂正', onclick: async () => { await change(c, it.assignmentId, [it.studentId], 'simple', 'done'); render(c); } }),
            h('button', { class: 'btn btn-secondary mini', text: '詳情', onclick: () => openCell(c, it.assignment, it.student) }));

        const head = h('div', { class: 'hw-summary-head' },
            h('div', { class: 'hw-summary-tabs', role: 'group', 'aria-label': '未完成總表檢視方式' },
                h('button', { class: 'btn ' + (summaryGroup === 'student' ? 'btn-primary' : 'btn-secondary'), id: 'hw-summary-by-student',
                    'aria-pressed': summaryGroup === 'student' ? 'true' : 'false', text: `👤 依學生（${summary.totals.students} 人）`,
                    onclick: () => { summaryGroup = 'student'; render(c); } }),
                h('button', { class: 'btn ' + (summaryGroup === 'assignment' ? 'btn-primary' : 'btn-secondary'), id: 'hw-summary-by-assignment',
                    'aria-pressed': summaryGroup === 'assignment' ? 'true' : 'false', text: `📚 依作業（${summary.totals.assignments} 份）`,
                    onclick: () => { summaryGroup = 'assignment'; render(c); } })),
            h('p', { class: 'hw-summary-meta muted', text: `不分日期，共 ${summary.totals.items} 項未完成（未繳交 ${summary.totals.missing}・未訂正 ${summary.totals.needs}・已逾期 ${summary.totals.overdue}・作業愛心 ${summary.totals.hearts} 顆）` }));

        if (!summary.totals.items) {
            return h('section', { class: 'hw-summary', id: 'hw-summary', 'aria-label': '所有未完成作業總表' },
                head, h('p', { class: 'hw-empty', text: '🎉 目前所有未封存作業都沒有未繳交或未訂正！' }));
        }

        const body = summaryGroup === 'student'
            ? h('div', { class: 'hw-sum-list', dataset: { view: 'student' } }, summary.byStudent.map(g =>
                h('article', { class: 'hw-sum-group', dataset: { group: 'student', sid: g.studentId } },
                    h('div', { class: 'hw-sum-group-head' },
                        h('h3', {}, h('button', { class: 'linkish', text: app.seatName(g.student), title: '查看作業歷程', onclick: () => openStudent(c, g.student) })),
                        h('div', { class: 'hw-sum-badges' },
                            h('span', { class: 'hw-tag', text: `未完成 ${g.items.length} 項` }),
                            g.missingCount ? h('span', { class: 'hw-tag hw-st-missing', text: `未繳交 ${g.missingCount}` }) : null,
                            g.needsCount ? h('span', { class: 'hw-tag hw-st-needs', text: `未訂正 ${g.needsCount}` }) : null,
                            g.overdueCount ? h('span', { class: 'hw-tag hw-overdue', text: `已逾期 ${g.overdueCount}` }) : null,
                            heartTag(g.hearts))),
                    h('ul', { class: 'hw-sum-items' }, g.items.map(it => {
                        const x = ext.get(`${it.assignmentId}|${it.studentId}`);
                        return h('li', { class: 'hw-sum-item', dataset: { aid: it.assignmentId, sid: it.studentId } },
                            h('div', { class: 'hw-sum-main' },
                                h('span', { class: 'hw-sum-title', text: aLabel(c, it.assignment) }),
                                h('span', { class: 'hw-sum-dates muted', text: `${app.mdLabel(it.assignedDate)} 指派${it.dueDate ? `・期限 ${app.mdLabel(it.dueDate)}` : '・未設期限'}` })),
                            h('div', { class: 'hw-sum-badges' },
                                stateTag(it.state),
                                overdueTag(it.dueDate, it.overdue),
                                heartTag(it.hearts),
                                x ? h('span', { class: 'hw-tag hw-paused', title: `延長到 ${untilLabel(x.until)}`, text: `⏸ 到 ${shortMD(x.until)}` }) : null),
                            quickActions(it));
                    })))))
            : h('div', { class: 'hw-sum-list', dataset: { view: 'assignment' } }, summary.byAssignment.map(g =>
                h('article', { class: 'hw-sum-group', dataset: { group: 'assignment', aid: g.assignmentId } },
                    h('div', { class: 'hw-sum-group-head' },
                        h('div', { class: 'hw-sum-main' },
                            h('h3', { class: 'hw-sum-assign-head' },
                                h('span', { class: 'hw-type', text: typeName(c, g.assignment.typeId) }),
                                g.assignment.title ? h('span', { class: 'hw-title', text: g.assignment.title }) : null),
                            h('span', { class: 'hw-sum-dates muted', text: `${app.mdLabel(g.assignment.assignedDate)} 指派${g.assignment.dueDate ? `・期限 ${app.mdLabel(g.assignment.dueDate)}` : '・未設期限'}` })),
                        h('div', { class: 'hw-sum-badges' },
                            overdueTag(g.assignment.dueDate, g.overdue),
                            h('span', { class: 'hw-tag', text: `未完成 ${g.items.length} 人` }),
                            g.missingCount ? h('span', { class: 'hw-tag hw-st-missing', text: `未繳交 ${g.missingCount}` }) : null,
                            g.needsCount ? h('span', { class: 'hw-tag hw-st-needs', text: `未訂正 ${g.needsCount}` }) : null,
                            heartTag(g.hearts))),
                    h('ul', { class: 'hw-sum-items' }, g.items.map(it => {
                        const x = ext.get(`${it.assignmentId}|${it.studentId}`);
                        return h('li', { class: 'hw-sum-item', dataset: { aid: it.assignmentId, sid: it.studentId } },
                            h('div', { class: 'hw-sum-main' },
                                h('button', { class: 'linkish', text: app.seatName(it.student), title: '查看作業歷程', onclick: () => openStudent(c, it.student) })),
                            h('div', { class: 'hw-sum-badges' },
                                stateTag(it.state),
                                overdueTag(it.dueDate, it.overdue),
                                heartTag(it.hearts),
                                x ? h('span', { class: 'hw-tag hw-paused', title: `延長到 ${untilLabel(x.until)}`, text: `⏸ 到 ${shortMD(x.until)}` }) : null),
                            quickActions(it));
                    })))));

        return h('section', { class: 'hw-summary', id: 'hw-summary', 'aria-label': '所有未完成作業總表' }, head, body);
    };

    // ---------------------------------------------------------------- follow-up lists (teacher)
    const followUp = (c, sids) => {
        const active = assignmentsOf(c).filter(a => !a.archived);
        const l = followUpLists(records, active, sids);
        const conflicts = [];
        for (const a of active) for (const sid of sids) { const r = getRecord(records, a.id, sid); if (r.conflict) conflicts.push({ a, sid }); }
        const row = (x, btn) => {
            const s = app.studentById(x.studentId ?? x.sid); const a = x.assignment ?? x.a;
            return h('li', {}, h('span', { text: `${app.seatName(s)}　${aLabel(c, a)}（${app.mdLabel(a.assignedDate)}${a.dueDate ? `，期限 ${app.mdLabel(a.dueDate)}` : ''}）` }), btn ? btn(a, s) : null);
        };
        const uncheckedByAssignment = new Map();
        l.unchecked.forEach(x => uncheckedByAssignment.set(x.assignment.id, (uncheckedByAssignment.get(x.assignment.id) || 0) + 1));
        return h('div', { class: 'hw-follow' },
            h('div', { class: 'hw-follow-col' }, h('h3', { text: `📮 未繳交（${l.missing.length}）` }),
                l.missing.length ? h('ul', {}, l.missing.map(x => row(x, (a, s) => h('button', { class: 'btn btn-success mini', text: '繳交了', onclick: async () => { await change(c, a.id, [s.id], 'simple', 'submitted'); render(c); } })))) : h('p', { class: 'muted', text: '沒有未繳交' })),
            h('div', { class: 'hw-follow-col' }, h('h3', { text: `✎ 未訂正（${l.needs.length}）` }),
                l.needs.length ? h('ul', {}, l.needs.map(x => row(x, (a, s) => h('button', { class: 'btn btn-success mini', text: '已訂正', onclick: async () => { await change(c, a.id, [s.id], 'simple', 'done'); render(c); } })))) : h('p', { class: 'muted', text: '沒有未訂正' })),
            h('div', { class: 'hw-follow-col' }, h('h3', { text: '· 尚未登記（不算未交）' }),
                uncheckedByAssignment.size ? h('ul', {}, [...uncheckedByAssignment].map(([aid, n]) => { const a = active.find(x => x.id === aid); return h('li', { text: `${app.mdLabel(a.assignedDate)} ${aLabel(c, a)}：${n} 位未登記` }); })) : h('p', { class: 'muted', text: '全部都已登記' }),
                conflicts.length ? h('h3', { class: 'warn', text: `⚠ 同步衝突（${conflicts.length}）` }) : null,
                conflicts.length ? h('ul', {}, conflicts.map(x => row(x, (a, s) => h('button', { class: 'btn btn-heart mini', text: '處理', onclick: () => openCell(c, a, s) })))) : null));
    };

    // ---------------------------------------------------------------- assignment editor
    const editModal = makeModal('hw-edit-modal', { label: '作業' });
    const openAssignmentEditor = (c, a) => {
        const types = c.hwTypes.filter(t => t.active || t.id === a?.typeId);
        const f = {
            type: h('select', { id: 'hw-f-type' }, types.map(t => h('option', { value: t.id, text: t.name + (t.active ? '' : '（已停用）'), selected: a?.typeId === t.id ? true : null }))),
            title: h('input', { id: 'hw-f-title', type: 'text', maxlength: '40', placeholder: '例如：L6 P18–21', value: a?.title || '' }),
            note: h('input', { id: 'hw-f-note', type: 'text', maxlength: '80', placeholder: '選填', value: a?.note || '' }),
            assigned: h('input', { id: 'hw-f-assigned', type: 'date', value: a?.assignedDate || date }),
            due: h('input', { id: 'hw-f-due', type: 'date', value: a?.dueDate || app.addDays(a?.assignedDate || date, 1) }),
        };
        const field = (lab, input, id) => h('div', { class: 'field' }, h('label', { for: id, text: lab }), input);
        fill(editModal.card, 
            h('h2', { text: a ? '✏️ 編輯作業' : '📚 新增作業' }),
            field('作業類別', f.type, 'hw-f-type'), field('範圍／標題', f.title, 'hw-f-title'), field('說明', f.note, 'hw-f-note'),
            h('div', { class: 'field-row' }, field('指派日期', f.assigned, 'hw-f-assigned'), field('繳交期限', f.due, 'hw-f-due')),
            h('div', { class: 'modal-actions' },
                h('button', { class: 'btn btn-secondary', text: '取消', onclick: () => editModal.close() }),
                h('button', { class: 'btn btn-primary', id: 'hw-f-ok', text: '儲存', onclick: async () => {
                    try {
                        const now = Date.now();
                        const base = makeAssignment({ classId: c.id, typeId: f.type.value, title: f.title.value, note: f.note.value, assignedDate: f.assigned.value, dueDate: f.due.value || null }, { uid: app.uid, now });
                        const out = a ? { ...a, typeId: base.typeId, title: base.title, note: base.note, assignedDate: base.assignedDate, dueDate: base.dueDate } : base;
                        await saveAssignments([out]);
                        date = out.assignedDate; if (!a) overviewMode = 'daily'; editModal.close(); render(c);
                        app.notify(a ? '作業已更新' : `已新增：${aLabel(c, out)}`);
                    } catch (err) { alert(err.message); }
                } })));
        editModal.open(); f.title.focus();
    };
    const toggleArchive = async (c, a) => {
        if (!a.archived && !confirm(`封存「${aLabel(c, a)}」？\n紀錄會保留，可隨時還原。`)) return;
        await saveAssignments([{ ...a, archived: !a.archived }]);
        render(c);
    };
    const copyPrev = async (c) => {
        const src = [...new Set(assignmentsOf(c).filter(a => a.assignedDate < date && !a.archived).map(a => a.assignedDate))].sort().pop();
        if (!src) { app.notify('之前沒有可以複製的作業'); return; }
        const list = copyAssignments(assignmentsOf(c), src, date, app.addDays, daysBetween, { uid: app.uid, now: Date.now() });
        if (!confirm(`把 ${app.mdLabel(src)} 的 ${list.length} 份作業複製到 ${app.mdLabel(date)}？`)) return;
        await saveAssignments(list); render(c);
        app.notify(`已複製 ${list.length} 份作業`);
    };
    const grantBonus = async (c, a) => {
        const id = `hwbonus|${a.id}`;
        if (S.xpEvents.some(x => x.id === id)) return;
        const now = Date.now();
        const xe = { id, classId: c.id, scope: 'class', scopeId: c.id, delta: Number(c.hwReward.xp) || 0, reason: `作業全班交齊：${aLabel(c, a)}`, source: 'hw-bonus', sourceId: a.id, ts: now, date: app.localDate(now), voided: false };
        S.xpEvents.push(xe);
        await app.dbWrite({ xpEvents: [xe] });
        app.afterDataChange();
        app.notify(`🎉 全班 XP +${xe.delta}`);
        render(c);
    };

    // ---------------------------------------------------------------- v6.4 延長時間（暫停自動愛心）
    /**
     * 延長的操作區：+1／+2／+3 上課日、到指定日期、原因；也可以取消延長。
     * sids 一位（格子視窗）或多位（批次、全班）。done：寫入後呼叫
     */
    const extendSection = (c, a, sids, done) => {
        const now = Date.now();
        const ext = extensionsOf(c);
        const cur = sids.length === 1 ? ext.get(`${a.id}|${sids[0]}`) : null;
        const pausedCount = sids.filter(sid => ext.has(`${a.id}|${sid}`)).length;
        let reason = EXTEND_REASONS[0];
        const holidays = new Set(c.hwAutoHeart?.holidays || []);
        const dateIn = h('input', { type: 'date', class: 'hw-ext-date', 'aria-label': '延長到哪一天', min: app.localDate(now) });
        const apply = async (until) => {
            try {
                const out = buildExtendEvents({ hwEvents: eventsOf(c), classId: c.id, assignmentId: a.id, studentIds: sids, until, reason }, ctx());
                await writeEvents(out.events);
                app.notify(until === null ? `已取消 ${out.events.length} 位的延長` : `已延長 ${out.events.length} 位到 ${untilLabel(until)}${out.unchanged ? `（${out.unchanged} 位原本就是）` : ''}`, 3500);
                done();
            } catch (err) { alert(err.message); }
        };
        const reasonBtns = EXTEND_REASONS.map((r, i) => h('button', { type: 'button', class: 'hw-pill' + (i === 0 ? ' on' : ''), 'aria-pressed': i === 0 ? 'true' : 'false', dataset: { reason: r }, text: r,
            onclick: (e) => { reason = r; e.currentTarget.parentElement.querySelectorAll('.hw-pill').forEach(b => { const on = b === e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }); } }));
        return h('section', { class: 'hw-extend', 'aria-label': '延長時間' },
            h('h3', { text: '⏸ 延長時間（暫停加愛心）' }),
            cur ? h('p', { class: 'hw-ext-now', role: 'status', text: `目前延長到 ${untilLabel(cur.until)}${cur.reason ? `（${cur.reason}）` : ''}` })
                : pausedCount ? h('p', { class: 'hw-ext-now', role: 'status', text: `其中 ${pausedCount} 位已經在延長中，會改成新的時間。` }) : null,
            h('div', { class: 'hw-pills', role: 'group', 'aria-label': '原因' }, h('span', { class: 'muted', text: '原因：' }), reasonBtns),
            h('div', { class: 'hw-pills', role: 'group', 'aria-label': '延長多久' },
                EXTEND_DAY_OPTIONS.map(n => h('button', { type: 'button', class: 'btn btn-secondary mini', dataset: { extDays: String(n) }, text: `+${n} 天`, onclick: () => apply(addSchoolDays(Date.now(), n, holidays)) })),
                dateIn,
                h('button', { type: 'button', class: 'btn btn-secondary mini', dataset: { extDate: '1' }, text: '延長到這天', onclick: () => { const u = untilEndOf(dateIn.value); if (!u) { alert('請先選日期'); return; } apply(u); } })),
            h('p', { class: 'muted hw-ext-help', text: '只算上課日（週末、放假日自動跳過）。延長期間不會加愛心，結束後接著原本累計的時間繼續算；延長之前已經加的愛心不會收回。' }),
            cur || pausedCount ? h('button', { type: 'button', class: 'btn btn-secondary mini', dataset: { extCancel: '1' }, text: '取消延長', onclick: () => apply(null) }) : null);
    };
    const extendModal = makeModal('hw-extend-modal', { label: '延長時間' });
    const openExtend = (c, a, sids, who) => {
        if (!a || !sids.length) return;
        fill(extendModal.card,
            h('h2', { text: `⏸ 延長：${who}` }),
            h('p', { class: 'modal-sub', text: `${aLabel(c, a)}${a.dueDate ? `（期限 ${app.mdLabel(a.dueDate)}）` : ''}` }),
            extendSection(c, a, sids, () => { extendModal.close(); selected.clear(); render(c); }),
            h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-secondary', text: '關閉', onclick: () => extendModal.close() })));
        extendModal.open();
    };

    // ---------------------------------------------------------------- student history (teacher)
    const studentModal = makeModal('hw-student-modal', { wide: true, label: '學生作業歷程' });
    const openStudent = (c, s) => {
        refreshRecords(c);
        const byId = new Map(assignmentsOf(c).map(a => [a.id, a]));
        const evs = studentHistory(eventsOf(c), s.id);
        const active = assignmentsOf(c).filter(a => !a.archived);
        const sum = { missing: 0, late: 0, needs: 0, done: 0 };
        active.forEach(a => { const r = getRecord(records, a.id, s.id); if (r.submission === 'missing') sum.missing++; if (r.late) sum.late++; if (r.correction === 'needs') sum.needs++; if (r.correction === 'done') sum.done++; });
        fill(studentModal.card, 
            h('h2', { text: `📚 ${app.seatName(s)} 的作業` }),
            h('div', { class: 'timeline-head' }, h('span', { text: `待補交 ${sum.missing}` }), h('span', { text: `補交 ${sum.late}` }), h('span', { text: `待訂正 ${sum.needs}` }), h('span', { text: `已訂正 ${sum.done}` })),
            h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' },
                h('thead', {}, h('tr', {}, ['日期', '時間', '作業', '項目', '變更', '備註'].map(t => h('th', { text: t })))),
                h('tbody', {}, evs.length ? evs.map(e => { const a = byId.get(e.assignmentId); return h('tr', {},
                    h('td', { text: app.mdLabel(e.date) }), h('td', { text: app.localTime(e.ts) }), h('td', { class: 'left', text: a ? aLabel(c, a) : '（已刪除）' }),
                    h('td', { text: fieldName(e.field) }), h('td', { text: `${label(e.field, e.prev)} → ${label(e.field, e.value)}` }), h('td', { class: 'muted', text: e.reason || '' })); })
                    : h('tr', {}, h('td', { colspan: '6', class: 'muted', text: '還沒有作業紀錄' }))))),
            h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-primary', text: '關閉', onclick: () => studentModal.close() })));
        studentModal.open();
    };

    // ---------------------------------------------------------------- statistics (teacher)
    const statsModal = makeModal('hw-stats-modal', { wide: true, label: '作業統計' });
    const openStats = (c, days = 30) => {
        refreshRecords(c);
        const from = app.addDays(app.localDate(), -days + 1);
        const list = assignmentsOf(c).filter(a => !a.archived && a.assignedDate >= from);
        const students = app.studentsOf(c.id); const sids = students.map(s => s.id);
        const byType = new Map();
        for (const a of list) {
            const st = assignmentStats(records, a.id, sids);
            const t = byType.get(a.typeId) || { n: 0, submitted: 0, expected: 0, missing: 0, needs: 0, done: 0, late: 0 };
            t.n++; t.submitted += st.submitted; t.expected += st.expected; t.missing += st.missing; t.needs += st.needs; t.done += st.done; t.late += st.late;
            byType.set(a.typeId, t);
        }
        // 主人 2026-12-11：統計加「作業愛心」欄（這段期間加上、仍然有效的自動愛心）
        const heartCount = new Map();
        for (const it of homeworkHeartItems({ classId: c.id, events: app.S.events, hwEvents: app.S.hwEvents, fromDate: from })) heartCount.set(it.studentId, (heartCount.get(it.studentId) || 0) + 1);
        const perStudent = students.map(s => {
            const r = { s, missing: 0, late: 0, needs: 0, done: 0, hearts: heartCount.get(String(s.id)) || 0 };
            list.forEach(a => { const x = getRecord(records, a.id, s.id); if (x.submission === 'missing') r.missing++; if (x.late) r.late++; if (x.correction === 'needs') r.needs++; if (x.correction === 'done') r.done++; });
            return r;
        });
        const ratio = (a, b) => pct(b ? a / b : null);
        fill(statsModal.card, 
            h('h2', { text: `📊 作業統計（近 ${days} 天，${list.length} 份）` }),
            h('div', { class: 'hw-toolbar' }, [7, 30, 90].map(d => h('button', { class: 'btn ' + (d === days ? 'btn-primary' : 'btn-secondary'), text: `近 ${d} 天`, onclick: () => openStats(c, d) })),
                h('span', { class: 'spacer' }),
                h('button', { class: 'btn btn-secondary', text: '⬇ CSV', onclick: () => exportCSV(c, list, students) })),
            h('h3', { class: 'section-title', text: '依類別（匿名）' }),
            h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' },
                h('thead', {}, h('tr', {}, ['類別', '份數', '繳交率', '補交', '訂正完成率'].map(t => h('th', { text: t })))),
                h('tbody', {}, [...byType].map(([tid, t]) => h('tr', {}, h('td', { class: 'left', text: typeName(c, tid) }), h('td', { text: t.n }),
                    h('td', { text: ratio(t.submitted, t.expected) }), h('td', { text: t.late }), h('td', { text: ratio(t.done, t.done + t.needs) })))))),
            h('h3', { class: 'section-title', text: '個人（僅限教師）' }),
            h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' },
                h('thead', {}, h('tr', {}, ['座號', '姓名', '目前未交', '補交次數', '待訂正', '已訂正', '作業愛心'].map(t => h('th', { text: t })))),
                h('tbody', {}, perStudent.map(r => h('tr', {}, h('td', { text: r.s.seat ?? '' }), h('td', { class: 'left', text: r.s.name }),
                    h('td', { text: r.missing }), h('td', { text: r.late }), h('td', { text: r.needs }), h('td', { text: r.done }), h('td', { class: 'hw-stat-hearts', text: r.hearts })))))),
            h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-primary', text: '關閉', onclick: () => statsModal.close() })));
        statsModal.open();
    };
    const exportCSV = (c, list, students) => {
        const rows = [['指派日期', '期限', '類別', '範圍', '座號', '姓名', '繳交', '交件日', '補交', '訂正', '訂正完成時間', '作業愛心']];
        const cellHearts = new Map();
        for (const it of homeworkHeartItems({ classId: c.id, events: app.S.events, hwEvents: app.S.hwEvents })) if (it.assignmentId) { const k = `${it.assignmentId}|${it.studentId}`; cellHearts.set(k, (cellHearts.get(k) || 0) + 1); }
        for (const a of list) for (const s of students) {
            const r = getRecord(records, a.id, s.id);
            rows.push([a.assignedDate, a.dueDate || '', typeName(c, a.typeId), a.title, s.seat ?? '', s.name, SUBMISSION[r.submission], r.submittedDate || '', r.late ? '是' : '',
                r.correction ? CORRECTION[r.correction] : '', r.correctedAt ? `${app.localDate(r.correctedAt)} ${app.localTime(r.correctedAt)}` : '', cellHearts.get(`${a.id}|${s.id}`) || 0]);
        }
        app.downloadCSV(`${c.name}_作業紀錄_${app.stampForFile()}.csv`, rows);
    };

    // ---------------------------------------------------------------- settings (types + reward rule)
    const settingsModal = makeModal('hw-settings-modal', { label: '作業設定' });
    const openSettings = (c) => {
        const used = (tid) => assignmentsOf(c).filter(a => a.typeId === tid).length;
        const rows = c.hwTypes.map(t => h('div', { class: 'label-row hw-type-row', dataset: { tid: t.id } },
            h('input', { type: 'text', value: t.name, maxlength: '10', 'aria-label': '類別名稱', class: 'hwt-name' }),
            h('label', { class: 'inline-check' }, h('input', { type: 'checkbox', class: 'hwt-active', checked: t.active ? true : null }), ' 使用中'),
            h('span', { class: 'muted', text: t.builtin ? '預設' : (used(t.id) ? `${used(t.id)} 份` : '自訂') }),
            !t.builtin && !used(t.id) ? h('button', { class: 'btn btn-secondary', text: '✕', title: '刪除這個類別', onclick: (e) => { e.currentTarget.parentElement.dataset.delete = '1'; e.currentTarget.parentElement.hidden = true; } }) : null));
        const newName = h('input', { type: 'text', id: 'hwt-new', maxlength: '10', placeholder: '新類別名稱' });
        const rewardOn = h('input', { type: 'checkbox', id: 'hw-reward-on', checked: c.hwReward?.enabled ? true : null });
        const rewardXp = h('input', { type: 'number', id: 'hw-reward-xp', min: '1', max: '50', value: c.hwReward?.xp ?? 5, style: 'max-width:5em' });
        const ah = c.hwAutoHeart || {};
        const autoOn = h('input', { type: 'checkbox', id: 'hw-auto-on', checked: ah.enabled !== false ? true : null });
        const autoHours = h('input', { type: 'number', id: 'hw-auto-hours', min: '1', max: '168', value: ah.hours ?? 24, style: 'max-width:5em' });
        const seatsOn = h('input', { type: 'checkbox', id: 'hw-show-seats', checked: showSeats(c) ? true : null });
        const autoHolidays = h('textarea', { id: 'hw-auto-holidays', rows: '3', placeholder: '2027-01-01', text: (ah.holidays || []).join('\n') });
        fill(settingsModal.card, 
            h('h2', { text: '⚙️ 作業設定' }),
            h('h3', { class: 'hw-sec', text: '📚 作業類別' }),
            h('p', { class: 'modal-sub', text: '預設類別不能刪除，可以停用；已有作業的類別只能停用，歷史紀錄會保留。' }),
            h('div', { id: 'hwt-rows' }, rows),
            h('div', { class: 'label-row' }, newName, h('button', { class: 'btn btn-secondary', text: '＋ 新增類別', onclick: () => {
                try { const t = addHwType(c, newName.value, `hwt-${app.uid()}`); c.hwTypes = c.hwTypes.filter(x => x.id !== t.id); pendingAdds.push(t);
                    settingsModal.card.querySelector('#hwt-rows').append(h('div', { class: 'label-row hw-type-row', dataset: { tid: t.id, isNew: '1' } },
                        h('input', { type: 'text', value: t.name, maxlength: '10', class: 'hwt-name', 'aria-label': '類別名稱' }),
                        h('label', { class: 'inline-check' }, h('input', { type: 'checkbox', class: 'hwt-active', checked: true }), ' 使用中'),
                        h('span', { class: 'muted', text: '新增' })));
                    newName.value = '';
                } catch (err) { alert(err.message); }
            } })),
            h('h3', { class: 'hw-sec', text: '📽️ 班級畫面' }),
            h('p', { class: 'modal-sub', text: '在作業卡片上列出「還沒交」和「還沒訂正」同學的座號（不顯示姓名），學生看投影就知道自己要補什麼。' }),
            h('label', { class: 'inline-check' }, seatsOn, ' 班級畫面顯示座號名單'),
            h('h3', { class: 'hw-sec', text: '🎉 正向獎勵（預設關閉）' }),
            h('p', { class: 'modal-sub', text: '作業預設不影響個人分數或 XP。開啟後，某份作業「應交的同學全部交齊」時，老師可以按按鈕頒發全班 XP（不會因個別同學未交而扣分）。' }),
            h('label', { class: 'inline-check' }, rewardOn, ' 開啟「全班交齊」獎勵，每份作業全班 XP +', rewardXp),
            h('h3', { class: 'hw-sec', text: '❤️ 逾期自動愛心' }),
            h('p', { class: 'modal-sub', text: '只有兩種情況會自動加愛心：①作業有期限、期限過了且被登記「未繳交」，從「期限過了」和「登記未繳交」較晚的時間起算；②被登記「未訂正」後，滿一個上課日仍未消除。起算後每滿設定的時數加一顆，只算上課日（週六、週日和下面的放假日不算）。沒有期限的作業不會因為未繳交加愛心。之後補交或訂正，已加的愛心會保留、不再繼續加，可以在學生卡片上手動消除。請假、生病時可以在作業格子裡「⏸ 延長時間」，延長期間不計時。關閉後再打開，從重新打開的時候起算，不補算關閉期間。' }),
            h('label', { class: 'inline-check' }, autoOn, ' 開啟，每滿 ', autoHours, ' 小時（上課日）加一顆愛心'),
            h('div', { class: 'field' }, h('label', { for: 'hw-auto-holidays', text: '放假日（不計時）：每行一個日期，例如 2027-01-01' }), autoHolidays),
            h('div', { class: 'modal-actions' },
                h('button', { class: 'btn btn-secondary', text: '取消', onclick: () => settingsModal.close() }),
                h('button', { class: 'btn btn-primary', id: 'hw-settings-ok', text: '儲存', onclick: async () => {
                    try {
                        const next = { ...c, hwTypes: c.hwTypes.map(t => ({ ...t })) };
                        pendingAdds.forEach(t => next.hwTypes.push({ ...t }));
                        for (const row of settingsModal.card.querySelectorAll('.hw-type-row')) {
                            const tid = row.dataset.tid;
                            if (row.dataset.delete) {
                                const ok = canDeleteHwType(next, tid, assignmentsOf(c));
                                if (!ok.ok) throw new Error(ok.why);
                                next.hwTypes = next.hwTypes.filter(t => t.id !== tid); continue;
                            }
                            renameHwType(next, tid, row.querySelector('.hwt-name').value);
                            setHwTypeActive(next, tid, row.querySelector('.hwt-active').checked);
                        }
                        const xp = parseInt(rewardXp.value, 10);
                        if (rewardOn.checked && !(xp >= 1 && xp <= 50)) throw new Error('獎勵 XP 請輸入 1–50');
                        const hours = parseInt(autoHours.value, 10);
                        if (autoOn.checked && !(hours >= 1 && hours <= 168)) throw new Error('自動愛心的時數請輸入 1–168');
                        const holidays = [...new Set(autoHolidays.value.split(/[\s,，、]+/).map(x => x.trim()).filter(Boolean))];
                        const badDay = holidays.find(d => !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`)));
                        if (badDay) throw new Error(`放假日格式不正確：${badDay}（請用 2027-01-01 這種格式）`);
                        const wasOn = c.hwAutoHeart?.enabled !== false;
                        c.hwTypes = next.hwTypes; c.hwReward = { enabled: rewardOn.checked, xp: xp >= 1 ? xp : 5 };
                        c.hwShowSeats = seatsOn.checked;
                        // 重新開啟時從現在開始算（關閉期間不補記）
                        const prevAh = c.hwAutoHeart || {};
                        const since = autoOn.checked && !wasOn ? Date.now() : (prevAh.since ?? Date.now());
                        // skipBefore：升級前就在等待的舊資料永遠不算（沒有這個欄位的舊班級＝原本的 since）
                        c.hwAutoHeart = { enabled: autoOn.checked, hours: hours >= 1 ? hours : 24, holidays: holidays.sort(), since, skipBefore: prevAh.skipBefore ?? prevAh.since ?? since };
                        pendingAdds.length = 0;
                        await app.saveClass(c);
                        settingsModal.close(); render(c); app.notify('作業設定已儲存');
                    } catch (err) { alert(err.message); }
                } })));
        pendingAdds.length = 0;
        settingsModal.open();
    };
    const pendingAdds = [];

    return {
        render,
        /** 離開分頁或切換班級：回到投影安全模式 */
        reset: () => { teacherView = false; overviewMode = 'daily'; summaryGroup = 'student'; selected.clear(); showArchived = false; },
        setDate: (d) => { date = d; },
    };
};
