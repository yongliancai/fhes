// Observed per-device declarations, not proof of physical devices or remote code.
export const TEACHER_APP_VERSION = 'v6.2.1';
const parts = value => {
    const m = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/.exec(String(value || ''));
    if (!m) return null;
    const p = [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
    return p.every(Number.isSafeInteger) ? p : null;
};
export const compareAppVersions = (a, b) => {
    const x = parts(a), y = parts(b); if (!x || !y) return null;
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
};
export const observeDeviceVersions = (previous, rows, spreadsheetId) => {
    const devices = new Map((previous && previous.spreadsheetId === spreadsheetId ? previous.devices || [] : []).map(d => [d.id, d]));
    for (const row of rows) {
        const id = String(row.id), old = devices.get(id);
        const order = row.deleted ? null : compareAppVersions(row.appVersion, TEACHER_APP_VERSION);
        const rev = Number.isSafeInteger(row.rev) && row.rev > 0 ? row.rev : 0;
        const ownReceipt = row.sourceDevice === id && rev > 0 && !row.deleted;
        const blocked = order !== null && order < 0 ? true : old?.blocked ? !(order !== null && order >= 0 && ownReceipt && rev > old.blockedRev) : false;
        devices.set(id, { ...old, ...row, id, blocked, oldVersion: order !== null && order < 0 ? row.appVersion : old?.oldVersion, blockedRev: blocked ? Math.max(old?.blockedRev || 0, rev) : old?.blockedRev || 0, unknown: order === null || !ownReceipt });
    }
    return { spreadsheetId, devices: [...devices.values()].sort((a, b) => a.id.localeCompare(b.id)) };
};
export const deviceVersionStatus = (state, spreadsheetId) => {
    const devices = state && state.spreadsheetId === spreadsheetId ? state.devices || [] : [];
    const blocked = devices.filter(d => d.blocked), unknown = devices.filter(d => d.unknown);
    const describe = d => `${d.name || d.id}（${d.id}，版本 ${d.appVersion || '未標記'}${d.blocked && d.oldVersion ? `，曾見舊版 ${d.oldVersion}` : ''}，列版本 ${d.rev || '未知'}，寫入裝置 ${d.sourceDevice || '未知'}）`;
    const message = blocked.length
        ? `曾偵測到舊版裝置，尚缺有效升級收據，暫停這台新版的學生系統發布：${blocked.map(describe).join('；')}。舊裝置須先升級到 ${TEACHER_APP_VERSION} 或以上，再由該裝置自行同步；需要它自己寫入較新的列版本才能解除，本機更新標記不能代替。`
        : unknown.length || !devices.length
            ? `尚無足夠版本證據確認所有裝置已升級${unknown.length ? `：${unknown.map(describe).join('；')}` : ''}。未標記資料維持既有發布；舊裝置仍須先升級再同步，未被觀察到或仍跑舊程式的發布無法攔截。`
            : `已觀察的裝置版本均達 ${TEACHER_APP_VERSION}；這只是同份試算表的版本收據，不能保證未被觀察到的裝置或攔截舊程式發布。`;
    return { blocked, unknown, message };
};
export const assertDeviceVersions = (state, spreadsheetId) => {
    const status = deviceVersionStatus(state, spreadsheetId);
    if (status.blocked.length) throw new Error(status.message);
    return status;
};
