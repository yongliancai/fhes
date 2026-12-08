import { h, fill, makeModal } from './dom.js';
import { planScoreBatch, editableScore, scoreValue, scoreChild, OCCUPIED_SCORE_MESSAGE } from '../core/score-operations.js';

export const initScoreUI = app => {
    const modal = makeModal('score-operation-modal', { wide: true, label: '加扣分與紀錄更正' });
    let opener = null;
    const close = modal.close;
    modal.close = () => { close(); if (opener?.isConnected) opener.focus(); };
    modal.el.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.stopPropagation(); modal.close(); }
        if (e.key !== 'Tab') return;
        const controls = [...modal.card.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')];
        const first = controls[0], last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    });
    let fixedN = 1;
    const button = (text, onclick, id) => h('button', { class: 'btn btn-secondary', text, onclick, id });
    const field = (text, el) => h('label', { class: 'phase-field' }, text, el);
    const error = () => h('p', { id: 'score-error', role: 'alert' });
    const showError = err => { modal.card.querySelector('#score-error').textContent = err.message; };
    const submit = async (btn, fn) => {
        if (btn.disabled) return;
        btn.disabled = true;
        try { await fn(); modal.close(); app.refresh(); app.notify('已儲存分數紀錄'); }
        catch (err) { showError(err); btn.disabled = false; }
    };
    const rows = plan => h('ul', { class: 'phase-preview' }, plan.rows.map(r => h('li', { text: `${r.label}：${r.before} → ${r.after}（${r.delta > 0 ? '+' : ''}${r.delta}）${r.after < 0 ? '，餘額將為負數' : ''}` })));
    const open = (classId, scope = 'student', targetId = '', draft = null) => {
        if (!modal.el.classList.contains('visible')) opener = document.activeElement;
        const cls = app.S.classes.find(c => c.id === classId && !c.deleted);
        if (!cls) return;
        const scopeEl = h('select', { id: 'score-scope' }, [['student', '單一學生'], ['group', '單一小隊'], ['allStudents', '全班每位學生'], ['allGroups', '所有小隊']].map(([value, text]) => h('option', { value, text })));
        scopeEl.value = scope;
        const target = h('select', { id: 'score-target' });
        const amount = h('input', { id: 'score-amount', type: 'number', min: 1, step: 1, value: fixedN, inputmode: 'numeric' });
        const dir = h('select', { id: 'score-direction' }, h('option', { value: 1, text: '加分 ＋' }), h('option', { value: -1, text: '扣分 −' }));
        const reason = h('input', { id: 'score-reason', maxlength: 200, list: 'score-reason-options' });
        if (draft) { dir.value = String(draft.direction); reason.value = draft.reason; }
        const populate = () => {
            const personal = ['student', 'allStudents'].includes(scopeEl.value);
            fill(target, personal ? app.studentsOf(classId).map(s => h('option', { value: s.id, text: `${s.seat ?? ''}號 ${s.name}` })) : Array.from({ length: cls.groupCount || 4 }, (_, i) => h('option', { value: i + 1, text: `第 ${i + 1} 小隊` })));
            if (targetId) target.value = targetId;
            if (!target.value && target.options.length) target.selectedIndex = 0;
            target.disabled = scopeEl.value.startsWith('all');
        };
        scopeEl.addEventListener('change', populate); populate();
        fill(modal.card, h('h2', { text: `${cls.name} · 加扣分` }), field('範圍', scopeEl), field('對象', target), field('動作', dir), field('每人／每隊固定量（正整數）', amount), field('原因（選填）', reason),
            h('datalist', { id: 'score-reason-options' }, (cls.scoreReasons || []).map(value => h('option', { value }))),
            h('p', { text: '個人、小隊分開記帳；愛心不變。有效正向分數依原規則計入 XP，扣分可使餘額為負數。' }), error(),
            h('div', { class: 'modal-actions' }, button('取消', () => modal.close()), button('下一步：核對', () => {
                try {
                    const plan = planScoreBatch({ cls: app.S.classes.find(c => c.id === classId), students: app.S.students, events: app.S.events, scope: scopeEl.value, targetId: target.value, amount: Number(amount.value), direction: Number(dir.value), reason: reason.value });
                    fixedN = plan.amount;
                    const commit = button('確認提交', () => submit(commit, () => app.commitBatch(plan)), 'score-commit');
                    fill(modal.card, h('h2', { text: '確認加扣分' }), h('p', { text: `${cls.name} · ${plan.rows.length} ${plan.rows[0].targetType === 'student' ? '人' : '隊'}，每位／隊 ${plan.amount * plan.direction} 分，總影響 ${plan.amount * plan.direction * plan.rows.length} 分` }), h('p', { text: `原因：${plan.reason || '未填'}。對象與資料已鎖定；如有變更需重新核對。` }), rows(plan), error(), h('div', { class: 'modal-actions' }, button('返回修改', () => open(classId, scopeEl.value, target.value, plan)), commit));
                    commit.focus();
                } catch (err) { showError(err); }
            }, 'score-next')));
        modal.open(); scopeEl.focus();
    };
    const edit = e => {
        if (!modal.el.classList.contains('visible')) opener = document.activeElement;
        const mode = h('select', { id: 'score-edit-mode' }, h('option', { value: 'correct', text: '修正分數' }), h('option', { value: 'revoke', text: '撤銷此筆' }));
        const value = scoreValue(e);
        const editable = editableScore(e, app.S.events);
        const delta = h('input', { id: 'score-edit-delta', type: 'number', step: 1, value });
        const reason = h('input', { id: 'score-edit-reason', maxlength: 200 });
        const current = app.balance(e);
        const preview = h('p', { id: 'score-edit-preview' });
        const update = () => { const next = mode.value === 'revoke' ? 0 : Number(delta.value); preview.textContent = `此帳目前 ${current} 分；此筆 ${value} → ${next}，差額 ${next - value}，處理後 ${current + next - value} 分。後來紀錄不變；負數餘額保留。`; delta.disabled = mode.value === 'revoke'; };
        mode.addEventListener('change', update); delta.addEventListener('input', update); update();
        const commit = button('確認更正／撤銷', () => {
            const next = mode.value === 'revoke' ? null : Number(delta.value);
            if (!reason.value.trim() || (next !== null && (!Number.isSafeInteger(next) || !next))) { showError(new Error('請填寫原因與不為零的整數。')); return; }
            if (!confirm(`確認${mode.value === 'revoke' ? '撤銷' : '更正'}？\n${preview.textContent}\n原因：${reason.value.trim()}`)) return;
            submit(commit, () => app.revise(e, next, reason.value.trim()));
        }, 'score-edit-commit');
        const ids = new Set([e.id]); let size;
        do { size = ids.size; for (const x of app.S.events) { const parent = x.undoOf || x.correctionOf; if (parent && (ids.has(x.id) || ids.has(parent))) { ids.add(x.id); ids.add(parent); } } } while (size !== ids.size);
        const trail = app.S.events.filter(x => ids.has(x.id)).sort((a, b) => a.ts - b.ts);
        fill(modal.card, h('h2', { text: `${app.targetName(e)} · 分數紀錄` }), h('p', { text: `原紀錄：${e.delta} 分，${e.reason || '未填原因'}，${app.localDateTime(e.ts)}${e.redeem ? '；原兌換成交內容保留' : ''}` }),
            h('ul', {}, trail.map(x => h('li', { text: `${x.id} · ${x.delta} 分${x.undone || x.revoked ? '（已處理）' : ''}${x.correction ? `；${x.correction.from} → ${x.correction.to}，${x.correction.reason}，${app.localDateTime(x.correction.at)}` : ''}${x.revisionResolution ? `；失配後續已處理，不計分／XP：${x.revisionResolution.reason}，${app.localDateTime(x.revisionResolution.at)}` : ''}` }))),
            editable ? [field('操作', mode), field('改成（正負整數）', delta), field('操作原因（必填）', reason), preview] : h('p', { id: 'score-edit-refusal', text: scoreChild(e, app.S.events) ? OCCUPIED_SCORE_MESSAGE : '此筆已處理或不允許修改；軌跡保留。' }), error(),
            h('div', { class: 'modal-actions' }, button('關閉', () => modal.close()), editable ? commit : null));
        modal.open();
        (editable ? mode : modal.card.querySelector('button')).focus();
    };
    return { open, edit };
};
