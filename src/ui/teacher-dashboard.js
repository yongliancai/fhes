import { h, fill } from './dom.js';
import { isCounted } from '../core/score.js';
import { scoreRevisionView } from '../core/score-revisions.js';
import { projectRecords, followUpLists } from '../core/homework.js';

export const initTeacherDashboard = app => {
    const root = document.getElementById('teacher-overview');
    let selected = null;
    let projection = false;
    const btn = (text, onclick, extra = {}) => h('button', { class: 'btn btn-secondary', text, onclick, ...extra });
    const isActive = () => root.closest('.app-screen').classList.contains('active');
    let stale = false;
    const render = () => {
        stale = false;
        const classes = app.aliveClasses();
        const cls = classes.find(c => c.id === selected) || classes.find(c => c.id === app.S.meta.recentClassId) || classes[0];
        selected = cls?.id || null;
        const appScreen = root.closest('.app-screen');
        appScreen.classList.toggle('phase-projection', projection);
        appScreen.classList.toggle('sp-projection', projection);
        const chooser = h('select', { id: 'overview-class', 'aria-label': '今日總覽班級', onchange: async e => { selected = e.target.value; await app.setMeta('recentClassId', selected); render(); } }, classes.map(c => h('option', { value: c.id, text: c.name })));
        if (selected) chooser.value = selected;
        const issues = scoreRevisionView(app.S.events).issues.filter(i => i.classId === cls?.id);
        if (issues.length) projection = false;
        appScreen.classList.toggle('phase-projection', projection);
        appScreen.classList.toggle('sp-projection', projection);
        const top = h('div', { class: 'phase-top' }, h('div', {}, h('h2', { text: '今日總覽' }), h('p', { text: `${app.localDate()} · 台北時間` })),
            cls ? h('label', { class: 'phase-private' }, '班級 ', chooser) : null,
            btn(projection ? '退出投影閱讀' : '投影閱讀', () => { projection = !projection; render(); }, { id: 'overview-project', disabled: issues.length > 0 }));
        if (!cls) { fill(root, top, h('div', { class: 'phase-card' }, h('h3', { text: '尚未建立班級' }), h('p', { text: '先建立班級，或從備份與 Google 雲端載入。' }), btn('建立班級', app.addClass), btn('管理與備份', app.manage))); return; }
        const students = app.studentsOf(cls.id);
        const events = app.S.events.filter(e => e.classId === cls.id);
        const todayDate = app.localDate();   // 只算一次：每筆都呼叫會重跑 Intl 日期格式化
        const today = events.filter(e => e.date === todayDate && isCounted(e) && (!e.undoOf || (e.correction && e.correction.to !== 0)) && !e.undone && !e.revoked && e.kind === 'score');
        const pending = events.filter(e => e.status === 'pending' && !e.undone).length;
        const assignments = app.S.hwAssignments.filter(a => a.classId === cls.id && !a.archived);
        const follow = followUpLists(projectRecords(app.S.hwEvents.filter(e => e.classId === cls.id), assignments), assignments, students.map(s => s.id));
        const homework = follow.missing.length + follow.needs.length;
        const metric = (title, value, note, privateOnly = false) => h('section', { class: `phase-card phase-metric${privateOnly ? ' phase-private' : ''}` }, h('span', { text: title }), h('strong', { text: value }), h('small', { text: note }));
        const go = tab => app.enter(cls.id, tab);
        fill(root, top,
            issues.length ? h('p', { id: 'overview-revision-warning', role: 'alert', text: `分數更正鏈需處理 ${issues.length} 筆：${issues.map(i => `${i.id} ← ${i.sourceId}（${i.reason}）`).join('；')}。失配後續不計分／XP；只暫停受影響對象，其他人可計分與結算。本班投影與發布待處理完才開放。請先備份，再從同步詳情核對並標記已處理，所有原事件保留。` }) : null,
            h('div', { class: 'phase-metrics' }, metric('今日加扣分操作', new Set(today.map(e => e.batchId || e.id)).size, '批次以一次操作計'), metric('小隊合作', `${cls.groupCount || 4} 隊`, '小隊分數與個人分數分帳'), metric('待處理', `${homework + pending} 項`, `作業 ${homework} 筆、秩序 ${pending} 筆`, true)),
            h('div', { class: 'phase-columns' },
                h('section', { class: 'phase-card phase-private' }, h('div', { class: 'phase-top' }, h('h3', { text: '快速肯定' }), btn('學生與提醒 →', () => go('students'))),
                    students.length ? h('div', { class: 'phase-quick-grid' }, students.slice(0, 6).map(s => h('div', { class: 'phase-quick' }, h('div', {}, h('b', { text: `${s.seat ?? ''}號 ${s.name}` }), h('small', { text: `${s.group ? `第 ${s.group} 小隊` : '尚未分隊'} · ${app.getTotal(s.id).score} 可用分數` })), btn('+1', async e => { const button = e.currentTarget; button.disabled = true; try { await app.quickPlus(cls.id, s.id); render(); } catch (err) { app.notify(err.message); button.disabled = false; } }, { 'aria-label': `${s.seat ?? ''}號加 1 分` })))) : h('p', { text: '這個班級尚無學生。請新增學生或貼上名單。' }),
                    h('div', { class: 'phase-links' }, btn('＋ 加扣分', () => app.score(cls.id, 'student'), { id: 'overview-score' }), btn('全班每人 ±N', () => app.score(cls.id, 'allStudents')), btn('所有小隊 ±N', () => app.score(cls.id, 'allGroups')))),
                h('section', { class: 'phase-card' }, h('div', { class: 'phase-top' }, h('h3', { text: '小隊分數排行' }), btn('小隊加扣分', () => app.score(cls.id, 'group'), { class: 'btn btn-secondary phase-private' })),
                    h('ol', { class: 'phase-team-list' }, Array.from({ length: cls.groupCount || 4 }, (_, i) => ({ group: i + 1, score: app.getGroupTotal(cls.id, i + 1) })).sort((a, b) => b.score - a.score).map(g => h('li', {}, h('span', { text: `第 ${g.group} 小隊` }), h('strong', { text: `${g.score} 分` })))), h('small', { text: '小隊分數，不是 XP。' }))),
            h('nav', { class: 'phase-links phase-private', 'aria-label': '老師常用入口' }, btn(`作業與待處理（${homework}）`, () => go('homework')), btn(`秩序待確認（${pending}）`, () => app.pending(cls.id)), btn('排名與紀錄', () => go('history')), btn('圖鑑與園區', () => go('collection')), btn('管理與備份', app.manage)),
            students.length ? null : h('div', { class: 'phase-private' }, btn('新增學生／貼上名單', () => go('students'))));
    };
    return { render,
        /** 資料變動：總覽沒有顯示時只記下來，切回總覽時再畫 */
        refresh: () => { if (isActive()) render(); else stale = true; },
        shown: () => { if (stale) render(); },
        select: id => { selected = id; } };
};
