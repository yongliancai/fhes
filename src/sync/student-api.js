// v6.2 教師端呼叫學生系統 API（ADR-017、ADR-020）。
// - 教師工作階段（Bearer）只放在這個閉包的記憶體裡；不寫入任何儲存空間、不放網址、不記錄。
// - 只送出投影（每生最小資料），絕不送 Google access token、試算表 ID 或全班原始資料。
import { buildClassProjection, projectionHash, validateProjection } from '../core/student-projection.js';
import { assertScoreRevisions } from '../core/score-revisions.js';

export class StudentApiError extends Error {
    constructor(status, code, message, body = null) { super(message); this.status = status; this.code = code; this.body = body; }
}

/**
 * 舊後端（批次 D 之前）不認得 personalCollection 時的回應：400 invalid_projection，明細只有「students[N]」（整筆學生的欄位不認得）。
 * 發布前已經在本機檢查過整份資料，所以這個組合就是「後端比教師端舊」。其他錯誤（含 students[N].xxx）一律不算。
 */
export const rejectedByOldServer = (e) => e instanceof StudentApiError && e.status === 400 && e.code === 'invalid_projection'
    && Array.isArray(e.body?.details) && e.body.details.length > 0 && e.body.details.every(d => /^students\[\d+\]$/.test(d));
/** 拿掉個人收藏（與批次 E2 的配件欄位）的同一份投影（不改原物件）：舊後端兩個都不認得 */
export const withoutPersonalCollection = (p) => ({ ...p, students: p.students.map(({ personalCollection: _pc, accessories: _acc, ...s }) => s) });

/**
 * @param {{ base: string, fetchFn?: typeof fetch, now?: () => number }} opts
 */
export const createStudentApi = ({ base, fetchFn = (...a) => fetch(...a), now = () => Date.now(), publicationGuard = () => {} }) => {
    const root = String(base || '').replace(/\/+$/, '');
    let token = null; let expiresAt = 0;
    const classKeys = new Map();                 // 本機班級 ID → classKey（記憶體）
    const lastVersion = new Map();               // classKey → 這台最後發布的版本

    const call = async (method, path, body) => {
        if (!token || now() >= expiresAt) throw new StudentApiError(401, 'unauthenticated', '學生系統的連線已過期，請登出後重新登入');
        let r;
        try {
            r = await fetchFn(root + path, { method, credentials: 'omit', cache: 'no-store', headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
        } catch { throw new StudentApiError(0, 'network', '連不上學生系統，請確認網路後再試'); }
        const data = await r.json().catch(() => ({}));
        if (r.status === 401) { token = null; throw new StudentApiError(401, 'unauthenticated', '學生系統的連線已過期，請登出後重新登入'); }
        if (!r.ok) throw new StudentApiError(r.status, data.error || 'error', data.message || `學生系統回應 ${r.status}`, data);
        return data;
    };

    const api = {
        get connected() { return !!token && now() < expiresAt; },
        /** 用登入時取得的 ID token 換教師工作階段（只用一次）。handoff 用完由呼叫端丟棄。 */
        async connect(handoff) {
            if (!handoff?.credential || !handoff?.nonce) throw new StudentApiError(0, 'no_credential', '沒有可用的登入憑證');
            let r;
            try { r = await fetchFn(`${root}/api/teacher/session`, { method: 'POST', credentials: 'omit', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: handoff.credential, nonce: handoff.nonce }) }); }
            catch { throw new StudentApiError(0, 'network', '連不上學生系統'); }
            const data = await r.json().catch(() => ({}));
            if (!r.ok) throw new StudentApiError(r.status, data.error || 'error', data.message || '無法連線學生系統');
            token = data.token; expiresAt = data.expiresAt;
            return { expiresAt };
        },
        async disconnect() { if (token) { try { await call('POST', '/api/teacher/logout'); } catch { /* 已失效也沒關係 */ } } token = null; classKeys.clear(); },
        async classKey(cls) {
            if (classKeys.has(cls.id)) return classKeys.get(cls.id);
            const { classKey } = await call('POST', '/api/teacher/classes', { localClassId: String(cls.id), name: String(cls.name || '').slice(0, 60) });
            classKeys.set(cls.id, classKey);
            return classKey;
        },
        async listAccounts(cls) { return call('GET', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/accounts`); },
        async createAccounts(cls, studentIds) { return call('POST', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/accounts`, { students: studentIds.map(id => ({ localStudentId: String(id) })) }); },
        async accountAction(cls, accountId, action) {
            if (!['reset', 'disable', 'enable', 'remove', 'reset-request'].includes(action)) throw new Error('不明的動作');
            return call('POST', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/accounts/${encodeURIComponent(accountId)}/${action}`, {});
        },
        // P2：邀請碼、加入申請、個別綁定碼（代碼原文只在建立時回傳一次；這裡不保存）
        async listInvitations(cls) { return call('GET', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/invitations`); },
        async createInvitation(cls, { expiresInDays, maxUses } = {}) {
            return call('POST', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/invitations`, { ...(expiresInDays ? { expiresInDays } : {}), ...(maxUses ? { maxUses } : {}) });
        },
        async revokeInvitation(cls, id) { return call('POST', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/invitations/${encodeURIComponent(id)}/revoke`, {}); },
        async listJoinRequests(cls) { return call('GET', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/join-requests`); },
        async decideJoinRequest(cls, id, localStudentId) {
            const key = encodeURIComponent(await api.classKey(cls));
            return localStudentId == null
                ? call('POST', `/api/teacher/classes/${key}/join-requests/${encodeURIComponent(id)}/reject`, {})
                : call('POST', `/api/teacher/classes/${key}/join-requests/${encodeURIComponent(id)}/approve`, { localStudentId: String(localStudentId) });
        },
        async createClaimCodes(cls, studentIds) { return call('POST', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/claim-codes`, { students: studentIds.map(id => ({ localStudentId: String(id) })) }); },
        /** 學生加入班級的連結（QR 內容）：代碼放在 # 後面，不會出現在伺服器紀錄或 Referer */
        joinLink(code) { return `${root}/student.html#join=${encodeURIComponent(code)}`; },
        /** 從學生系統刪除這個班級（伺服器上的資料真的刪掉；本機資料不動）。之後再用到這個班會建立一個全新的空班級 */
        async deleteClass(cls) {
            const r = await call('POST', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/delete`, {});
            classKeys.delete(cls.id);
            return r;
        },
        // 批次 E2：配件申請（待確認的＋最近 30 天同意過的；同意／拒絕只在「還是待確認」時才成功，否則 409）
        /** 批次 E6：全班場景（只讀；座號、小組、外觀） */
        /** 批次 E6 後續：學生平板的全班場景畫質（auto／standard／smooth／lite／off） */
        async sceneSettings(cls) { return call('GET', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/scene-settings`); },
        async setSceneSettings(cls, studentTier) { return call('PUT', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/scene-settings`, { studentTier }); },
        async classAvatars(cls) { return call('GET', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/avatars`); },
        async listAccessoryRequests(cls) { return call('GET', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/accessory-requests`); },
        async approveAccessory(cls, id, { charged, free }) {
            return call('POST', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/accessory-requests/${encodeURIComponent(id)}/approve`, { charged: free ? 0 : Math.max(0, Math.floor(charged)), free: !!free });
        },
        async rejectAccessory(cls, id, reason) { return call('POST', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/accessory-requests/${encodeURIComponent(id)}/reject`, { reason }); },
        async careSummary(cls) { return call('GET', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/care-summary`); },
        async setHelper(cls, accountId, helper) { return call('POST', `/api/teacher/classes/${encodeURIComponent(await api.classKey(cls))}/accounts/${encodeURIComponent(accountId)}/helper`, { helper: !!helper }); },
        /** 收取小老師登記（after 之後的全部；分頁自動接續）。回傳 { registrations, next } */
        async pullRegistrations(cls, after = 0) {
            const key = encodeURIComponent(await api.classKey(cls));
            const all = []; let cur = Math.max(0, Math.floor(Number(after) || 0));
            for (let i = 0; i < 40; i++) {
                const r = await call('GET', `/api/teacher/classes/${key}/homework-registrations?after=${cur}`);
                all.push(...r.registrations); cur = r.next;
                if (!r.more) break;
            }
            return { registrations: all, next: cur };
        },
        /**
         * 發布一個班級。版本＝現在時間（且大於這台上次發布的版本）；overrideVersion 用於「以這台的資料覆蓋」較新的版本。
         * 回傳伺服器回應；409 stale 時丟出 StudentApiError（body.currentVersion）。
         * 後端還沒更新、不認得個人收藏時，拿掉這個欄位自動重送一次，並回傳 personalHidden: true（畫面要提示）。
         */
        async publish(data, { today, nameMode, overrideVersion, inboxSeq = 0 } = {}) {
            await publicationGuard();
            assertScoreRevisions(data.events || [], data.cls.id);
            const projection = buildClassProjection(data, { today, nameMode });
            const errors = validateProjection(projection);
            if (errors.length) throw new StudentApiError(0, 'invalid_projection', `資料檢查沒有通過：${errors.slice(0, 3).join('、')}`);
            const key = await api.classKey(data.cls);
            const version = Math.max(overrideVersion || 0, (lastVersion.get(key) || 0) + 1, now());
            const send = async (p) => {
                const hash = await projectionHash(p);
                await publicationGuard();
                const res = await call('PUT', `/api/teacher/classes/${encodeURIComponent(key)}/projection`, { version, hash, projection: p, inboxSeq: Math.max(0, Math.floor(inboxSeq)) });
                lastVersion.set(key, res.version);
                return { ...res, projection: p };
            };
            try { return { ...await send(projection), personalHidden: false }; }
            catch (e) {
                if (!rejectedByOldServer(e)) throw e;
                return { ...await send(withoutPersonalCollection(projection)), personalHidden: true };      // 只重送這一次
            }
        },
    };
    return api;
};
