// Observed per-device declarations, not proof of physical devices or remote code.
import { entityHash } from './ids.js';
export const TEACHER_APP_VERSION = 'v6.2.2';
export const RETIRED_DEVICE_PREFIX = 'retiredDevice|';
export const versionReceipt = d => ({ id: d.id, name: d.name || '', appVersion: d.appVersion || null, rev: d.rev || 0, sourceDevice: d.sourceDevice || null, at: d.at || null, lastSyncAt: Number.isSafeInteger(d.lastSyncAt) && d.lastSyncAt > 0 && d.lastSyncAt <= 8640000000000000 ? d.lastSyncAt : null, deleted: !!d.deleted });
const retirementId = v => `${RETIRED_DEVICE_PREFIX}${v.spreadsheetId}|${v.deviceId}|${v.receipt.rev}|${entityHash(v.receipt)}|${v.byDevice}`;
export const isDeviceRetirement = (e, sheet) => {
    const v = e?.retirement;
    return !!v && v.version === 1 && v.spreadsheetId === sheet && typeof v.deviceId === 'string' && typeof v.byDevice === 'string' && !!v.byDevice && Number.isSafeInteger(v.at) && v.at > 0 && v.receipt?.id === v.deviceId && Number.isSafeInteger(v.receipt.rev) && v.receipt.rev > 0 && entityHash(versionReceipt(v.receipt)) === entityHash(v.receipt) && e.id === retirementId(v);
};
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
        if (old && rev < old.rev) continue;
        // Earlier app observations did not retain reported sync time. Learning
        // that optional field is not a contradiction in the same remote row.
        const previousReceipt = old && versionReceipt(Object.hasOwn(old, 'lastSyncAt') ? old : { ...old, lastSyncAt: row.lastSyncAt });
        const ambiguous = !!old && rev === old.rev && (old.ambiguous || entityHash(versionReceipt({ ...row, id })) !== entityHash(previousReceipt));
        const ownReceipt = row.sourceDevice === id && rev > 0 && !row.deleted;
        const blocked = order !== null && order < 0 ? true : old?.blocked ? !(order !== null && order >= 0 && ownReceipt && rev > old.blockedRev) : false;
        devices.set(id, { ...old, ...row, ...(Object.hasOwn(row, 'lastSyncAt') ? { lastSyncAt: versionReceipt(row).lastSyncAt } : {}), id, ambiguous, blocked, oldVersion: order !== null && order < 0 ? row.appVersion : old?.oldVersion, blockedRev: blocked ? Math.max(old?.blockedRev || 0, rev) : old?.blockedRev || 0, unknown: order === null || !ownReceipt });
    }
    return { spreadsheetId, devices: [...devices.values()].sort((a, b) => a.id.localeCompare(b.id)) };
};
export const deviceVersionStatus = (state, spreadsheetId, peers = []) => {
    const devices = state && state.spreadsheetId === spreadsheetId ? state.devices || [] : [];
    const retirements = peers.filter(e => isDeviceRetirement(e, spreadsheetId));
    const retired = devices.filter(d => d.blocked && !d.ambiguous && d.rev === d.blockedRev && retirements.some(e => e.retirement.deviceId === d.id && entityHash(e.retirement.receipt) === entityHash(versionReceipt(d))));
    const blocked = devices.filter(d => d.blocked && !retired.includes(d)), unknown = devices.filter(d => d.unknown && !retired.includes(d));
    const describe = d => `${d.name || d.id}（${d.id}，版本 ${d.appVersion || '未標記'}${d.blocked && d.oldVersion ? `，曾見舊版 ${d.oldVersion}` : ''}，列版本 ${d.rev || '未知'}，寫入裝置 ${d.sourceDevice || '未知'}）`;
    const details = blocked.length
        ? `曾偵測到舊版裝置，尚缺有效升級收據，暫停這台新版的學生系統發布：${blocked.map(describe).join('；')}。舊裝置須先升級到 ${TEACHER_APP_VERSION} 或以上，再由該裝置自行同步；需要它自己寫入較新的列版本才能解除，本機更新標記不能代替。`
        : unknown.length || !devices.length
            ? `尚無足夠版本證據確認所有裝置已升級${unknown.length ? `：${unknown.map(describe).join('；')}` : ''}。未標記資料維持既有發布；舊裝置仍須先升級再同步，未被觀察到或仍跑舊程式的發布無法攔截。`
            : retired.length ? `已確認 ${retired.length} 台舊裝置停用，原始收據仍保留；較新舊版回流會重新封鎖。無法攔截舊程式或未被觀察到的發布。`
                : `已觀察的裝置版本均達 ${TEACHER_APP_VERSION}；這只是同份試算表的版本收據，不能保證未被觀察到的裝置或攔截舊程式發布。`;
    const names = blocked.slice(0, 3).map(d => d.name || '未命名裝置').join('、');
    const message = blocked.length ? `有 ${blocked.length} 台舊版裝置待處理：${names}${blocked.length > 3 ? '等' : ''}。舊裝置須先升級，或在同步詳情確認停用；已暫停學生發布。`
        : unknown.length || !devices.length ? '尚無足夠版本證據；未標記資料維持既有發布，請在同步詳情核對。'
            : `目前沒有待處理的舊版裝置${retired.length ? `（已停用 ${retired.length} 台）` : ''}。`;
    return { blocked, unknown, retired, retirements, devices, message, details, attention: blocked.length ? `${blocked.length} 台舊裝置待處理：${names}${blocked.length > 3 ? '等' : ''}` : '' };
};
export const assertDeviceVersions = (state, spreadsheetId, peers = []) => {
    const status = deviceVersionStatus(state, spreadsheetId, peers);
    if (status.blocked.length) throw new Error(status.message);
    return status;
};

export const planDeviceRetirement = (state, sheet, id) => {
    const d = state?.spreadsheetId === sheet && state.devices?.find(d => d.id === id);
    if (!sheet || !d?.blocked || !d.rev || d.rev !== d.blockedRev || d.ambiguous) throw new Error('裝置收據不足或已變更，請先同步並重新核對。');
    return { spreadsheetId: sheet, deviceId: id, receipt: versionReceipt(d) };
};
export const applyDeviceRetirement = (state, sheet, peers, plan, { confirmed, now, byDevice }) => {
    if (!confirmed) return peers;
    const current = planDeviceRetirement(state, sheet, plan.deviceId);
    if (entityHash(current) !== entityHash(plan)) throw new Error('裝置收據或試算表已變更，請重新預覽停用。');
    const value = { version: 1, ...current, at: now, byDevice };
    const marker = { id: retirementId(value), retirement: value };
    if (!isDeviceRetirement(marker, sheet)) throw new Error('停用確認資料不完整，未寫入。');
    if (peers[marker.id]) {
        if (!isDeviceRetirement(peers[marker.id], sheet)) throw new Error('停用紀錄 ID 已存在不同內容，請先同步核對。');
        return peers;
    }
    return { ...peers, [marker.id]: marker };
};
