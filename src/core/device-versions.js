// Observed per-device declarations, not proof of physical devices or remote code.
import { entityHash } from './ids.js';
export const TEACHER_APP_VERSION = 'v6.2.3';
export const MIN_COMPATIBLE_VERSION = 'v6.2.3';
export const RETIRED_DEVICE_PREFIX = 'retiredDevice|';
export const versionReceipt = d => ({ id: d.id, name: d.name || '', appVersion: d.appVersion || null, rev: d.rev || 0, sourceDevice: d.sourceDevice || null, at: d.at || null, lastSyncAt: Number.isSafeInteger(d.lastSyncAt) && d.lastSyncAt > 0 && d.lastSyncAt <= 8640000000000000 ? d.lastSyncAt : null, deleted: !!d.deleted });
const retirementId = v => `${RETIRED_DEVICE_PREFIX}${v.spreadsheetId}|${v.deviceId}|${v.receipt.rev}|${entityHash(v.receipt)}${v.evidence ? `|${entityHash(v.evidence)}` : ''}|${v.byDevice}`;
const receiptSet = receipts => [...new Map(receipts.map(r => [entityHash(r), r])).entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, r]) => r);
export const contradictionEvidence = d => receiptSet([...(d.evidence || []), versionReceipt(d)]);
export const isDeviceRetirement = (e, sheet) => {
    const v = e?.retirement;
    return !!v && v.version === 1 && v.spreadsheetId === sheet && typeof v.deviceId === 'string' && typeof v.byDevice === 'string' && !!v.byDevice && Number.isSafeInteger(v.at) && v.at > 0 && v.receipt?.id === v.deviceId && Number.isSafeInteger(v.receipt.rev) && v.receipt.rev > 0 && entityHash(versionReceipt(v.receipt)) === entityHash(v.receipt) && (!v.evidence || (Array.isArray(v.evidence) && v.evidence.length > 0 && v.evidence.every(r => r?.id === v.deviceId && r.rev === v.receipt.rev && entityHash(versionReceipt(r)) === entityHash(r)) && entityHash(receiptSet(v.evidence)) === entityHash(v.evidence) && v.evidence.some(r => entityHash(r) === entityHash(v.receipt)))) && e.id === retirementId(v);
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
        const order = row.deleted ? null : compareAppVersions(row.appVersion, MIN_COMPATIBLE_VERSION);
        const rev = Number.isSafeInteger(row.rev) && row.rev > 0 ? row.rev : 0;
        if (old && rev < old.rev) continue;
        // Earlier app observations did not retain reported sync time. Learning
        // that optional field is not a contradiction in the same remote row.
        const previousReceipt = old && versionReceipt(Object.hasOwn(old, 'lastSyncAt') ? old : { ...old, lastSyncAt: row.lastSyncAt });
        const ambiguous = !!old && rev === old.rev && (old.ambiguous || entityHash(versionReceipt({ ...row, id })) !== entityHash(previousReceipt));
        const ownReceipt = row.sourceDevice === id && rev > 0 && !row.deleted;
        const blocked = ambiguous || (order !== null && order < 0 ? true : old?.blocked ? !(order !== null && order >= 0 && ownReceipt && rev > old.blockedRev) : false);
        const evidence = ambiguous ? receiptSet([...(old.evidence || []), previousReceipt, versionReceipt({ ...row, id })]) : [];
        devices.set(id, { ...old, ...row, ...(Object.hasOwn(row, 'lastSyncAt') ? { lastSyncAt: versionReceipt(row).lastSyncAt } : {}), id, ambiguous, evidence, blocked, oldVersion: order !== null && order < 0 ? row.appVersion : old?.oldVersion, blockedRev: blocked ? Math.max(old?.blockedRev || 0, rev) : old?.blockedRev || 0, unknown: order === null || !ownReceipt });
    }
    return { spreadsheetId, devices: [...devices.values()].sort((a, b) => a.id.localeCompare(b.id)) };
};
// A fresh browser has no local observation history. Valid shared confirmations
// retain that history too: a new declaration cannot hide reviewed contradictions
// or turn another writer's higher revision into an owner upgrade.
const effectiveDevices = (state, sheet, retirements) => (state && state.spreadsheetId === sheet ? state.devices || [] : []).map(d => {
    const prior = retirements.map(e => e.retirement).filter(v => v.deviceId === d.id && v.receipt.rev <= d.rev);
    if (!prior.length) return d;
    const evidence = receiptSet([...contradictionEvidence(d), ...prior.filter(v => v.receipt.rev === d.rev).flatMap(v => v.evidence || [v.receipt])]);
    const ambiguous = d.ambiguous || evidence.length > 1;
    const order = compareAppVersions(d.appVersion, MIN_COMPATIBLE_VERSION);
    const ownerUpgrade = !ambiguous && !d.deleted && d.sourceDevice === d.id && order !== null && order >= 0 && prior.every(v => d.rev > v.receipt.rev);
    const blocked = d.blocked || !ownerUpgrade;
    return { ...d, evidence, ambiguous, blocked, blockedRev: blocked ? Math.max(d.blockedRev || 0, d.rev) : d.blockedRev || 0, oldVersion: d.oldVersion || prior.flatMap(v => v.evidence || [v.receipt]).find(r => compareAppVersions(r.appVersion, MIN_COMPATIBLE_VERSION) === -1)?.appVersion };
});
export const deviceVersionStatus = (state, spreadsheetId, peers = []) => {
    const retirements = peers.filter(e => isDeviceRetirement(e, spreadsheetId));
    const devices = effectiveDevices(state, spreadsheetId, retirements);
    const retired = devices.filter(d => d.blocked && d.rev === d.blockedRev && retirements.some(e => {
        const v = e.retirement;
        if (v.deviceId !== d.id || v.receipt.rev !== d.rev) return false;
        return v.evidence ? contradictionEvidence(d).every(r => v.evidence.some(saved => entityHash(saved) === entityHash(r))) : !d.ambiguous && entityHash(v.receipt) === entityHash(versionReceipt(d));
    }));
    const blocked = devices.filter(d => d.blocked && !retired.includes(d)), unknown = devices.filter(d => d.unknown && !retired.includes(d));
    const contradictions = blocked.filter(d => d.ambiguous);
    const describe = d => `${d.name || d.id}（${d.id}，版本 ${d.appVersion || '未標記'}${d.blocked && d.oldVersion ? `，曾見舊版 ${d.oldVersion}` : ''}，列版本 ${d.rev || '未知'}，寫入裝置 ${d.sourceDevice || '未知'}）`;
    const details = blocked.length
        ? `${contradictions.length ? '請檢查試算表是否被手動改過。同一裝置同列版本有不同內容；核對下列證據後，仍在使用的裝置須自行升級同步較新收據，已遺失或停用的裝置可明確確認矛盾並停用。' : ''}曾偵測到舊版裝置或矛盾收據，尚缺有效升級收據，暫停這台新版的學生系統發布：${blocked.map(describe).join('；')}。舊裝置須先升級到 ${MIN_COMPATIBLE_VERSION} 或以上，再由該裝置自行同步；需要它自己寫入較新的列版本才能解除，本機更新標記不能代替。`
        : unknown.length || !devices.length
            ? `尚無足夠版本證據確認所有裝置已升級${unknown.length ? `：${unknown.map(describe).join('；')}` : ''}。未標記資料維持既有發布；舊裝置仍須先升級再同步，未被觀察到或仍跑舊程式的發布無法攔截。`
            : retired.length ? `已確認 ${retired.length} 台舊裝置停用，原始收據仍保留；較新舊版回流會重新封鎖。無法攔截舊程式或未被觀察到的發布。`
                : `已觀察的裝置版本均達 ${MIN_COMPATIBLE_VERSION}；這只是同份試算表的版本收據，不能保證未被觀察到的裝置或攔截舊程式發布。`;
    const names = blocked.slice(0, 3).map(d => d.name || '未命名裝置').join('、');
    const message = contradictions.length ? '請檢查試算表是否被手動改過；同步詳情可核對矛盾並確認停用，已暫停學生發布。' : blocked.length ? `有 ${blocked.length} 台舊版裝置待處理：${names}${blocked.length > 3 ? '等' : ''}。舊裝置須先升級，或在同步詳情確認停用；已暫停學生發布。`
        : unknown.length || !devices.length ? '尚無足夠版本證據；未標記資料維持既有發布，請在同步詳情核對。'
            : `目前沒有待處理的舊版裝置${retired.length ? `（已停用 ${retired.length} 台）` : ''}。`;
    return { blocked, contradictions, unknown, retired, retirements, devices, message, details, attention: contradictions.length ? '請檢查試算表是否被手動改過' : blocked.length ? `${blocked.length} 台舊裝置待處理：${names}${blocked.length > 3 ? '等' : ''}` : '' };
};
export const assertDeviceVersions = (state, spreadsheetId, peers = []) => {
    const status = deviceVersionStatus(state, spreadsheetId, peers);
    if (status.blocked.length) throw new Error(status.message);
    return status;
};

export const planDeviceRetirement = (state, sheet, id, peers = []) => {
    const d = effectiveDevices(state, sheet, peers.filter(e => isDeviceRetirement(e, sheet))).find(d => d.id === id);
    if (!sheet || !d?.blocked || !d.rev || d.rev !== d.blockedRev || d.ambiguous) throw new Error('裝置收據不足或已變更，請先同步並重新核對。');
    return { spreadsheetId: sheet, deviceId: id, receipt: versionReceipt(d) };
};
export const planContradictionRetirement = (state, sheet, id, peers = []) => {
    const d = effectiveDevices(state, sheet, peers.filter(e => isDeviceRetirement(e, sheet))).find(d => d.id === id);
    if (!sheet || !d?.blocked || !d.ambiguous || !d.rev || d.rev !== d.blockedRev) throw new Error('矛盾證據不足或已變更，請先同步並重新核對。');
    return { spreadsheetId: sheet, deviceId: id, receipt: versionReceipt(d), evidence: contradictionEvidence(d) };
};
export const applyDeviceRetirement = (state, sheet, peers, plan, { confirmed, now, byDevice }) => {
    if (!confirmed) return peers;
    const current = (plan.evidence ? planContradictionRetirement : planDeviceRetirement)(state, sheet, plan.deviceId, Object.values(peers));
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
