// 這個帳號目前以哪裡當雲端正本（純函式）。試算表和主機不可以同時雙向同步，會互相覆蓋。
//   sync.spreadsheetId 有值           → 正本是試算表；sync.host === 'copy' 時主機只收副本
//   沒有試算表而且 sync.host === 'main' → 正本是主機
export const HOST_TARGET = 'teacher-host';
/** hostOn：這個版本有沒有設定主機網址；沒有就完全當作沒有主機（退回方式） */
export const hostMode = (sync, hostOn) => !hostOn || !sync?.host ? null : sync.spreadsheetId ? 'copy' : sync.host === 'main' ? 'main' : null;
export const syncTarget = (sync, hostOn) => sync?.spreadsheetId || (hostMode(sync, hostOn) === 'main' ? HOST_TARGET : null);

/** 自由文字裡出現學生姓名的筆數（主機只收座號；這些文字不會自動移除，先提醒老師） */
export const textsWithNames = (state) => {
    const names = [...new Set((state.students || []).map(s => String(s.name || '').trim()).filter(n => [...n].length >= 2 && !/^\d+號$/.test(n)))];
    if (!names.length) return 0;
    const has = (...texts) => texts.some(t => typeof t === 'string' && t && names.some(n => t.includes(n)));
    const count = (list, f) => (list || []).filter(e => has(...f(e))).length;
    return count(state.events, e => [e.reason, e.reviewNote]) + count(state.hwAssignments, a => [a.title, a.note]) + count(state.hwEvents, e => [e.reason])
        + count(state.xpEvents, x => [x.reason]) + count(state.grants, g => [g.note, g.revokeNote]) + count(state.specialItems, s => [s.name, s.note]);
};
