// 老師端主機同步（階段 1，ADR-031）：讓現有同步引擎可以改接自己的主機。引擎、計分、衝突處理都不改。
// 畫面在 src/ui/host-ui.js；src/config.js 的 TEACHER_STORE_BASE 留空時完全不會用到。
//
//   createHostApi        登入與呼叫；登入憑證只在記憶體
//   createHostAdapter    引擎要的五個動作：先拿整份清單，只下載內容不同的列
//   copyToHost／verifyHost 主機只收副本時用：以這台電腦為準上傳，再把主機內容逐筆下載核對
//   withoutLocalNames    包在本機資料外面：姓名不上傳，下載時用這台電腦的姓名補回
import { SyncError, asSyncError } from './engine.js';
import { entityHash, createHashCache } from '../core/ids.js';
import { createLoginProof } from '../auth/login-proof.js';
import { STORE_LIMITS, STORE_TABLES, withoutNames, withLocalNames, blockedField } from '../core/teacher-store.js';

export { createLoginProof };

/** 主機回應 → 引擎認得的錯誤（retryable 的會自動重試，其他要老師處理） */
export const hostError = (status, data = {}) => {
    const make = (kind, message, retryable = false) => Object.assign(new SyncError(kind, message, { status, retryable }), { code: data.error || null });
    if (status === 401) return make('auth', '主機的登入已過期，請重新登入。');
    if (status === 403) return make('permission', data.message || '沒有使用主機的權限。');
    if (status === 404) return make('notfound', '主機上找不到這筆資料。');
    if (status === 409) return make('raced', '其他裝置剛剛改過同一筆資料，會自動重新比對。', true);
    if (status === 410) return make('deleted', '主機上的資料已永久刪除，同步已停止；這台電腦的資料不受影響。');
    if (status === 429) return make('rate', '嘗試太多次，稍後自動重試。', true);
    if (status === 503 && data.error === 'locked') return make('server', data.message, true);
    if (status >= 500) return make('server', '主機暫時錯誤，稍後自動重試。', true);
    return make('bad-request', data.message || `主機拒絕了這個請求（${status}）。`);
};

export const createHostApi = ({ base, fetchFn = (...a) => fetch(...a), now = () => Date.now() }) => {
    const root = String(base || '').replace(/\/+$/, '');
    let token = null; let expiresAt = 0; let device = null;
    let list = null;                                            // 這次登入期間的完整清單 { cursor, tables: Map }
    const send = async (method, path, body, headers = {}) => {
        let r;
        try { r = await fetchFn(root + path, { method, credentials: 'omit', cache: 'no-store', headers: { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }); }
        catch (e) { const err = asSyncError(e); throw err.kind === 'network' ? err : new SyncError('network', '連不上主機，資料已保存在本機，稍後自動重試。', { retryable: true }); }
        const data = await r.json().catch(() => null);
        if (!r.ok) throw hostError(r.status, data || {});
        if (data === null) throw new SyncError('network', '主機回應不完整，稍後自動重試。', { retryable: true });
        return data;
    };
    const call = async (method, path, body) => {
        if (!token || now() >= expiresAt) throw hostError(401);
        try { return await send(method, path, body, { authorization: `Bearer ${token}` }); }
        catch (e) { if (e.status === 401) token = null; throw e; }
    };
    return {
        get connected() { return !!token && now() < expiresAt; },
        get expiresAt() { return token ? expiresAt : 0; },
        get deviceId() { return device; },
        invalidate() { token = null; list = null; },
        /** credential：Google ID token；verifier：createLoginProof() 產生的那一個（各用一次） */
        async connect({ credential, verifier, deviceId }) {
            const r = await send('POST', '/api/store/session', { credential, verifier, deviceId });
            token = r.token; expiresAt = r.expiresAt; device = deviceId; list = null;
            return { expiresAt, newDevice: r.newDevice };
        },
        async disconnect() { try { if (token) await call('POST', '/api/store/logout'); } catch { /* 已失效也沒關係 */ } finally { token = null; list = null; } },
        /**
         * 完整清單。第一次全部下載，之後只拿有變動的列合併進來，再用總筆數核對；對不上就重新下載全部。
         * 回傳的一定是完整清單：同步引擎會把清單裡沒有的列當成雲端遺失而重新上傳。
         */
        async manifest() {
            const load = async (since) => {
                const r = await call('GET', `/api/store/manifest${since ? `?since=${since}` : ''}`);
                if (r.full) list = { cursor: r.cursor, tables: new Map() };
                for (const [t, rows] of Object.entries(r.tables)) { if (!list.tables.has(t)) list.tables.set(t, new Map()); for (const x of rows) list.tables.get(t).set(x[0], x); }
                list.cursor = r.cursor;
                return [...list.tables.values()].reduce((n, m) => n + m.size, 0) === r.count;
            };
            if (!(await load(list?.cursor)) && !(await load(null))) throw new SyncError('network', '主機清單不完整，稍後自動重試。', { retryable: true });
            return { tables: Object.fromEntries([...list.tables].map(([t, m]) => [t, [...m.values()]])) };
        },
        readRows: (table, ids, content) => call('POST', '/api/store/rows/read', { table, ids, content }),
        writeRows: (table, rows) => call('PUT', '/api/store/rows', { table, rows }),
        history: (table, id) => call('POST', '/api/store/history', { table, id }),
        exportAll: () => call('GET', '/api/store/export'),
        wipe: (confirm) => call('POST', '/api/store/wipe', { confirm }),
        reopen: (confirm) => call('POST', '/api/store/reopen', { confirm }),
        devices: () => call('GET', '/api/store/devices'),
        revokeDevice: (id) => call('POST', `/api/store/devices/${encodeURIComponent(id)}/revoke`, {}),
        restoreDevice: (id) => call('POST', `/api/store/devices/${encodeURIComponent(id)}/restore`, {}),
        activity: () => call('GET', '/api/store/activity'),
    };
};

/** 依筆數與大小分批（中文一個字 3 bytes，用 TextEncoder 算實際大小） */
const batches = (rows, maxBytes = STORE_LIMITS.requestBytes / 2) => {
    const enc = new TextEncoder(); const out = []; let cur = []; let size = 0;
    for (const r of rows) {
        const n = enc.encode(JSON.stringify(r)).length;
        if (cur.length && (cur.length >= STORE_LIMITS.rowsPerRequest || size + n > maxBytes)) { out.push(cur); cur = []; size = 0; }
        cur.push(r); size += n;
    }
    if (cur.length) out.push(cur);
    return out;
};
const chunk = (list, n = STORE_LIMITS.rowsPerRequest) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/**
 * local：和同步引擎用同一個（已經過 withoutLocalNames）；用來判斷哪些內容這台電腦已經有，不必下載。
 * 引擎把「列號」當成不透明的識別，所以這裡直接用資料編號當列號。
 */
export const createHostAdapter = ({ api, local, hashCache = createHashCache() }) => {
    const parse = ([id, rev, hash, updatedAt, deleted, device, json]) => {
        if (device !== api.deviceId) throw new SyncError('bad-request', '裝置代號和登入時不同，請重新登入。');
        return { id, expectRev: rev - 1, hash: deleted ? '' : hash, updatedAt, deleted: !!deleted, ...(deleted ? {} : { entity: JSON.parse(json) }) };
    };
    const write = async (table, values) => {
        const rows = values.map(parse);
        // 忘了包 withoutLocalNames 時，在送出之前就擋下（伺服器也會再擋一次）
        for (const r of rows) {
            const field = blockedField(table, r.entity);
            if (field) throw new SyncError('bad-request', `資料含有學生姓名或主機不認得的欄位（${field}），已停止上傳。`);
        }
        for (const b of batches(rows)) await api.writeRows(table, b);
    };
    return {
        ensureSchema: async (tables) => {
            const unknown = tables.map(t => t.table).filter(t => !STORE_TABLES.includes(t));
            if (unknown.length) throw new SyncError('config', `主機不支援的資料表：${unknown.join('、')}`);
        },
        readAll: async (tables) => {
            const manifest = (await api.manifest()).tables;
            const state = await local.getState(); const out = {};
            for (const { table } of tables) {
                const mine = new Map((await local.list(table)).map(e => [String(e.id), e])); const need = [];
                const rows = (manifest[table] || []).map(([id, rev, hash, updatedAt, deleted, device, bad]) => {
                    const row = { row: id, id, rev, hash, updatedAt, deleted: !!deleted, device, entity: null };
                    if (bad) return { row: id, id, bad: true };
                    const k = `${table}|${id}`; const st = state.get(k);
                    // 版本只會增加。變小而且內容不同，代表主機還原過舊備份：先停下來，不讓舊資料蓋掉這台電腦較新的資料
                    if (st?.rev > rev && (deleted ? null : hash) !== st.hash) throw new SyncError('rolled-back', '主機的資料比這台電腦上次同步時還舊（可能還原過備份），已停止同步，請聯絡管理者。');
                    if (deleted) return row;
                    const L = mine.get(id);
                    if (L && hashCache.hash(k, L) === hash) row.entity = L;
                    else if (st?.base && st.hash === hash && entityHash(st.base) === hash) row.entity = st.base;
                    else need.push(id);
                    return row;
                });
                const fetched = new Map();
                for (const ids of chunk(need)) for (const r of (await api.readRows(table, ids, true)).rows) fetched.set(r.id, r);
                out[table] = rows.map(row => {
                    const r = fetched.get(row.id);
                    if (!r) return row;
                    if (r.bad || (!r.deleted && entityHash(r.entity) !== r.hash)) return { row: row.id, id: row.id, bad: true };
                    return { row: r.id, id: r.id, rev: r.rev, hash: r.hash, updatedAt: r.updatedAt, deleted: r.deleted, device: r.device, entity: r.deleted ? null : r.entity };
                });
            }
            return out;
        },
        readRows: async (table, ids) => {
            const out = [];
            for (const part of chunk(ids)) out.push(...(await api.readRows(table, part, false)).rows.map(r => ({ ...r, row: r.id })));
            return out;
        },
        append: async (table, values) => { await write(table, values); return values.map(v => v[0]); },
        update: async (table, items) => write(table, items.map(i => i.values)),
    };
};

/**
 * 主機只收副本：以這台電腦為準，把不同的列上傳、多出來的列標記刪除。不會改到這台電腦的任何資料。
 * local 必須經過 withoutLocalNames。expected：這次送出的內容雜湊，交給 verifyHost 核對。
 * 一次要刪掉很多列時先停下（例如這台電腦的資料還沒載入完整），要老師確認才繼續。
 */
export const copyToHost = async ({ api, local, tables, now = () => Date.now(), allowDeletes = false, hashCache = createHashCache() }) => {
    const manifest = (await api.manifest()).tables; const expected = new Map(); const plan = []; let removed = 0; let total = 0;
    for (const { table } of tables) {
        const theirs = new Map((manifest[table] || []).map(r => [r[0], r])); const rows = []; total += theirs.size;
        for (const e of await local.list(table)) {
            const id = String(e.id); const hash = hashCache.hash(`${table}|${id}`, e); expected.set(`${table}|${id}`, hash);
            const field = blockedField(table, e);
            if (field) throw new SyncError('bad-request', `資料含有學生姓名或主機不認得的欄位（${field}），已停止上傳。`);
            const t = theirs.get(id); theirs.delete(id);
            if (!t || t[4] || t[6] || t[2] !== hash) rows.push({ id, expectRev: t ? t[1] : 0, hash, updatedAt: now(), deleted: false, entity: structuredClone(e) });
        }
        for (const [id, t] of theirs) if (!t[4]) { rows.push({ id, expectRev: t[1], hash: '', updatedAt: now(), deleted: true }); removed++; }
        plan.push([table, rows]);
    }
    if (!allowDeletes && removed > 50 && removed > total * 0.2) throw new SyncError('confirm', `這台電腦比主機少了 ${removed} 筆資料，已停止更新副本。請先確認這台電腦的資料完整。`);
    let uploaded = 0;
    for (const [table, rows] of plan) for (const b of batches(rows)) { await api.writeRows(table, b); uploaded += b.filter(r => !r.deleted).length; }
    return { expected, uploaded, removed };
};
/** 把主機上的內容逐筆下載回來核對；回傳不一致的筆數與是哪幾筆（只有資料表與編號） */
export const verifyHost = async ({ api, expected }) => {
    const manifest = (await api.manifest()).tables; const seen = new Set(); const wrong = [];
    for (const [table, rows] of Object.entries(manifest)) {
        const live = rows.filter(r => !r[4]);
        for (const ids of chunk(live.map(r => r[0]))) for (const r of (await api.readRows(table, ids, true)).rows) {
            const k = `${table}|${r.id}`; seen.add(k);
            if (r.bad || r.deleted || expected.get(k) !== entityHash(r.entity)) wrong.push(k);
        }
    }
    for (const k of expected.keys()) if (!seen.has(k)) wrong.push(k);
    return { checked: expected.size, different: wrong.length, wrong };
};

/** 引擎看到的本機資料沒有姓名；寫回本機時補上。其他功能（狀態、衝突紀錄）原樣沿用 */
export const withoutLocalNames = (local) => ({
    ...local,
    list: async (table) => (await local.list(table)).map(e => withoutNames(table, e)),
    apply: async (table, puts, dels, expected) => {
        if (table !== 'students' && table !== 'dailySnapshots') return local.apply(table, puts, dels, expected);
        const current = new Map((await local.list(table)).map(e => [String(e.id), e]));
        const students = table === 'students' ? current : new Map((await local.list('students')).map(s => [String(s.id), s]));
        // 引擎給的是「去掉姓名後」的雜湊；換成完整內容的雜湊，讓原本的「期間有沒有被改過」檢查照常運作
        const full = new Map([...expected].map(([id, want]) => {
            const cur = current.get(id) ?? null;
            return [id, (cur ? entityHash(withoutNames(table, cur)) : null) === (want ?? null) ? (cur ? entityHash(cur) : null) : 'changed-meanwhile'];
        }));
        return local.apply(table, puts.map(e => withLocalNames(table, e, current.get(String(e.id)), students)), dels, full);
    },
});
