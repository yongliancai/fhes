// 老師端資料 API（階段 1，ADR-031）。和學生系統是不同程式、不同資料庫；這個檔案不載入任何學生端程式。
//
// 權限原則：
//   - 老師代號只從登入狀態決定；請求裡多帶任何欄位（例如 teacherId）一律 400
//   - 每個查詢都帶 teacher_id 條件；別人的資料和不存在的資料回應完全相同（404 找不到）
//   - 沒有「看全部老師」的 API；平台管理員只能從主機指令停權，沒有讀取內容的功能（admin.mjs）
//   - 登入狀態只在記憶體，程式重新啟動後全部失效
import Fastify from 'fastify';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { verifyGoogleIdToken, IdTokenError } from '../../src/auth/id-token.js';
import { entityHash } from '../../src/core/ids.js';
import { BACKUP_TABLES, buildBackup } from '../../src/core/backup.js';
import { STORE_TABLES, STORE_LIMITS, blockedField, withLocalNames } from '../../src/core/teacher-store.js';

const DAY = 86400_000;
export const TEACHER_LIMITS = Object.freeze({
    sessionMs: 8 * 3600_000, sessionsPerTeacher: 10, idTokenMaxAgeS: 600,
    loginWindowMs: 15 * 60_000, loginFailures: 20,
    rowsPerTeacher: 200_000, devicesPerTeacher: 50,
    historyDays: 30, logDays: 180,
    heavyRows: 20_000, heavyWindowMs: 3600_000,        // 一小時內下載超過這個筆數就記一則提醒
    exportVersion: 6,
});
export const WIPE_CONFIRM = '永久刪除'; export const REOPEN_CONFIRM = '重新啟用';

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
/**
 * 老師端登入用的 nonce ＝ verifier 的雜湊。學生系統也會收到同一張 Google 憑證和 nonce，但拿不到 verifier，
 * 所以就算學生系統被攻破，也不能把老師的憑證轉用來登入這裡。
 */
export const nonceOf = (verifier) => createHash('sha256').update(`fhes-teacher-store|${verifier}`).digest('base64url');

const TABLE = { type: 'string', enum: [...STORE_TABLES] };
const ID = { type: 'string', minLength: 1, maxLength: STORE_LIMITS.idLength };
const DEVICE = { type: 'string', pattern: '^[A-Za-z0-9_-]{4,64}$' };
const body = (properties, required = Object.keys(properties)) => ({ body: { type: 'object', additionalProperties: false, required, properties } });
const EMPTY = { type: 'object', additionalProperties: false, properties: {} };

/**
 * @param {{ db, keyring, config: { clientId, origins: string[], allow: string[], ipSalt: string, trustProxy?, logger?, hsts?: boolean }, jwks, now?: () => number }} opts
 */
export const buildTeacherApp = ({ db, keyring, config, jwks, now = () => Date.now() }) => {
    if (!config?.clientId) throw new Error('缺少 Google OAuth Client ID');
    if (!config.ipSalt || config.ipSalt.length < 16) throw new Error('ipSalt 至少 16 個字元');
    const allow = (config.allow || []).map(x => String(x).trim().toLowerCase()).filter(Boolean);
    // 比學生系統嚴格：只接受完整 Email，不接受 @網域，也沒有開放註冊的選項
    if (!allow.length || allow.some(a => !/^[^@\s]+@[^@\s]+$/.test(a))) throw new Error('老師名單必須是完整的 Email（不接受 @網域）');

    const app = Fastify({
        logger: config.logger ?? false, bodyLimit: 16 * 1024, trustProxy: config.trustProxy ?? false,
        ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } },
        genReqId: () => randomUUID(),
    });
    const fail = (reply, code, error, message, extra = {}) => reply.code(code).type('application/json; charset=utf-8').send({ error, message, ...extra });
    const notFound = (reply) => fail(reply, 404, 'not_found', '找不到');
    const ipHash = (req) => sha256(`${config.ipSalt}|${req.ip}`).slice(0, 24);

    // ------------------------------------------------------------ 存取紀錄與保存期限
    let prunedAt = -Infinity;
    const prune = () => {
        const t = now(); if (t - prunedAt < 3600_000) return;
        prunedAt = t;
        db.prepare('DELETE FROM access_log WHERE ts < ?').run(t - TEACHER_LIMITS.logDays * DAY);
        db.prepare('DELETE FROM row_history WHERE replaced_at < ?').run(t - TEACHER_LIMITS.historyDays * DAY);
        db.prepare('DELETE FROM used_id_tokens WHERE expires_at < ?').run(t);
        db.prepare('DELETE FROM login_failures WHERE window_start < ?').run(t - TEACHER_LIMITS.loginWindowMs);
    };
    /** 只記動作與筆數；不記內容、編號或姓名 */
    const log = (req, action, count = null, who = req.who) => db.prepare('INSERT INTO access_log (ts, teacher_id, device_id, action, count, ip_hash) VALUES (?,?,?,?,?,?)')
        .run(now(), who?.teacher ?? null, who?.device ?? null, action, count, ipHash(req));

    // ------------------------------------------------------------ 標頭、來源、錯誤
    app.addHook('onSend', async (req, reply, payload) => {
        reply.header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy', 'no-referrer').header('X-Frame-Options', 'DENY')
            .header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'").header('Cache-Control', 'no-store');
        if (config.hsts !== false) reply.header('Strict-Transport-Security', 'max-age=31536000');
        return payload;
    });
    app.setErrorHandler((err, req, reply) => {
        if (err.statusCode === 413 || err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return fail(reply, 413, 'too_large', '資料太大');
        if (err.validation || (err.statusCode && err.statusCode < 500)) return fail(reply, 400, 'bad_request', '請求格式不正確');
        req.log.error({ code: err.code, name: err.name });      // 不記訊息，避免把資料內容寫進記錄
        return fail(reply, 500, 'server_error', '伺服器發生錯誤，請稍後再試');
    });
    app.setNotFoundHandler((req, reply) => notFound(reply));
    app.addHook('onRequest', async (req, reply) => {
        // 用解析後的路由判斷，不看 req.url：網址可以編碼（/api/%73tore/…），字串比對會被繞過。
        // 只有健康檢查例外，其餘（包含找不到的網址、以後新增的路由）一律檢查。
        if (req.routeOptions.url === '/api/health') return;
        const origin = req.headers.origin;
        if (origin !== undefined && !(config.origins || []).includes(origin)) return fail(reply, 403, 'origin', '不允許的來源');
        if (origin) reply.header('Access-Control-Allow-Origin', origin).header('Vary', 'Origin');
        if (req.method === 'OPTIONS') {
            return reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT').header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
                .header('Access-Control-Max-Age', '600').code(204).send();
        }
        if (!keyring.unlocked) return fail(reply, 503, 'locked', '主機重新啟動後尚未解鎖，資料已保存在這台電腦，解鎖後會自動同步');
        prune();
    });
    app.options('/api/store/*', async (req, reply) => reply.code(204).send());
    app.get('/api/health', async () => ({ ok: true, unlocked: keyring.unlocked }));

    // ------------------------------------------------------------ 登入
    const sessions = new Map();                                 // SHA-256(token) → { teacher, device, expiresAt }
    const dropSessions = (match) => { for (const [k, s] of sessions) if (match(s)) sessions.delete(k); };
    const loginFailed = (req) => {
        const key = ipHash(req); const t = now();
        const r = db.prepare('SELECT * FROM login_failures WHERE key = ?').get(key);
        if (!r || t - r.window_start >= TEACHER_LIMITS.loginWindowMs) db.prepare('INSERT OR REPLACE INTO login_failures (key, count, window_start) VALUES (?,1,?)').run(key, t);
        else db.prepare('UPDATE login_failures SET count = count + 1 WHERE key = ?').run(key);
    };
    const loginBlocked = (req) => {
        const r = db.prepare('SELECT * FROM login_failures WHERE key = ?').get(ipHash(req));
        return !!r && now() - r.window_start < TEACHER_LIMITS.loginWindowMs && r.count >= TEACHER_LIMITS.loginFailures;
    };
    const verifyIdToken = async (credential, nonce) => {
        const opts = { clientId: config.clientId, nonce, now: now() };
        let id;
        try { id = await verifyGoogleIdToken(credential, { ...opts, jwks: await jwks() }); }
        catch (e) { if (e instanceof IdTokenError && e.code === 'kid') id = await verifyGoogleIdToken(credential, { ...opts, jwks: await jwks(true) }); else throw e; }
        if (id.iat < now() - TEACHER_LIMITS.idTokenMaxAgeS * 1000) throw new IdTokenError('iat', '登入憑證太舊，請重新登入');
        return id;
    };

    app.post('/api/store/session', { schema: body({ credential: { type: 'string', maxLength: 4096 }, verifier: { type: 'string', pattern: '^[A-Za-z0-9_-]{32,128}$' }, deviceId: DEVICE }) }, async (req, reply) => {
        const denied = (code, error, message, action) => { loginFailed(req); log(req, action); return fail(reply, code, error, message); };
        if (loginBlocked(req)) return fail(reply, 429, 'rate_limited', '嘗試太多次，請稍後再試');
        const { credential, verifier, deviceId } = req.body;
        let id;
        try { id = await verifyIdToken(credential, nonceOf(verifier)); }
        catch (e) {
            if (!(e instanceof IdTokenError)) throw e;          // 例如暫時抓不到 Google 公開金鑰：不算登入失敗
            return denied(401, 'invalid_token', '無法驗證 Google 登入，請重新登入', 'login.failed');
        }
        if (!id.emailVerified || !allow.includes(String(id.email).toLowerCase())) return denied(403, 'not_allowed', '這個 Google 帳號不在老師名單內，請聯絡管理者', 'login.denied');
        const tokenHash = sha256(credential.split('.').slice(0, 2).join('.'));
        const t = now();
        if (!db.prepare('INSERT OR IGNORE INTO used_id_tokens (token_hash, expires_at) VALUES (?, ?)').run(tokenHash, id.exp + 120_000).changes) return denied(401, 'replayed', '這個登入憑證已經用過，請重新登入', 'login.replayed');

        const accountHash = sha256(`https://accounts.google.com|${id.sub}`);
        db.prepare('INSERT OR IGNORE INTO teachers (id, account_hash, created_at) VALUES (?,?,?)').run(`t_${randomBytes(12).toString('base64url')}`, accountHash, t);
        const teacher = db.prepare('SELECT * FROM teachers WHERE account_hash = ?').get(accountHash);
        const who = { teacher: teacher.id, device: deviceId };
        if (teacher.status !== 'active') { log(req, 'login.suspended', null, who); return fail(reply, 403, 'suspended', '這個帳號已停用，請聯絡管理者'); }
        const device = db.prepare('SELECT * FROM teacher_devices WHERE teacher_id = ? AND device_id = ?').get(teacher.id, deviceId);
        if (device?.revoked_at) { log(req, 'login.revoked_device', null, who); return fail(reply, 403, 'device_revoked', '這台裝置已被撤銷，請到另一台裝置重新允許'); }
        const known = db.prepare('SELECT COUNT(*) n FROM teacher_devices WHERE teacher_id = ?').get(teacher.id).n;
        if (!device && known >= TEACHER_LIMITS.devicesPerTeacher) return fail(reply, 409, 'too_many_devices', '登入過的裝置太多，請聯絡管理者');
        db.prepare('INSERT INTO teacher_devices (teacher_id, device_id, first_seen, last_seen) VALUES (?,?,?,?) ON CONFLICT (teacher_id, device_id) DO UPDATE SET last_seen = excluded.last_seen').run(teacher.id, deviceId, t, t);
        log(req, 'login', null, who);
        const newDevice = !device && known > 0;                 // 第一台裝置不必提醒
        if (newDevice) log(req, 'notice.new_device', null, who);

        dropSessions(s => s.expiresAt <= t);
        const mine = [...sessions].filter(([, s]) => s.teacher === teacher.id);
        mine.slice(0, Math.max(0, mine.length - TEACHER_LIMITS.sessionsPerTeacher + 1)).forEach(([k]) => sessions.delete(k));
        const token = randomBytes(32).toString('base64url'); const expiresAt = t + TEACHER_LIMITS.sessionMs;
        sessions.set(sha256(token), { ...who, expiresAt });
        return { token, expiresAt, newDevice };
    });

    /** 每次請求都重新確認：登入有效、帳號沒停用、裝置沒被撤銷 */
    const signedIn = async (req, reply) => {
        const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.headers.authorization || '');
        const key = m && sha256(m[1]); const s = key && sessions.get(key);
        const ok = s && s.expiresAt > now() && db.prepare(`SELECT t.wiped_at FROM teachers t JOIN teacher_devices d ON d.teacher_id = t.id
            WHERE t.id = ? AND d.device_id = ? AND t.status = 'active' AND d.revoked_at IS NULL`).get(s.teacher, s.device);
        if (!ok) { if (key) sessions.delete(key); return fail(reply, 401, 'unauthenticated', '請重新登入'); }
        req.who = s; req.sessionKey = key; req.wiped = !!ok.wiped_at;
    };
    /** 永久刪除後，其他電腦不可以把資料自動補傳回來；要老師明確重新啟用 */
    const storeOpen = async (req, reply) => { if (req.wiped) return fail(reply, 410, 'store_deleted', '主機上的資料已永久刪除，同步已停止'); };
    // 在解析內容之前就檢查登入：沒登入的人不能讓伺服器處理大量資料
    const auth = { onRequest: [signedIn] }; const data = { onRequest: [signedIn, storeOpen] };
    const noInput = { querystring: EMPTY };

    app.post('/api/store/logout', auth, async (req) => { sessions.delete(req.sessionKey); return { ok: true }; });

    // ------------------------------------------------------------ 讀取
    const refOf = (r) => ({ teacher: r.teacher_id, table: r.tbl, id: r.id, rev: r.rev });
    /** 一列的公開形式；解不開（損壞或被動過手腳）時回 bad，同步引擎會跳過並回報，不會拿來覆蓋 */
    const publicRow = (r, content) => {
        const meta = { id: r.id, rev: r.rev, updatedAt: r.updated_at, deleted: !!r.deleted, device: r.device };
        try { return { ...meta, hash: keyring.openHash(refOf(r), r.hash), ...(content && !r.deleted ? { entity: JSON.parse(keyring.openContent(refOf(r), r.content)) } : {}) }; }
        catch { return { ...meta, hash: '', bad: true }; }
    };
    const getRow = db.prepare('SELECT * FROM teacher_rows WHERE teacher_id = ? AND tbl = ? AND id = ?');

    // 整份清單一次回傳（同一個時間點）；分頁可能漏掉某幾筆，同步引擎會誤以為雲端缺資料而重傳。
    // 帶 since（上次拿到的 cursor）時只回有變動的列，另外附總筆數讓前端核對合併後是不是完整。
    // epoch：程式重新啟動（例如還原備份）或永久刪除後就換，舊的 cursor 一律失效、重新傳全部。
    const epochs = new Map();
    const epochOf = (teacher) => { if (!epochs.has(teacher)) epochs.set(teacher, randomBytes(9).toString('hex')); return epochs.get(teacher); };
    const lastSeq = db.prepare('SELECT COALESCE(MAX(seq), 0) n FROM teacher_rows WHERE teacher_id = ?');
    app.get('/api/store/manifest', { ...data, schema: { querystring: { type: 'object', additionalProperties: false, properties: { since: { type: 'string', pattern: '^[0-9a-f]{18}\\.[0-9]{1,12}$' } } } } }, async (req) => {
        const me = req.who.teacher; const [epoch, seq] = (req.query.since || '.').split('.');
        const full = epoch !== epochOf(me); const tables = {};
        for (const r of db.prepare('SELECT teacher_id, tbl, id, rev, hash, deleted, updated_at, device FROM teacher_rows WHERE teacher_id = ? AND seq > ?').iterate(me, full ? -1 : Number(seq))) {
            const p = publicRow(r, false);
            (tables[r.tbl] ??= []).push([p.id, p.rev, p.hash, p.updatedAt, p.deleted ? 1 : 0, p.device, p.bad ? 1 : 0]);
        }
        return { tables, full, cursor: `${epochOf(me)}.${lastSeq.get(me).n}`, count: db.prepare('SELECT COUNT(*) n FROM teacher_rows WHERE teacher_id = ?').get(me).n };
    });

    const heavy = new Map();                                    // 老師 → { since, rows, told }
    const countDownload = (req, n) => {
        const t = now(); let h = heavy.get(req.who.teacher);
        if (!h || t - h.since >= TEACHER_LIMITS.heavyWindowMs) heavy.set(req.who.teacher, h = { since: t, rows: 0, told: false });
        h.rows += n;
        if (h.rows > TEACHER_LIMITS.heavyRows && !h.told) { h.told = true; log(req, 'notice.heavy_download', h.rows); }
    };
    app.post('/api/store/rows/read', { ...data, schema: body({ table: TABLE, ids: { type: 'array', minItems: 1, maxItems: STORE_LIMITS.rowsPerRequest, items: ID }, content: { type: 'boolean' } }) }, async (req, reply) => {
        const { table, ids, content } = req.body;
        const found = ids.map(id => getRow.get(req.who.teacher, table, id));
        if (found.some(r => !r)) return notFound(reply);
        if (content) { log(req, 'rows.read', found.length); countDownload(req, found.length); }
        return { rows: found.map(r => publicRow(r, content)) };
    });

    // ------------------------------------------------------------ 寫入：同一個交易內比對版本，任何一筆不符就整批不寫
    const ROW = { type: 'object', additionalProperties: false, required: ['id', 'expectRev', 'hash', 'updatedAt', 'deleted'], properties: {
        id: ID, expectRev: { type: 'integer', minimum: 0, maximum: 1e9 }, hash: { type: 'string', pattern: '^([0-9a-f]{16})?$' },
        updatedAt: { type: 'integer', minimum: 0, maximum: 1e14 }, deleted: { type: 'boolean' }, entity: { type: 'object' } } };
    const rowProblem = (table, r) => {
        if (r.deleted) return r.entity !== undefined || r.hash !== '' || r.expectRev === 0 ? '刪除不可以帶內容' : null;
        if (!r.entity || String(r.entity.id) !== r.id) return '內容與編號不符';
        if (blockedField(table, r.entity)) return '主機不接受學生姓名或不認得的欄位';
        if (entityHash(r.entity) !== r.hash) return '內容與雜湊不符';
        return Buffer.byteLength(JSON.stringify(r.entity)) > STORE_LIMITS.entityBytes ? '單筆資料太大' : null;
    };
    const write = db.transaction((who, table, rows) => {
        const t = now(); const seq = lastSeq.get(who.teacher).n + 1; const stale = []; let missing = false; let written = 0; let created = 0;
        for (const r of rows) {
            const cur = getRow.get(who.teacher, table, r.id); const rev = r.expectRev + 1;
            if (!cur && r.expectRev > 0) { missing = true; continue; }
            // 上次其實寫成功、只是回應遺失：同一台裝置重送同樣內容，視為成功
            if (cur && cur.rev === rev && !!cur.deleted === r.deleted && cur.device === who.device && publicRow(cur, false).hash === r.hash && !publicRow(cur, false).bad) continue;
            if ((cur?.rev ?? 0) !== r.expectRev) { stale.push(r.id); continue; }
            const ref = { teacher: who.teacher, table, id: r.id, rev };
            const content = r.deleted ? null : keyring.sealContent(ref, JSON.stringify(r.entity));
            if (cur) {
                if (cur.content) db.prepare('INSERT INTO row_history (teacher_id, tbl, id, rev, updated_at, device, content, replaced_at) VALUES (?,?,?,?,?,?,?,?)').run(who.teacher, table, r.id, cur.rev, cur.updated_at, cur.device, cur.content, t);
                db.prepare('UPDATE teacher_rows SET rev = ?, hash = ?, deleted = ?, updated_at = ?, device = ?, written_at = ?, content = ?, seq = ? WHERE teacher_id = ? AND tbl = ? AND id = ?')
                    .run(rev, keyring.sealHash(ref, r.hash), r.deleted ? 1 : 0, r.updatedAt, who.device, t, content, seq, who.teacher, table, r.id);
            } else {
                db.prepare('INSERT INTO teacher_rows (teacher_id, tbl, id, rev, hash, deleted, updated_at, device, written_at, content, seq) VALUES (?,?,?,?,?,0,?,?,?,?,?)')
                    .run(who.teacher, table, r.id, rev, keyring.sealHash(ref, r.hash), r.updatedAt, who.device, t, content, seq);
                created++;
            }
            written++;
        }
        const full = created > 0 && db.prepare('SELECT COUNT(*) n FROM teacher_rows WHERE teacher_id = ?').get(who.teacher).n > TEACHER_LIMITS.rowsPerTeacher;
        if (missing || stale.length || full) throw Object.assign(new Error('rejected'), { rejected: { missing, stale, full } });
        return written;
    });
    app.put('/api/store/rows', { ...data, bodyLimit: STORE_LIMITS.requestBytes, schema: body({ table: TABLE, rows: { type: 'array', minItems: 1, maxItems: STORE_LIMITS.rowsPerRequest, items: ROW } }) }, async (req, reply) => {
        const { table, rows } = req.body;
        const problem = rows.map(r => rowProblem(table, r)).find(Boolean);
        if (problem) return fail(reply, 400, 'bad_row', problem);
        let written;
        try { written = write.immediate(req.who, table, rows); }
        catch (e) {
            if (!e.rejected) throw e;
            if (e.rejected.missing) return notFound(reply);
            if (e.rejected.stale.length) return fail(reply, 409, 'stale', '其他裝置剛剛改過同一筆資料', { ids: e.rejected.stale });
            return fail(reply, 413, 'store_full', '資料筆數超過上限，請聯絡管理者');
        }
        const deleted = rows.filter(r => r.deleted).length;
        if (written) log(req, 'rows.write', written);
        if (deleted) log(req, 'rows.delete', deleted);
        return { ok: true, written };
    });

    // ------------------------------------------------------------ 舊版本、匯出、永久刪除
    app.post('/api/store/history', { ...data, schema: body({ table: TABLE, id: ID }) }, async (req, reply) => {
        const { table, id } = req.body;
        if (!getRow.get(req.who.teacher, table, id)) return notFound(reply);
        const rows = db.prepare('SELECT * FROM row_history WHERE teacher_id = ? AND tbl = ? AND id = ? AND replaced_at >= ? ORDER BY rev DESC').all(req.who.teacher, table, id, now() - TEACHER_LIMITS.historyDays * DAY);
        log(req, 'history.read', rows.length);
        return { versions: rows.map(r => {
            const meta = { rev: r.rev, updatedAt: r.updated_at, replacedAt: r.replaced_at, device: r.device };
            try { return { ...meta, entity: JSON.parse(keyring.openContent(refOf(r), r.content)) }; } catch { return { ...meta, bad: true }; }
        }) };
    });

    /** v6 備份格式，老師端可以直接匯入。姓名不在主機上，用「N號」代替 */
    app.get('/api/store/export', { ...data, schema: noInput }, async (req, reply) => {
        const state = {}; const meta = {}; let n = 0; let bad = 0;
        for (const r of db.prepare('SELECT * FROM teacher_rows WHERE teacher_id = ? AND deleted = 0 ORDER BY tbl, id').iterate(req.who.teacher)) {
            const settled = r.tbl === 'settings' && r.id === 'lastSettledDate';      // 備份格式放在 meta
            if (!settled && !BACKUP_TABLES.includes(r.tbl)) continue;
            const p = publicRow(r, true);
            if (p.bad) { bad++; continue; }
            if (settled) { meta.lastSettledDate = p.entity.value || {}; continue; }
            (state[r.tbl] ??= []).push(withLocalNames(r.tbl, p.entity)); n++;
        }
        if (bad) return fail(reply, 500, 'damaged', `有 ${bad} 筆資料無法解開，已停止匯出，請聯絡管理者`);
        log(req, 'export', n); countDownload(req, n);
        return buildBackup(state, { dataVersion: TEACHER_LIMITS.exportVersion, appVersion: 'teacher-store', now: now(), meta });
    });

    app.post('/api/store/wipe', { ...data, schema: body({ confirm: { type: 'string', const: WIPE_CONFIRM } }) }, async (req) => {
        const removed = db.transaction(() => {
            const n = db.prepare('DELETE FROM teacher_rows WHERE teacher_id = ?').run(req.who.teacher).changes;
            db.prepare('DELETE FROM row_history WHERE teacher_id = ?').run(req.who.teacher);
            db.prepare('UPDATE teachers SET wiped_at = ? WHERE id = ?').run(now(), req.who.teacher);
            log(req, 'wipe', n);
            return n;
        }).immediate();
        epochs.delete(req.who.teacher);
        db.pragma('wal_checkpoint(TRUNCATE)');                  // 舊內容不留在 WAL 檔
        return { ok: true, removed };
    });
    app.post('/api/store/reopen', { ...auth, schema: body({ confirm: { type: 'string', const: REOPEN_CONFIRM } }) }, async (req) => {
        db.prepare('UPDATE teachers SET wiped_at = NULL WHERE id = ?').run(req.who.teacher);
        log(req, 'reopen');
        return { ok: true };
    });

    // ------------------------------------------------------------ 裝置與活動紀錄
    app.get('/api/store/devices', { ...auth, schema: noInput }, async (req) => ({
        devices: db.prepare('SELECT * FROM teacher_devices WHERE teacher_id = ? ORDER BY first_seen, device_id').all(req.who.teacher)
            .map(d => ({ deviceId: d.device_id, firstSeen: d.first_seen, lastSeen: d.last_seen, revokedAt: d.revoked_at, current: d.device_id === req.who.device })),
    }));
    for (const [action, value] of [['revoke', () => now()], ['restore', () => null]]) {
        app.post(`/api/store/devices/:deviceId/${action}`, { ...auth, schema: { params: { type: 'object', required: ['deviceId'], properties: { deviceId: DEVICE } }, body: EMPTY } }, async (req, reply) => {
            const { deviceId } = req.params;
            if (!db.prepare('UPDATE teacher_devices SET revoked_at = ? WHERE teacher_id = ? AND device_id = ?').run(value(), req.who.teacher, deviceId).changes) return notFound(reply);
            log(req, `device.${action}`);
            if (action === 'revoke') dropSessions(s => s.teacher === req.who.teacher && s.device === deviceId);
            return { ok: true };
        });
    }
    /** 老師自己的存取紀錄；action 以 notice. 開頭的是要提醒老師的（新裝置、短時間大量下載） */
    app.get('/api/store/activity', { ...auth, schema: noInput }, async (req) => ({
        entries: db.prepare('SELECT ts, device_id AS deviceId, action, count FROM access_log WHERE teacher_id = ? ORDER BY seq DESC LIMIT 200').all(req.who.teacher),
    }));

    return app;
};
