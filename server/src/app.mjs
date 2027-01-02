// v6.2 學生系統最小 API（ADR-015～020）。buildApp() 只組裝，不監聽埠號；正式入口在 server/main.mjs。
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { timingSafeEqual, randomUUID, createHmac, createHash } from 'node:crypto';
import { verifyGoogleIdToken, IdTokenError } from '../../src/auth/id-token.js';
import { validateProjection, projectionHash } from '../../src/core/student-projection.js';
import { summarizeCare, nextSlot, isCareAction, DAILY_CARE_LIMIT, CARE_BADGES } from '../../src/core/care.js';
import { localDate } from '../../src/core/dates.js';
import { simpleOf, isSimpleState } from '../../src/core/homework.js';
import { canRequest, ACCESSORY_LIMITS, REJECT_REASONS } from '../../src/core/accessory-requests.js';
import { defaultAppearance, validateAppearance, validateEquipped, dropUnowned, AVATAR_SLOTS } from '../../src/data/avatar-catalog.js';
import { generateUsername, generateInitialPassword, generateCode, normalizeCode, hashPassword, verifyPassword, dummyVerify, passwordProblem, newToken, sha256 } from './passwords.mjs';

export const LIMITS = Object.freeze({
    studentIdleMs: 2 * 3600_000, studentAbsMs: 12 * 3600_000, teacherAbsMs: 8 * 3600_000,
    idTokenMaxAgeS: 600,
    userFailLock: 5, userLockBaseMs: 60_000, userLockMaxMs: 15 * 60_000,
    ipWindowMs: 15 * 60_000, ipFailLimit: 200, teacherIpFailLimit: 20,
    classesPerTeacher: 30, accountsPerClass: 80, uncountedCarePerDay: 30,
    projectionBody: 2 * 1024 * 1024, defaultBody: 16 * 1024,
    helperRowsPerDay: 3000, inboxPage: 500, inboxKeepDays: 120,
    // P2：自助開班、邀請、申請、綁定碼、管理員（docs/V62-MULTICLASS-DESIGN.md §7）
    classesPerDay: 10, invitesPerClass: 3, inviteDefaultDays: 7, inviteMaxDays: 30, inviteDefaultUses: 60,
    pendingPerClass: 100, codeUserFails: 10, codeIpFails: 50, claimDays: 30, joinKeepDays: 30,
    adminAbsMs: 4 * 3600_000, resetRequestDays: 14, auditPage: 200, teacherAllowMax: 500,
    // P3：用 Google 建立新的學生帳號，每個 IP 每 15 分鐘最多 60 個（一整班在同一個學校網路也夠用；每個都要有真的 Google 帳號）
    googleNewPerIp: 60,
    // P5（獨立審查）：開放註冊時，一位老師一天能產生的帳號、綁定碼，以及一個班一天能開的邀請碼都有上限（Argon2 和資料列不會被灌爆）
    accountsPerTeacherDay: 300, claimCodesPerTeacherDay: 300, invitesPerClassDay: 20,
    // 隱私（上線前）：稽核紀錄保存 365 天，之後自動刪除（寫入新紀錄時順便清，最多每小時一次）
    auditKeepDays: 365,
});
const DAY = 86400_000;
const STALE_SEEN_MS = 60_000;      // last_seen 最多每分鐘更新一次

const json = (reply, code, body) => reply.code(code).type('application/json; charset=utf-8').send(body);
const fail = (reply, code, error, message) => json(reply, code, { error, message });
const safeEq = (a, b) => {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const x = Buffer.from(a); const y = Buffer.from(b);                 // 比較位元組長度（非 ASCII 字元不會讓 timingSafeEqual 丟例外，BUG-024）
    return x.length === y.length && timingSafeEqual(x, y);
};

const STATIC_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.glb': 'model/gltf-binary', '.json': 'application/json; charset=utf-8' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
/**
 * 批次 E4（ADR-036）：學生頁面要畫 3D 角色，只在「頁面」（不是 API 回應）多允許兩件事：
 *  - script-src 'wasm-unsafe-eval'：meshopt 解壓縮器是 WebAssembly（只允許編譯 wasm，不允許 eval 或 inline script）
 *  - img-src／connect-src blob:：GLTFLoader 把模型裡的貼圖轉成 blob: 網址再讀（只能是本頁自己產生的 blob）
 */
const CSP_PAGE = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
/** P3：學生 Google 登入打開時，學生頁面（不含 API）只多允許 Google 登入元件需要的網址（Google 官方 CSP 說明列出的四項） */
const GSI = 'https://accounts.google.com/gsi/';
const CSP_GOOGLE = `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' ${GSI}client; style-src 'self' 'unsafe-inline' ${GSI}style; frame-src ${GSI}; img-src 'self' data: blob:; connect-src 'self' blob: ${GSI}; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;

/** 沒有參數的 querystring：多帶任何欄位（例如 ?studentId=）都回 400 */
const NO_QUERY = { type: 'object', additionalProperties: false, properties: {} };
const KEY = { type: 'string', pattern: '^[A-Za-z0-9_-]{8,64}$' };
/**
 * 學生端路徑上的「我在這一班的代號」（v3 多班級）＝自己的成員 id。只是「選哪一班」，權限一律由後端核對這個成員屬於登入的人。
 * 刻意不用教師端的 classKey：學生端的回應從來不含 classKey（縱深防禦，見 server-student 測試）。
 */
const MEMBER_PARAMS = { type: 'object', additionalProperties: false, required: ['memberId'], properties: { memberId: { type: 'string', pattern: '^s_[A-Za-z0-9_-]{8,64}$' } } };

/**
 * @param {{ db, config: { clientId, teacherOrigins: string[], studentOrigins: string[], cookieSecure?: boolean, ipSalt: string, staticRoot?: string, logger?: boolean,
 *           teacherSignup?: 'allowlist'|'open', teacherAllow?: string[], adminEmails?: string[], adminOrigins?: string[], codePepper?: string },
 *           jwks: () => Promise<{keys: object[]}>, now?: () => number, https?: { key, cert } }} opts
 *   jwks：取得 Google 公開金鑰（正式環境＝Google 的 JWKS；測試＝測試金鑰）。驗證本身永遠執行。
 *   https：選用。正式環境由反向代理處理 TLS（不用）；E2E 用自簽憑證，讓 Secure Cookie 在每個瀏覽器都有效。
 */
export const buildApp = ({ db, config, jwks, now = () => Date.now(), https }) => {
    if (!config?.clientId) throw new Error('缺少 Google OAuth Client ID');
    if (!config.ipSalt || config.ipSalt.length < 16) throw new Error('ipSalt 至少 16 個字元');
    const signupMode = config.teacherSignup ?? 'allowlist';
    const studentGoogle = config.studentGoogle === true;          // P3（D6）：學生 Google 登入，預設關閉
    if (!['allowlist', 'open'].includes(signupMode)) throw new Error('teacherSignup 只能是 allowlist 或 open');
    const cookieSecure = config.cookieSecure !== false;
    const COOKIE = cookieSecure ? '__Host-fhes_sid' : 'fhes_sid';
    const app = Fastify({
        logger: config.logger ?? false, bodyLimit: LIMITS.defaultBody, trustProxy: config.trustProxy ?? false,
        ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } },
        genReqId: () => randomUUID(),
        ...(https ? { https } : {}),
    });
    app.register(cookie);

    // ------------------------------------------------------------ 共用：稽核、限流、session
    const ipHash = (req) => sha256(`${config.ipSalt}|${req.ip}`).slice(0, 24);
    let auditPrunedAt = -Infinity;
    const audit = (req, actorKind, actorId, action, target = null, detail = null) => {
        const t = now();
        if (t - auditPrunedAt >= 3600_000) { auditPrunedAt = t; db.prepare('DELETE FROM audit_events WHERE ts < ?').run(t - LIMITS.auditKeepDays * 86400_000); }
        db.prepare('INSERT INTO audit_events (ts, actor_kind, actor_id, action, target, detail, ip_hash) VALUES (?,?,?,?,?,?,?)')
            .run(t, actorKind, actorId, action, target, detail ? JSON.stringify(detail) : null, ipHash(req));
    };

    const rlGet = (key) => db.prepare('SELECT * FROM rate_limits WHERE key = ?').get(key);
    /** 固定視窗計數（IP） */
    const ipFailures = (key) => { const r = rlGet(key); return r && now() - r.window_start < LIMITS.ipWindowMs ? r.count : 0; };
    const ipFail = (key) => {
        const r = rlGet(key); const t = now();
        if (!r || t - r.window_start >= LIMITS.ipWindowMs) db.prepare('INSERT OR REPLACE INTO rate_limits (key, count, window_start, last_at) VALUES (?,1,?,?)').run(key, t, t);
        else db.prepare('UPDATE rate_limits SET count = count + 1, last_at = ? WHERE key = ?').run(t, key);
    };
    const ipUndo = (key) => db.prepare('UPDATE rate_limits SET count = MAX(0, count - 1) WHERE key = ?').run(key);
    /** 帳號鎖定：連續失敗 5 次起，鎖 1、2、4… 分鐘，最多 15 分鐘（不論帳號是否存在都計） */
    const userLockedFor = (key) => {
        const r = rlGet(key); if (!r || r.count < LIMITS.userFailLock) return 0;
        const dur = Math.min(LIMITS.userLockMaxMs, LIMITS.userLockBaseMs * 2 ** (r.count - LIMITS.userFailLock));
        return Math.max(0, r.last_at + dur - now());
    };
    const userFail = (key) => { const t = now(); const r = rlGet(key);
        if (!r) db.prepare('INSERT INTO rate_limits (key, count, window_start, last_at) VALUES (?,1,?,?)').run(key, t, t);
        else db.prepare('UPDATE rate_limits SET count = count + 1, last_at = ? WHERE key = ?').run(t, key); };
    const rlReset = (key) => db.prepare('DELETE FROM rate_limits WHERE key = ?').run(key);

    const createSession = (kind, subjectId, scope = 'full') => {
        const token = newToken(); const t = now();
        const csrf = kind === 'student' ? newToken() : null;
        const abs = { student: LIMITS.studentAbsMs, teacher: LIMITS.teacherAbsMs, admin: LIMITS.adminAbsMs }[kind];
        db.prepare('INSERT INTO sessions (id_hash, kind, subject_id, scope, csrf, created_at, last_seen, expires_at) VALUES (?,?,?,?,?,?,?,?)')
            .run(sha256(token), kind, subjectId, scope, csrf, t, t, t + abs);
        return { token, csrf, expiresAt: t + abs };
    };
    const revokeSession = (token) => token && db.prepare('UPDATE sessions SET revoked_at = ? WHERE id_hash = ? AND revoked_at IS NULL').run(now(), sha256(token));
    const revokeAllOf = (kind, subjectId) => db.prepare('UPDATE sessions SET revoked_at = ? WHERE kind = ? AND subject_id = ? AND revoked_at IS NULL').run(now(), kind, subjectId);
    const liveSession = (token, kind) => {
        if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
        const s = db.prepare('SELECT * FROM sessions WHERE id_hash = ? AND kind = ?').get(sha256(token), kind);
        const t = now();
        if (!s || s.revoked_at || s.expires_at <= t) return null;
        if (kind === 'student' && t - s.last_seen > LIMITS.studentIdleMs) { revokeSession(token); return null; }
        if (t - s.last_seen > STALE_SEEN_MS) db.prepare('UPDATE sessions SET last_seen = ? WHERE id_hash = ?').run(t, s.id_hash);
        return s;
    };
    const setStudentCookie = (reply, token) => reply.setCookie(COOKIE, token, { httpOnly: true, secure: cookieSecure, sameSite: 'strict', path: '/', maxAge: LIMITS.studentAbsMs / 1000 });
    const clearStudentCookie = (reply) => reply.clearCookie(COOKIE, { httpOnly: true, secure: cookieSecure, sameSite: 'strict', path: '/' });

    // ------------------------------------------------------------ 安全標頭
    app.addHook('onSend', async (req, reply, payload) => {
        reply.header('X-Content-Type-Options', 'nosniff');
        reply.header('Referrer-Policy', 'no-referrer');
        reply.header('X-Frame-Options', 'DENY');
        // Google 登入用彈出視窗：開關打開時學生頁面改成 same-origin-allow-popups（Google 的建議），API 回應不變
        const isPage = !req.url.startsWith('/api/');
        const gPage = studentGoogle && isPage;
        reply.header('Cross-Origin-Opener-Policy', gPage ? 'same-origin-allow-popups' : 'same-origin');
        reply.header('Content-Security-Policy', gPage ? CSP_GOOGLE : isPage ? CSP_PAGE : CSP);
        if (cookieSecure) reply.header('Strict-Transport-Security', 'max-age=31536000');
        if (req.url.startsWith('/api/') || req.routeOptions?.url?.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
        return payload;
    });
    app.setErrorHandler((err, req, reply) => {
        if (err.validation) return fail(reply, 400, 'bad_request', '請求格式不正確');
        if (err.statusCode === 413 || err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return fail(reply, 413, 'too_large', '資料太大');
        if (err.statusCode && err.statusCode < 500) return fail(reply, err.statusCode, 'bad_request', '請求格式不正確');
        req.log.error(err);
        return fail(reply, 500, 'server_error', '伺服器發生錯誤，請稍後再試');
    });
    app.setNotFoundHandler((req, reply) => fail(reply, 404, 'not_found', '找不到'));

    // ------------------------------------------------------------ 教師與管理員：CORS（只允許設定的來源；Bearer，不用 Cookie）
    const teacherOriginOk = (o) => (config.teacherOrigins || []).includes(o);
    const adminOriginOk = (o) => (config.adminOrigins || config.teacherOrigins || []).includes(o);
    const studentOriginOk = (o) => (config.studentOrigins || []).includes(o);
    // BUG-022：allowlist 模式（預設）只有名單上的老師（完整 email 或 @網域）可以使用。
    // open 模式（D5，FHES_TEACHER_SIGNUP=open）：任何 email 已驗證的 Google 帳號都可以自助註冊成老師；靠限流、停權、稽核管理（T29）。
    // 兩種模式都要求 email_verified；老師只拿得到自己開的班，Email 或網域不會帶來任何別人班級的權限。
    // v6.5：名單＝設定檔 FHES_TEACHER_ALLOW（唯讀）＋管理員在管理頁加入的（teacher_allow 資料表）
    const allow = (config.teacherAllow || []).map(x => String(x).trim().toLowerCase()).filter(Boolean);
    const adminAllow = () => db.prepare('SELECT entry FROM teacher_allow').all().map(r => r.entry);
    const onAllowlist = (id) => {
        const email = String(id.email || '').toLowerCase();
        return !!email && [...allow, ...adminAllow()].some(a => a.startsWith('@') ? email.endsWith(a) : email === a);
    };
    const teacherAllowed = (id) => !!id.emailVerified && !!id.email && (signupMode === 'open' || onAllowlist(id));
    const adminEmails = (config.adminEmails || []).map(x => String(x).trim().toLowerCase()).filter(Boolean);
    // 用解析後的路由判斷，不看 req.url：網址可以編碼（/api/%61dmin/…），字串比對會被繞過（和老師端主機 PR #20 同一個修法）。
    // 找不到的網址（沒有路由，或只落到學生靜態檔的萬用路由）也檢查：帶了 Origin 就必須是設定過的來源之一。
    app.addHook('onRequest', async (req, reply) => {
        const route = req.routeOptions?.url;
        const isTeacher = !!route?.startsWith('/api/teacher/'); const isAdmin = !!route?.startsWith('/api/admin/');
        const origin = req.headers.origin;
        if (!isTeacher && !isAdmin) {
            const unknown = route === undefined || route === '/*';
            if (unknown && origin !== undefined && !teacherOriginOk(origin) && !adminOriginOk(origin) && !studentOriginOk(origin)) return fail(reply, 403, 'origin', '不允許的來源');
            return;
        }
        if (origin !== undefined && !(isAdmin ? adminOriginOk(origin) : teacherOriginOk(origin))) return fail(reply, 403, 'origin', '不允許的來源');
        if (origin) { reply.header('Access-Control-Allow-Origin', origin); reply.header('Vary', 'Origin'); }
        if (req.method === 'OPTIONS') {
            reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT');
            reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
            reply.header('Access-Control-Max-Age', '600');
            return reply.code(204).send();
        }
    });
    app.options('/api/teacher/*', async (req, reply) => reply.code(204).send());
    app.options('/api/admin/*', async (req, reply) => reply.code(204).send());

    /** Google ID token：驗簽、aud、iss、nonce、時效（找不到 kid 時強制重抓一次金鑰）。失敗丟 IdTokenError */
    const verifyIdToken = async (credential, nonce) => {
        const opts = { clientId: config.clientId, nonce, now: now() };
        let id;
        try { id = await verifyGoogleIdToken(credential, { ...opts, jwks: await jwks() }); }
        catch (e) { if (e instanceof IdTokenError && e.code === 'kid') id = await verifyGoogleIdToken(credential, { ...opts, jwks: await jwks(true) }); else throw e; }
        if (id.iat < now() - LIMITS.idTokenMaxAgeS * 1000) throw new IdTokenError('iat', '登入憑證太舊，請重新登入');
        return id;
    };
    /** BUG-023 防重放：以「簽章涵蓋的內容」（header.payload）為鍵；同一張 token 不論用在老師或管理員登入都只能用一次 */
    const consumeIdToken = (credential, id) => {
        const tokenHash = sha256(credential.split('.').slice(0, 2).join('.'));
        db.prepare('DELETE FROM used_id_tokens WHERE expires_at < ?').run(now());
        try { db.prepare('INSERT INTO used_id_tokens (token_hash, expires_at) VALUES (?, ?)').run(tokenHash, id.exp + 120_000); return true; }
        catch { return false; }
    };
    /** 這個 Google 身分屬於哪個 user（含 kind：student／staff）；沒有就是 null */
    const identityUser = (subjectHash) => db.prepare("SELECT u.id, u.kind FROM auth_identities a JOIN users u ON u.id = a.user_id WHERE a.provider = 'google' AND a.subject_hash = ?").get(subjectHash) || null;
    /** 同一個 Google 身分只會有一個 user（不依 Email 合併）；沒有就建立（kind：老師／管理員＝staff，學生＝student）。要在交易內呼叫 */
    const userForIdentity = (subjectHash, t, kind = 'staff') => {
        const ident = identityUser(subjectHash);
        if (ident) return ident.id;
        const userId = `u_${newToken().slice(0, 20)}`;
        db.prepare("INSERT INTO users (id, status, kind, created_at, updated_at) VALUES (?, 'active', ?, ?, ?)").run(userId, kind, t, t);
        db.prepare("INSERT INTO auth_identities (id, user_id, provider, subject_hash, created_at) VALUES (?, ?, 'google', ?, ?)").run(`ai_${newToken().slice(0, 20)}`, userId, subjectHash, t);
        return userId;
    };

    // 邀請碼／綁定碼只存 HMAC（金鑰和 IP 雜湊的鹽分開推導；也可以用 codePepper 另外指定）
    const codeKey = sha256(`fhes-code-v1|${config.codePepper || config.ipSalt}`);
    const codeHash = (code) => createHmac('sha256', codeKey).update(code).digest('hex');
    /** 輸入代碼錯誤的限流：每個 user 10 次、每個 IP 50 次／15 分鐘（T26） */
    const codeKeys = (req, userId) => [`code-u:${userId}`, `code-ip:${ipHash(req)}`];
    const codeLimited = (req, userId) => { const [u, i] = codeKeys(req, userId); return ipFailures(u) >= LIMITS.codeUserFails || ipFailures(i) >= LIMITS.codeIpFails; };
    const codeFail = (req, userId) => codeKeys(req, userId).forEach(ipFail);
    /** 學生自己填的名字：去掉控制字元與方向控制字元、壓縮空白，1～20 個字 */
    const cleanName = (s) => {
        // eslint-disable-next-line no-control-regex
        const v = String(s ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
        const n = [...v].length;
        return n >= 1 && n <= 20 ? v : null;
    };

    const requireTeacher = async (req, reply) => {
        const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.headers.authorization || '');
        const s = m && liveSession(m[1], 'teacher');
        if (!s) return fail(reply, 401, 'unauthenticated', '請重新登入');
        // 停權立即生效（不必等工作階段過期）
        if (db.prepare('SELECT status FROM teachers WHERE id = ?').get(s.subject_id)?.status !== 'active') { revokeSession(m[1]); return fail(reply, 401, 'unauthenticated', '請重新登入'); }
        req.teacherId = s.subject_id; req.teacherToken = m[1];
    };
    /** 班級必須屬於這位教師；否則一律 404（不透露是否存在） */
    const ownClass = (req, reply) => {
        const c = db.prepare('SELECT * FROM classes WHERE id = ? AND teacher_id = ?').get(req.params.classKey, req.teacherId);
        if (!c) { fail(reply, 404, 'not_found', '找不到這個班級'); return null; }
        return c;
    };

    // ------------------------------------------------------------ 學生：同源 Cookie + CSRF + Origin
    /** v3：一個 user 可以是多個班級的成員；這裡只列「有效」的成員資格（班級也要是有效的） */
    const activeMembers = (userId) => db.prepare(`SELECT m.*, c.name AS class_name FROM student_accounts m JOIN classes c ON c.id = m.class_id
        WHERE m.user_id = ? AND m.status = 'active' AND c.status = 'active' ORDER BY m.created_at, m.id`).all(userId);
    /**
     * 能不能登入／繼續使用：帳號必須啟用；如果這個人在某些班是「有效或停用中」，其中至少要有一個仍然有效。
     * （和 v6.2 相同：唯一的班級被老師停用 → 不能登入、已登入的立刻失效。
     *  已經退出或被移出的班不算：沒有任何班級的人仍可登入，只能用邀請碼或綁定碼加入班級，看不到任何班級資料）
     */
    const canUse = (u) => {
        if (!u || u.status !== 'active') return false;
        const r = db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(m.status = 'active' AND c.status = 'active'), 0) AS live FROM student_accounts m JOIN classes c ON c.id = m.class_id WHERE m.user_id = ? AND m.status IN ('active', 'disabled')").get(u.id);
        return r.total === 0 || r.live > 0;
    };
    const loadStudent = (req) => {
        const s = liveSession(req.cookies?.[COOKIE], 'student');
        if (!s) return null;
        const u = db.prepare('SELECT * FROM users WHERE id = ?').get(s.subject_id);
        if (!canUse(u) || u.kind === 'staff') { revokeAllOf('student', s.subject_id); return null; }
        const cred = db.prepare('SELECT * FROM password_credentials WHERE user_id = ?').get(u.id) || null;
        return { session: s, user: u, cred };
    };
    const studentGuard = ({ write = false, allowPwChange = false } = {}) => async (req, reply) => {
        if (write && !studentOriginOk(req.headers.origin)) return fail(reply, 403, 'origin', '不允許的來源');
        const ctx = loadStudent(req);
        if (!ctx) { clearStudentCookie(reply); return fail(reply, 401, 'unauthenticated', '請重新登入'); }
        if (write && !safeEq(req.headers['x-fhes-csrf'], ctx.session.csrf)) return fail(reply, 403, 'csrf', '請重新整理頁面後再試');
        if (ctx.session.scope !== 'full' && !allowPwChange) return fail(reply, 403, 'password_change_required', '請先設定新密碼');
        req.student = ctx;
    };
    /**
     * 決定這個請求是「哪一班的哪一位學生」（ADR-027）：
     * - 路徑有 :memberId → 必須是這個 user 自己、而且仍然有效的成員資格；否則一律 404（不透露是否存在）。
     * - 舊路徑（沒有 classKey）→ 只有一個有效班級時照舊；多個班級要求先選班（409），不會默默用第一班。
     * 學生端永遠不接受前端送來的 studentId／localStudentId／groupId。
     */
    const withMember = async (req, reply) => {
        const userId = req.student.user.id;
        if (req.params?.memberId !== undefined) {
            const m = db.prepare(`SELECT m.* FROM student_accounts m JOIN classes c ON c.id = m.class_id
                WHERE m.id = ? AND m.user_id = ? AND m.status = 'active' AND c.status = 'active'`).get(req.params.memberId, userId);
            if (!m) return fail(reply, 404, 'not_found', '找不到這個班級');
            req.student.account = m; return;
        }
        const list = activeMembers(userId);
        if (list.length === 1) { req.student.account = list[0]; return; }
        if (!list.length) return fail(reply, 404, 'no_class', '你還沒有加入任何班級');
        return fail(reply, 409, 'choose_class', '你在好幾個班級，請先選擇班級');
    };
    /** 同一個處理函式同時掛在舊路徑與 /api/student/classes/:memberId/… */
    const studentRoute = (method, sub, { write = false, schema = {} }, handler) => {
        const guard = studentGuard({ write });
        app.route({ method, url: `/api/student/${sub}`, preHandler: [guard, withMember], schema, handler });
        app.route({ method, url: `/api/student/classes/:memberId/${sub}`, preHandler: [guard, withMember], schema: { ...schema, params: MEMBER_PARAMS }, handler });
    };
    const myProjection = (a) => db.prepare('SELECT * FROM student_projections WHERE class_id = ? AND local_student_id = ?').get(a.class_id, a.local_student_id);

    // ============================================================ 教師 API
    app.post('/api/teacher/session', {
        schema: { body: { type: 'object', additionalProperties: false, required: ['credential', 'nonce'], properties: { credential: { type: 'string', maxLength: 4096 }, nonce: { type: 'string', minLength: 8, maxLength: 128 } } } },
    }, async (req, reply) => {
        const ipKey = `tip:${ipHash(req)}`;
        if (ipFailures(ipKey) >= LIMITS.teacherIpFailLimit) return fail(reply, 429, 'rate_limited', '嘗試太多次，請稍後再試');
        const { credential, nonce } = req.body;
        let id;
        try { id = await verifyIdToken(credential, nonce); }
        catch (e) {
            ipFail(ipKey);
            audit(req, 'anonymous', null, 'teacher.session.fail', null, { code: e instanceof IdTokenError ? e.code : 'error' });
            return fail(reply, 401, 'invalid_token', '無法驗證 Google 登入，請重新登入');
        }
        if (!teacherAllowed(id)) {
            ipFail(ipKey);
            audit(req, 'anonymous', null, 'teacher.session.denied');
            return fail(reply, 403, 'not_allowed', '這個 Google 帳號沒有使用學生系統的權限，請聯絡管理者');
        }
        if (!consumeIdToken(credential, id)) { ipFail(ipKey); return fail(reply, 401, 'replayed', '這個登入憑證已經用過，請重新登入'); }
        const accountHash = sha256(`https://accounts.google.com|${id.sub}`);
        let t = db.prepare('SELECT * FROM teachers WHERE account_hash = ?').get(accountHash);
        if (!t && identityUser(accountHash)?.kind === 'student') {
            // P3：學生用 Google 登入過的身分不能變成老師（反過來，老師的身分也不能進學生頁）
            ipFail(ipKey);
            audit(req, 'anonymous', null, 'teacher.session.student');
            return fail(reply, 403, 'student_account', '這個 Google 帳號已經是學生帳號，不能當老師帳號使用');
        }
        if (!t) {
            // v3：老師也是平台 user（同一個 Google 身分只會有一個 user；不依 Email 合併）。signup 記錄是名單內還是自助註冊
            t = { id: `t_${newToken().slice(0, 16)}`, status: 'active' };
            const tt = now(); const signup = onAllowlist(id) ? 'allowlist' : 'self';
            db.transaction(() => {
                db.prepare('INSERT INTO teachers (id, account_hash, created_at, user_id, signup) VALUES (?,?,?,?,?)').run(t.id, accountHash, tt, userForIdentity(accountHash, tt), signup);
            }).immediate();
            audit(req, 'teacher', t.id, 'teacher.signup', null, { signup });
        }
        if (t.status === 'suspended') {
            audit(req, 'teacher', t.id, 'teacher.session.suspended');
            return fail(reply, 403, 'suspended', '這個老師帳號已被停用，請聯絡管理者');
        }
        const s = createSession('teacher', t.id);
        audit(req, 'teacher', t.id, 'teacher.session');
        return json(reply, 200, { token: s.token, expiresAt: s.expiresAt });
    });

    app.post('/api/teacher/logout', { preHandler: requireTeacher }, async (req, reply) => {
        revokeSession(req.teacherToken); return json(reply, 200, { ok: true });
    });

    app.post('/api/teacher/classes', {
        preHandler: requireTeacher,
        schema: { body: { type: 'object', additionalProperties: false, required: ['localClassId', 'name'], properties: { localClassId: { type: 'string', minLength: 1, maxLength: 64 }, name: { type: 'string', maxLength: 60 } } } },
    }, async (req, reply) => {
        const { localClassId, name } = req.body;
        let c = db.prepare('SELECT * FROM classes WHERE teacher_id = ? AND local_class_id = ?').get(req.teacherId, localClassId);
        if (!c) {
            if (db.prepare('SELECT COUNT(*) n FROM classes WHERE teacher_id = ?').get(req.teacherId).n >= LIMITS.classesPerTeacher) return fail(reply, 409, 'quota', `每位老師最多 ${LIMITS.classesPerTeacher} 個班級`);
            if (db.prepare('SELECT COUNT(*) n FROM classes WHERE teacher_id = ? AND created_at > ?').get(req.teacherId, now() - DAY).n >= LIMITS.classesPerDay) return fail(reply, 429, 'rate_limited', `每位老師一天最多連結 ${LIMITS.classesPerDay} 個新班級，請明天再試`);
            c = { id: `c_${newToken().slice(0, 20)}` };
            db.prepare('INSERT INTO classes (id, teacher_id, local_class_id, name, created_at) VALUES (?,?,?,?,?)').run(c.id, req.teacherId, localClassId, name, now());
            audit(req, 'teacher', req.teacherId, 'class.link', c.id);
        } else db.prepare('UPDATE classes SET name = ? WHERE id = ?').run(name, c.id);
        return json(reply, 200, { classKey: c.id });
    });

    // username 只在帳密是「本班發的」時才有（別班老師發的帳號名稱不給這一班的老師看）。
    // signedInBefore：這組帳密有人登入過 → 老師不能重設，只能送「重設申請」給管理員（D3）
    const accountView = (a) => ({ accountId: a.id, localStudentId: a.local_student_id, username: a.username ?? null, status: a.status, mustChangePassword: !!a.must_change, helper: !!a.is_helper,
        lastLoginAt: a.last_login_at, createdAt: a.created_at, joinedVia: a.joined_via, signedInBefore: a.username ? !!a.first_login_at : null });

    /** 班級成員＋（如果有）本班發的帳密。移除／退出的成員不列出 */
    const MEMBER_SELECT = `SELECT m.*, p.username, p.must_change, p.issued_by_class_id, p.first_login_at FROM student_accounts m LEFT JOIN password_credentials p ON p.user_id = m.user_id AND p.issued_by_class_id = m.class_id`;
    app.get('/api/teacher/classes/:classKey/accounts', { preHandler: requireTeacher, schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        const rows = db.prepare(`${MEMBER_SELECT} WHERE m.class_id = ? AND m.status IN ('active', 'disabled') ORDER BY m.created_at, p.username`).all(c.id);
        return json(reply, 200, { accounts: rows.map(accountView), publishedAt: c.published_at, version: c.projection_version });
    });

    app.post('/api/teacher/classes/:classKey/accounts', {
        preHandler: requireTeacher,
        schema: { body: { type: 'object', additionalProperties: false, required: ['students'], properties: { students: { type: 'array', maxItems: 80, items: { type: 'object', additionalProperties: false, required: ['localStudentId'], properties: { localStudentId: { type: 'string', minLength: 1, maxLength: 64 } } } } } } },
    }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        const created = []; const existing = [];
        const bound = (id) => db.prepare("SELECT 1 FROM student_accounts WHERE class_id = ? AND local_student_id = ? AND status IN ('active', 'disabled')").get(c.id, id);
        const have = db.prepare("SELECT COUNT(*) n FROM student_accounts WHERE class_id = ? AND status IN ('active', 'disabled')").get(c.id).n;
        const fresh = new Set(req.body.students.map(x => x.localStudentId).filter(id => !bound(id)));
        if (have + fresh.size > LIMITS.accountsPerClass) return fail(reply, 409, 'quota', `每個班級最多 ${LIMITS.accountsPerClass} 個學生帳號`);
        const issuedToday = () => db.prepare(`SELECT COUNT(*) n FROM password_credentials p JOIN classes c ON c.id = p.issued_by_class_id WHERE c.teacher_id = ? AND p.created_at > ?`).get(req.teacherId, now() - DAY).n;
        if (issuedToday() + fresh.size > LIMITS.accountsPerTeacherDay) return fail(reply, 429, 'rate_limited', `每位老師一天最多建立 ${LIMITS.accountsPerTeacherDay} 個學生帳號，請明天再試`);
        const QUOTA = new Error('quota'); let quotaHit = false;
        for (const { localStudentId } of req.body.students) {
            if (bound(localStudentId)) { existing.push(localStudentId); continue; }
            const initialPassword = generateInitialPassword();
            const hash = await hashPassword(initialPassword);
            let username;
            for (let i = 0; i < 20; i++) { const u = generateUsername(); if (!db.prepare('SELECT 1 FROM password_credentials WHERE username = ?').get(u)) { username = u; break; } }
            if (!username) return fail(reply, 503, 'busy', '無法產生帳號，請再試一次');
            const id = `s_${newToken().slice(0, 20)}`; const userId = `u_${newToken().slice(0, 20)}`; const t = now();
            // 老師發的帳號＝新的平台 user＋本班發的帳密＋本班成員資格（同一個交易）
            try {
                db.transaction(() => {
                    // 交易內再數一次：同時送出好幾批（每批之間在等 Argon2）也不會超過班級上限或每日上限（P5 審查 #2）
                    if (db.prepare("SELECT COUNT(*) n FROM student_accounts WHERE class_id = ? AND status IN ('active', 'disabled')").get(c.id).n >= LIMITS.accountsPerClass) throw QUOTA;
                    if (issuedToday() >= LIMITS.accountsPerTeacherDay) throw QUOTA;
                    db.prepare("INSERT INTO users (id, status, kind, created_at, updated_at) VALUES (?, 'active', 'student', ?, ?)").run(userId, t, t);
                    db.prepare('INSERT INTO password_credentials (user_id, username, password_hash, must_change, issued_by_class_id, created_at, updated_at) VALUES (?,?,?,1,?,?,?)').run(userId, username, hash, c.id, t, t);
                    db.prepare("INSERT INTO student_accounts (id, class_id, user_id, local_student_id, status, is_helper, joined_via, created_at, updated_at) VALUES (?,?,?,?,'active',0,'teacher',?,?)").run(id, c.id, userId, localStudentId, t, t);
                }).immediate();
            } catch (e) {
                if (e === QUOTA) { quotaHit = true; break; }                          // 上限到了：後面的都不建立
                existing.push(localStudentId); continue;                              // 同時建立：唯一鍵擋下第二筆
            }
            created.push({ accountId: id, localStudentId, username, initialPassword });
        }
        if (quotaHit && !created.length) return fail(reply, 409, 'quota', `已經達到上限（每班 ${LIMITS.accountsPerClass} 個、每位老師每天 ${LIMITS.accountsPerTeacherDay} 個學生帳號）`);
        audit(req, 'teacher', req.teacherId, 'account.create', c.id, { count: created.length });
        return json(reply, 200, { created, existing, ...(quotaHit ? { quota: true } : {}) });
    });

    const teacherAccount = (req, reply) => {
        const c = ownClass(req, reply); if (!c) return null;
        const a = db.prepare(`${MEMBER_SELECT} WHERE m.id = ? AND m.class_id = ? AND m.status IN ('active', 'disabled')`).get(req.params.accountId, c.id);
        if (!a) { fail(reply, 404, 'not_found', '找不到這個帳號'); return null; }
        return a;
    };
    /** 這個 user 是否也在「別位老師」的班上（有效或停用中）：是的話，本班老師不能重設他的密碼（D3，避免接管別班） */
    const inOtherTeachersClass = (userId, teacherId) => db.prepare(`SELECT COUNT(*) AS n FROM student_accounts m JOIN classes c ON c.id = m.class_id
        WHERE m.user_id = ? AND c.teacher_id <> ? AND m.status IN ('active', 'disabled')`).get(userId, teacherId).n > 0;
    /** 除了這一班，這個 user 還有沒有其他有效的成員資格 */
    const otherLiveMemberships = (userId, memberId) => db.prepare(`SELECT COUNT(*) AS n FROM student_accounts m JOIN classes c ON c.id = m.class_id
        WHERE m.user_id = ? AND m.id <> ? AND m.status = 'active' AND c.status = 'active'`).get(userId, memberId).n;
    // ------------------------------------------------------------ 隱私：真的刪除（不是標記）。兩個都要在交易內呼叫
    /** 刪掉一筆班級成員資格和只屬於它的資料（照顧紀錄、小老師登記、重設申請）；有效成員的每生資料也一起刪 */
    const purgeMember = (m) => {
        db.prepare('DELETE FROM group_care_events WHERE account_id = ?').run(m.id);
        db.prepare('DELETE FROM accessory_requests WHERE member_id = ?').run(m.id);
        db.prepare('DELETE FROM student_avatars WHERE member_id = ?').run(m.id);
        db.prepare('DELETE FROM hw_registrations WHERE helper_account_id = ?').run(m.id);
        db.prepare('DELETE FROM password_reset_requests WHERE member_id = ?').run(m.id);
        db.prepare('UPDATE join_requests SET member_id = NULL WHERE member_id = ?').run(m.id);
        if (m.status === 'active' || m.status === 'disabled') db.prepare('DELETE FROM student_projections WHERE class_id = ? AND local_student_id = ?').run(m.class_id, m.local_student_id);
        db.prepare('DELETE FROM student_accounts WHERE id = ?').run(m.id);
    };
    /** 完整刪除一位學生（所有班級的成員資格、帳密、Google 連結、加入申請、登入狀態、user 本身）。只能刪 kind＝student */
    const purgeStudentUser = (userId) => {
        const u = db.prepare('SELECT id, kind FROM users WHERE id = ?').get(userId);
        if (!u || u.kind !== 'student') return null;
        for (const m of db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').all(userId)) purgeMember(m);
        const cred = db.prepare('SELECT username FROM password_credentials WHERE user_id = ?').get(userId);
        db.prepare("DELETE FROM sessions WHERE kind = 'student' AND subject_id = ?").run(userId);
        db.prepare('DELETE FROM join_requests WHERE user_id = ?').run(userId);
        db.prepare('UPDATE claim_codes SET used_by_user_id = NULL WHERE used_by_user_id = ?').run(userId);
        db.prepare('DELETE FROM auth_identities WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM password_credentials WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM users WHERE id = ?').run(userId);
        if (cred) rlReset(`user:${cred.username}`);
        return { username: cred?.username ?? null };
    };
    const NO_BODY = { type: 'object', additionalProperties: false, properties: {} };
    app.post('/api/teacher/classes/:classKey/accounts/:accountId/reset', { preHandler: requireTeacher, schema: { body: NO_BODY } }, async (req, reply) => {
        const a = teacherAccount(req, reply); if (!a) return;
        // D3：老師只能「重發」本班發的、而且還沒有人用它登入過的帳密（例如帳號單弄丟了）。
        // 學生登入過之後，密碼只有學生自己能改；忘記密碼要由老師送出重設申請、管理員核准。
        // 也不能在別位老師的班上（否則等於可以登入看別班的資料）
        if (!a.username || a.issued_by_class_id !== a.class_id) return fail(reply, 403, 'not_issuer', '這個帳號不是本班發的，不能在這裡重設密碼');
        if (inOtherTeachersClass(a.user_id, req.teacherId)) return fail(reply, 403, 'other_teacher', '這位學生也在其他老師的班級，不能由老師重設密碼');
        if (a.first_login_at) return fail(reply, 403, 'already_used', '學生已經登入過，老師不能重設密碼；請改用「送出重設申請」，由管理員核准');
        const initialPassword = generateInitialPassword();
        // 條件式更新：檢查與寫入之間學生剛好第一次登入 → 不重設
        const r = db.prepare('UPDATE password_credentials SET password_hash = ?, must_change = 1, updated_at = ? WHERE user_id = ? AND first_login_at IS NULL').run(await hashPassword(initialPassword), now(), a.user_id);
        if (!r.changes) return fail(reply, 403, 'already_used', '學生已經登入過，老師不能重設密碼；請改用「送出重設申請」，由管理員核准');
        revokeAllOf('student', a.user_id); rlReset(`user:${a.username}`);
        audit(req, 'teacher', req.teacherId, 'account.reset', a.id);
        return json(reply, 200, { accountId: a.id, username: a.username, initialPassword });
    });
    // 忘記密碼（D3）：老師替本班學生向管理員送出申請；只記成員 id 和老師，不帶任何其他個資。同一位學生同時只有一筆待審
    app.post('/api/teacher/classes/:classKey/accounts/:accountId/reset-request', { preHandler: requireTeacher, schema: { body: NO_BODY } }, async (req, reply) => {
        const a = teacherAccount(req, reply); if (!a) return;
        if (!db.prepare('SELECT 1 FROM password_credentials WHERE user_id = ?').get(a.user_id)) return fail(reply, 400, 'no_password', '這位學生沒有帳號密碼，不需要重設');
        const prev = db.prepare("SELECT id FROM password_reset_requests WHERE member_id = ? AND status = 'pending'").get(a.id);
        if (prev) return json(reply, 200, { requestId: prev.id, status: 'pending', replay: true });
        const id = `rr_${newToken().slice(0, 20)}`;
        try { db.prepare("INSERT INTO password_reset_requests (id, member_id, requested_by, status, created_at) VALUES (?, ?, ?, 'pending', ?)").run(id, a.id, req.teacherId, now()); }
        catch { return json(reply, 200, { requestId: db.prepare("SELECT id FROM password_reset_requests WHERE member_id = ? AND status = 'pending'").get(a.id)?.id, status: 'pending', replay: true }); }
        audit(req, 'teacher', req.teacherId, 'reset.request', a.id);
        return json(reply, 200, { requestId: id, status: 'pending', replay: false });
    });
    // 移出本班：成員資格立即失效（下一個請求就 404），user、帳密和他在別班的資料都不受影響；之後可以重新邀請或綁定
    app.post('/api/teacher/classes/:classKey/accounts/:accountId/remove', { preHandler: requireTeacher, schema: { body: NO_BODY } }, async (req, reply) => {
        const a = teacherAccount(req, reply); if (!a) return;
        db.transaction(() => {
            db.prepare("UPDATE student_accounts SET status = 'removed', is_helper = 0, updated_at = ? WHERE id = ?").run(now(), a.id);
            db.prepare("UPDATE password_reset_requests SET status = 'expired', decided_at = ? WHERE member_id = ? AND status = 'pending'").run(now(), a.id);
            db.prepare("UPDATE accessory_requests SET status = 'cancelled', decided_at = ? WHERE member_id = ? AND status = 'pending'").run(now(), a.id);
        })();
        audit(req, 'teacher', req.teacherId, 'account.remove', a.id);
        return json(reply, 200, { accountId: a.id, status: 'removed' });
    });
    // 刪除班級（隱私）：這個班在學生系統的所有資料都真的刪掉；只因為這個班才存在的學生帳號（沒有別的班、沒有待審的加入申請）也一起刪。
    // 學生在別位老師班上的帳號與資料不受影響。教師端本機的班級資料不受影響（之後再發布會建立一個全新的空班級）。
    app.post('/api/teacher/classes/:classKey/delete', { preHandler: requireTeacher, schema: { body: NO_BODY } }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        const out = db.transaction(() => {
            const members = db.prepare('SELECT * FROM student_accounts WHERE class_id = ?').all(c.id);
            const userIds = [...new Set(members.map(m => m.user_id))];
            for (const m of members) purgeMember(m);
            db.prepare('DELETE FROM student_projections WHERE class_id = ?').run(c.id);
            db.prepare('DELETE FROM group_projections WHERE class_id = ?').run(c.id);
            db.prepare('DELETE FROM group_care_events WHERE class_id = ?').run(c.id);
            db.prepare('DELETE FROM hw_registrations WHERE class_id = ?').run(c.id);
            db.prepare('DELETE FROM accessory_requests WHERE class_id = ?').run(c.id);
            db.prepare('DELETE FROM student_avatars WHERE class_id = ?').run(c.id);
            db.prepare('DELETE FROM class_scene_settings WHERE class_id = ?').run(c.id);
            db.prepare('DELETE FROM join_requests WHERE class_id = ?').run(c.id);          // 先刪申請（參照邀請碼）再刪邀請碼
            db.prepare('DELETE FROM class_invitations WHERE class_id = ?').run(c.id);
            db.prepare('DELETE FROM claim_codes WHERE class_id = ?').run(c.id);
            db.prepare('UPDATE password_credentials SET issued_by_class_id = NULL WHERE issued_by_class_id = ?').run(c.id);
            db.prepare('DELETE FROM classes WHERE id = ?').run(c.id);
            let accountsDeleted = 0;
            for (const uid of userIds) {
                const busy = db.prepare("SELECT 1 FROM student_accounts WHERE user_id = ? UNION ALL SELECT 1 FROM join_requests WHERE user_id = ? AND status = 'pending'").get(uid, uid);
                if (!busy && purgeStudentUser(uid)) accountsDeleted++;
            }
            return { members: members.length, accountsDeleted };
        }).immediate();
        audit(req, 'teacher', req.teacherId, 'class.delete', c.id, out);
        return json(reply, 200, { deleted: true, ...out });
    });
    for (const [path, status] of [['disable', 'disabled'], ['enable', 'active']]) {
        app.post(`/api/teacher/classes/:classKey/accounts/:accountId/${path}`, { preHandler: requireTeacher, schema: { body: NO_BODY } }, async (req, reply) => {
            const a = teacherAccount(req, reply); if (!a) return;
            db.prepare('UPDATE student_accounts SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), a.id);
            // 停用只影響本班；如果這是他唯一有效的班級，已登入的裝置立刻登出（和 v6.2 相同）
            if (status === 'disabled' && !otherLiveMemberships(a.user_id, a.id)) revokeAllOf('student', a.user_id);
            audit(req, 'teacher', req.teacherId, `account.${path}`, a.id);
            return json(reply, 200, accountView({ ...a, status }));
        });
    }

    // 小老師：只有老師能指定；取消後學生的工作階段不用重登，下一次請求就沒有權限
    app.post('/api/teacher/classes/:classKey/accounts/:accountId/helper', {
        preHandler: requireTeacher,
        schema: { body: { type: 'object', additionalProperties: false, required: ['helper'], properties: { helper: { type: 'boolean' } } } },
    }, async (req, reply) => {
        const a = teacherAccount(req, reply); if (!a) return;
        const v = req.body.helper ? 1 : 0;
        db.prepare('UPDATE student_accounts SET is_helper = ?, updated_at = ? WHERE id = ?').run(v, now(), a.id);
        audit(req, 'teacher', req.teacherId, v ? 'account.helper.on' : 'account.helper.off', a.id);
        return json(reply, 200, accountView({ ...a, is_helper: v }));
    });

    // ------------------------------------------------------------ P2：邀請、加入申請、個別綁定碼（T25、T26、T31）
    const liveMember = (classId, userId) => db.prepare("SELECT * FROM student_accounts WHERE class_id = ? AND user_id = ? AND status IN ('active', 'disabled')").get(classId, userId);
    const localBound = (classId, localStudentId) => db.prepare("SELECT 1 FROM student_accounts WHERE class_id = ? AND local_student_id = ? AND status IN ('active', 'disabled')").get(classId, localStudentId);
    /**
     * 把 user 綁成某班某位本機學生（要在交易內呼叫）。本機學生只能由老師決定（核准時選，或老師印給該生的綁定碼）。
     * 以前退出或被移出這一班的人重新加入：沿用同一筆成員資料（UNIQUE(class_id, user_id)），重新選定本機學生、取消小老師。
     */
    const bindMember = (classId, userId, localStudentId, via) => {
        if (db.prepare('SELECT status FROM users WHERE id = ?').get(userId)?.status !== 'active') return { code: 409, error: 'user_inactive', message: '這個學生帳號已停用' };
        if (liveMember(classId, userId)) return { code: 409, error: 'already_member', message: '已經是這個班級的成員' };
        if (localBound(classId, localStudentId)) return { code: 409, error: 'already_bound', message: '這位學生已經綁定其他帳號；要換帳號請先把舊的移出本班' };
        if (db.prepare("SELECT COUNT(*) n FROM student_accounts WHERE class_id = ? AND status IN ('active', 'disabled')").get(classId).n >= LIMITS.accountsPerClass) return { code: 409, error: 'quota', message: `每個班級最多 ${LIMITS.accountsPerClass} 個學生帳號` };
        const t = now();
        const old = db.prepare('SELECT id FROM student_accounts WHERE class_id = ? AND user_id = ?').get(classId, userId);
        if (old) {
            db.prepare("UPDATE student_accounts SET status = 'active', local_student_id = ?, is_helper = 0, joined_via = ?, updated_at = ? WHERE id = ?").run(localStudentId, via, t, old.id);
            return { memberId: old.id };
        }
        const memberId = `s_${newToken().slice(0, 20)}`;
        db.prepare("INSERT INTO student_accounts (id, class_id, user_id, local_student_id, status, is_helper, joined_via, created_at, updated_at) VALUES (?,?,?,?,'active',0,?,?,?)").run(memberId, classId, userId, localStudentId, via, t, t);
        return { memberId };
    };
    const inviteLive = (i, t = now()) => !i.revoked_at && i.expires_at > t && i.used_count < i.max_uses;
    const inviteView = (i) => ({ id: i.id, createdAt: i.created_at, expiresAt: i.expires_at, maxUses: i.max_uses, usedCount: i.used_count, revoked: !!i.revoked_at, active: inviteLive(i) });
    /** 申請保留期限（T33）：待審超過 30 天自動過期；處理完超過 30 天的申請清掉學生填的名字 */
    const tidyJoinRequests = (classId) => {
        const cut = now() - LIMITS.joinKeepDays * DAY;
        db.prepare("UPDATE join_requests SET status = 'expired', decided_at = ?, display_name = '', seat_hint = NULL WHERE class_id = ? AND status = 'pending' AND created_at < ?").run(now(), classId, cut);
        db.prepare("UPDATE join_requests SET display_name = '', seat_hint = NULL WHERE class_id = ? AND status <> 'pending' AND decided_at < ? AND display_name <> ''").run(classId, cut);
    };

    app.post('/api/teacher/classes/:classKey/invitations', {
        preHandler: requireTeacher,
        schema: { body: { type: 'object', additionalProperties: false, properties: { expiresInDays: { type: 'integer', minimum: 1, maximum: LIMITS.inviteMaxDays }, maxUses: { type: 'integer', minimum: 1, maximum: 200 } } } },
    }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        const t = now();
        const live = db.prepare('SELECT * FROM class_invitations WHERE class_id = ?').all(c.id).filter(i => inviteLive(i, t)).length;
        if (live >= LIMITS.invitesPerClass) return fail(reply, 409, 'quota', `每個班級同時最多 ${LIMITS.invitesPerClass} 個有效的邀請碼，請先關閉舊的`);
        if (db.prepare('SELECT COUNT(*) n FROM class_invitations WHERE class_id = ? AND created_at > ?').get(c.id, t - DAY).n >= LIMITS.invitesPerClassDay) return fail(reply, 429, 'rate_limited', `每個班級一天最多產生 ${LIMITS.invitesPerClassDay} 個邀請碼，請明天再試`);
        const code = generateCode();
        const inv = { id: `iv_${newToken().slice(0, 20)}`, created_at: t, expires_at: t + (req.body?.expiresInDays ?? LIMITS.inviteDefaultDays) * DAY, max_uses: req.body?.maxUses ?? LIMITS.inviteDefaultUses, used_count: 0, revoked_at: null };
        db.prepare('INSERT INTO class_invitations (id, class_id, code_hash, created_at, expires_at, max_uses) VALUES (?,?,?,?,?,?)').run(inv.id, c.id, codeHash(normalizeCode(code)), inv.created_at, inv.expires_at, inv.max_uses);
        audit(req, 'teacher', req.teacherId, 'invite.create', c.id, { id: inv.id });
        return json(reply, 200, { ...inviteView(inv), code });                     // 代碼原文只在這裡出現一次
    });
    app.get('/api/teacher/classes/:classKey/invitations', { preHandler: requireTeacher, schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        const rows = db.prepare('SELECT * FROM class_invitations WHERE class_id = ? AND created_at > ? ORDER BY created_at DESC').all(c.id, now() - 60 * DAY);
        return json(reply, 200, { invitations: rows.map(inviteView) });
    });
    app.post('/api/teacher/classes/:classKey/invitations/:invitationId/revoke', { preHandler: requireTeacher, schema: { body: NO_BODY } }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        const r = db.prepare('UPDATE class_invitations SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND class_id = ?').run(now(), req.params.invitationId, c.id);
        if (!r.changes) return fail(reply, 404, 'not_found', '找不到這個邀請碼');
        audit(req, 'teacher', req.teacherId, 'invite.revoke', c.id, { id: req.params.invitationId });
        return json(reply, 200, inviteView(db.prepare('SELECT * FROM class_invitations WHERE id = ?').get(req.params.invitationId)));
    });

    // 加入申請：只有學生自己填的名字（不可信，只供參考）、座號提示與時間；沒有任何帳號或其他班級的資訊
    app.get('/api/teacher/classes/:classKey/join-requests', { preHandler: requireTeacher, schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        tidyJoinRequests(c.id);
        const rows = db.prepare("SELECT id, display_name, seat_hint, created_at FROM join_requests WHERE class_id = ? AND status = 'pending' ORDER BY created_at, id").all(c.id);
        return json(reply, 200, { requests: rows.map(r => ({ id: r.id, displayName: r.display_name, seatHint: r.seat_hint, createdAt: r.created_at })) });
    });
    app.post('/api/teacher/classes/:classKey/join-requests/:requestId/approve', {
        preHandler: requireTeacher,
        schema: { body: { type: 'object', additionalProperties: false, required: ['localStudentId'], properties: { localStudentId: { type: 'string', minLength: 1, maxLength: 64 } } } },
    }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        tidyJoinRequests(c.id);
        // 同一個交易裡重新讀申請、檢查、建立成員資格：同時按兩次核准，或兩筆申請搶同一位學生，只有一個會成功
        const out = db.transaction(() => {
            const r = db.prepare('SELECT * FROM join_requests WHERE id = ? AND class_id = ?').get(req.params.requestId, c.id);
            if (!r) return { code: 404, error: 'not_found', message: '找不到這筆申請' };
            if (r.status !== 'pending') return { code: 409, error: 'not_pending', message: '這筆申請已經處理過了' };
            const b = bindMember(c.id, r.user_id, req.body.localStudentId, 'invite');
            if (!b.memberId) return b;
            db.prepare("UPDATE join_requests SET status = 'approved', member_id = ?, decided_at = ? WHERE id = ?").run(b.memberId, now(), r.id);
            return { code: 200, memberId: b.memberId };
        }).immediate();
        if (out.code !== 200) return fail(reply, out.code, out.error, out.message);
        audit(req, 'teacher', req.teacherId, 'join.approve', out.memberId, { request: req.params.requestId });
        const m = db.prepare(`${MEMBER_SELECT} WHERE m.id = ?`).get(out.memberId);
        return json(reply, 200, accountView(m));
    });
    app.post('/api/teacher/classes/:classKey/join-requests/:requestId/reject', { preHandler: requireTeacher, schema: { body: NO_BODY } }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        const r = db.prepare("UPDATE join_requests SET status = 'rejected', decided_at = ? WHERE id = ? AND class_id = ? AND status = 'pending'").run(now(), req.params.requestId, c.id);
        if (!r.changes) return fail(reply, 404, 'not_found', '找不到這筆待審的申請');
        audit(req, 'teacher', req.teacherId, 'join.reject', c.id, { request: req.params.requestId });
        return json(reply, 200, { ok: true });
    });

    // 個別綁定碼：老師替特定學生產生、印給他；一次性、30 天到期。同一位學生重新產生時，舊的未使用代碼自動作廢
    app.post('/api/teacher/classes/:classKey/claim-codes', {
        preHandler: requireTeacher,
        schema: { body: { type: 'object', additionalProperties: false, required: ['students'], properties: { students: { type: 'array', minItems: 1, maxItems: 80, items: { type: 'object', additionalProperties: false, required: ['localStudentId'], properties: { localStudentId: { type: 'string', minLength: 1, maxLength: 64 } } } } } } },
    }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        const codes = []; const existing = []; const t = now();
        const madeToday = db.prepare('SELECT COUNT(*) n FROM claim_codes k JOIN classes c ON c.id = k.class_id WHERE c.teacher_id = ? AND k.created_at > ?').get(req.teacherId, t - DAY).n;
        if (madeToday + new Set(req.body.students.map(s => s.localStudentId)).size > LIMITS.claimCodesPerTeacherDay) return fail(reply, 429, 'rate_limited', `每位老師一天最多產生 ${LIMITS.claimCodesPerTeacherDay} 個綁定碼，請明天再試`);
        db.transaction(() => {
            for (const localStudentId of new Set(req.body.students.map(s => s.localStudentId))) {
                if (localBound(c.id, localStudentId)) { existing.push(localStudentId); continue; }
                db.prepare('UPDATE claim_codes SET revoked_at = ? WHERE class_id = ? AND local_student_id = ? AND used_at IS NULL AND revoked_at IS NULL').run(t, c.id, localStudentId);
                const code = generateCode(); const expiresAt = t + LIMITS.claimDays * DAY;
                db.prepare('INSERT INTO claim_codes (id, class_id, local_student_id, code_hash, created_at, expires_at) VALUES (?,?,?,?,?,?)').run(`cc_${newToken().slice(0, 20)}`, c.id, localStudentId, codeHash(normalizeCode(code)), t, expiresAt);
                codes.push({ localStudentId, code, expiresAt });
            }
        }).immediate();
        audit(req, 'teacher', req.teacherId, 'claim.create', c.id, { count: codes.length });
        return json(reply, 200, { codes, existing });
    });

    // 小老師登記收件匣：教師端依游標（seq）收取；回傳的學生 ID 都是教師端本機 ID
    app.get('/api/teacher/classes/:classKey/homework-registrations', {
        preHandler: requireTeacher,
        schema: { querystring: { type: 'object', additionalProperties: false, properties: { after: { type: 'string', pattern: '^[0-9]{1,15}$' } } } },
    }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        const after = Number(req.query.after || 0);
        db.prepare('DELETE FROM hw_registrations WHERE class_id = ? AND created_at < ?').run(c.id, now() - LIMITS.inboxKeepDays * 86400_000);
        const rows = db.prepare('SELECT * FROM hw_registrations WHERE class_id = ? AND seq > ? ORDER BY seq LIMIT ?').all(c.id, after, LIMITS.inboxPage);
        const seats = new Map(db.prepare('SELECT local_student_id, data FROM student_projections WHERE class_id = ?').all(c.id).map(r => [r.local_student_id, JSON.parse(r.data).seat]));
        const last = db.prepare('SELECT MAX(seq) AS m FROM hw_registrations WHERE class_id = ?').get(c.id).m || 0;
        return json(reply, 200, {
            registrations: rows.map(r => ({ seq: r.seq, id: r.id, assignmentId: r.assignment_id, studentId: r.local_student_id, state: r.state, createdAt: r.created_at, helperStudentId: r.helper_local_id, helperSeat: seats.get(r.helper_local_id) ?? null })),
            next: rows.length ? rows[rows.length - 1].seq : after,
            more: rows.length ? rows[rows.length - 1].seq < last : false,
        });
    });

    app.put('/api/teacher/classes/:classKey/projection', {
        preHandler: requireTeacher, bodyLimit: LIMITS.projectionBody,
        schema: { body: { type: 'object', additionalProperties: false, required: ['version', 'hash', 'projection'], properties: { version: { type: 'integer', minimum: 1 }, hash: { type: 'string', pattern: '^[0-9a-f]{64}$' }, projection: { type: 'object' }, inboxSeq: { type: 'integer', minimum: 0 } } } },
    }, async (req, reply) => {
        if (!ownClass(req, reply)) return;
        const { version, hash, projection } = req.body;
        const inboxSeq = req.body.inboxSeq ?? 0;
        const errors = validateProjection(projection);
        if (errors.length) return json(reply, 400, { error: 'invalid_projection', message: '發布的資料格式不正確', details: errors.slice(0, 20) });
        if (await projectionHash(projection) !== hash) return fail(reply, 400, 'hash_mismatch', '資料雜湊不符');
        const t = now();
        // BUG-020：版本檢查與寫入在同一個交易裡、用交易內重新讀到的班級資料（重疊的發布不能讓舊版本蓋掉新版本）
        const outcome = db.transaction(() => {
            const c = db.prepare('SELECT * FROM classes WHERE id = ? AND teacher_id = ?').get(req.params.classKey, req.teacherId);
            if (version < c.projection_version) return { code: 409, body: { error: 'stale', message: '已有較新的發布版本', currentVersion: c.projection_version } };
            if (version === c.projection_version) {
                if (hash === c.projection_hash) return { code: 200, body: { version, publishedAt: c.published_at, unchanged: true } };
                return { code: 409, body: { error: 'version_conflict', message: '同一版本的內容不同', currentVersion: c.projection_version } };
            }
            const keepS = projection.students.map(s => s.studentId); const keepG = projection.groups.map(g => g.groupId);
            db.prepare(`DELETE FROM student_projections WHERE class_id = ? AND local_student_id NOT IN (SELECT value FROM json_each(?))`).run(c.id, JSON.stringify(keepS));
            db.prepare(`DELETE FROM group_projections WHERE class_id = ? AND group_id NOT IN (SELECT value FROM json_each(?))`).run(c.id, JSON.stringify(keepG));
            const upS = db.prepare('INSERT OR REPLACE INTO student_projections (class_id, local_student_id, group_id, data, version) VALUES (?,?,?,?,?)');
            for (const s of projection.students) upS.run(c.id, s.studentId, s.groupId, JSON.stringify(s), version);
            const upG = db.prepare('INSERT OR REPLACE INTO group_projections (class_id, group_id, data, version) VALUES (?,?,?,?)');
            for (const g of projection.groups) upG.run(c.id, g.groupId, JSON.stringify(g), version);
            db.prepare('UPDATE classes SET projection_version = ?, projection_hash = ?, published_at = ?, name = ?, name_mode = ?, inbox_seq = MAX(inbox_seq, ?) WHERE id = ?')
                .run(version, hash, t, projection.className, projection.nameMode, inboxSeq, c.id);
            return { code: 200, body: { version, publishedAt: t, unchanged: false, students: projection.students.length, groups: projection.groups.length } };
        }).immediate();
        if (outcome.code === 200 && !outcome.body.unchanged) audit(req, 'teacher', req.teacherId, 'projection.publish', req.params.classKey, { version, students: projection.students.length });
        return json(reply, outcome.code, outcome.body);
    });

    /** 小組照顧彙總（後端計算）：members＝目前投影中屬於這組、且帳號啟用的學生數 */
    const groupCare = (classId, group) => {
        const events = db.prepare('SELECT item_id AS itemId, account_id AS accountId, local_date AS localDate FROM group_care_events WHERE class_id = ? AND group_id = ? AND slot IS NOT NULL').all(classId, group.groupId);
        const members = db.prepare(`SELECT COUNT(*) AS n FROM student_projections p JOIN student_accounts a ON a.class_id = p.class_id AND a.local_student_id = p.local_student_id
            WHERE p.class_id = ? AND p.group_id = ? AND a.status = 'active'`).get(classId, group.groupId).n;
        return summarizeCare({ events, animalIds: group.animals.map(x => x.itemId), members, today: localDate(now()) });
    };

    // ------------------------------------------------------------ 批次 E2：配件申請（ADR-035）
    // 後端只保存申請與老師的決定；分數由教師端的授予紀錄扣（教師端資料是正本）。學生永遠不能送 studentId、價格或狀態。
    const tidyAccessory = (classId) => db.prepare("UPDATE accessory_requests SET status = 'expired', decided_at = ? WHERE class_id = ? AND status = 'pending' AND created_at < ?")
        .run(now(), classId, now() - ACCESSORY_LIMITS.expireDays * DAY);
    const accessoryDto = (r) => ({ id: r.id, itemId: r.item_id, price: r.price, status: r.status, reason: r.reason ?? null, charged: r.charged ?? null, free: !!r.free, createdAt: r.created_at, decidedAt: r.decided_at ?? null });
    /** 一位學生的申請與可用點數（不在交易外呼叫也安全：只讀） */
    const accessoryState = (a) => {
        const p = myProjection(a); const c = classInfo(a);
        const me = p ? JSON.parse(p.data) : null;
        const owned = me?.accessories?.owned || [];
        const rows = db.prepare("SELECT * FROM accessory_requests WHERE member_id = ? AND (status = 'pending' OR created_at > ?) ORDER BY created_at DESC, id LIMIT 60")
            .all(a.id, now() - ACCESSORY_LIMITS.recentDays * DAY);
        // 老師已同意、但還沒發布到學生系統（投影還沒扣掉）→ 仍然占用點數
        const requests = rows.map(r => ({ ...accessoryDto(r), counted: r.status === 'approved' && r.decided_at >= (c.published_at || 0) && !owned.includes(r.item_id) }));
        const balance = Number.isInteger(me?.personalCollection?.balance) ? me.personalCollection.balance : null;
        const reserved = requests.filter(r => r.status === 'pending' || r.counted).reduce((n, r) => n + (r.counted ? (r.charged ?? r.price) : r.price), 0);
        return { me, c, owned, requests, balance, reserved, costs: me?.accessories?.costs ?? null };
    };
    const REQUEST_PARAMS = { type: 'object', additionalProperties: false, required: ['classKey', 'requestId'], properties: { classKey: { type: 'string', maxLength: 80 }, requestId: { type: 'string', pattern: '^ar_[A-Za-z0-9_-]{8,64}$' } } };

    // 批次 E6 後續：老師替全班學生平板固定全班場景的畫質，或關閉學生的全班場景（老師大螢幕不受影響）
    const STUDENT_SCENE_TIERS = ['auto', 'standard', 'smooth', 'lite', 'off'];
    const studentTierOf = (classId) => db.prepare('SELECT student_tier FROM class_scene_settings WHERE class_id = ?').get(classId)?.student_tier || 'auto';
    app.get('/api/teacher/classes/:classKey/scene-settings', { preHandler: requireTeacher, schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        return json(reply, 200, { studentTier: studentTierOf(c.id), choices: STUDENT_SCENE_TIERS });
    });
    app.put('/api/teacher/classes/:classKey/scene-settings', {
        preHandler: requireTeacher,
        schema: { body: { type: 'object', additionalProperties: false, required: ['studentTier'], properties: { studentTier: { type: 'string', enum: STUDENT_SCENE_TIERS } } } },
    }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        db.prepare('INSERT INTO class_scene_settings (class_id, student_tier, updated_at) VALUES (?, ?, ?) ON CONFLICT(class_id) DO UPDATE SET student_tier = excluded.student_tier, updated_at = excluded.updated_at')
            .run(c.id, req.body.studentTier, now());
        audit(req, 'teacher', req.teacherId, 'scene.settings', c.id, { studentTier: req.body.studentTier });
        return json(reply, 200, { studentTier: req.body.studentTier });
    });

    // 批次 E6：全班場景（老師大螢幕）。只讀；外觀是學生自己設定的，老師端不能改，也不寫回教師資料庫。
    app.get('/api/teacher/classes/:classKey/avatars', { preHandler: requireTeacher, schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        return json(reply, 200, { members: sceneMembers(c.id, { max: CLASS_SCENE_MAX }).map(({ me, ...m }) => m) });
    });

    app.get('/api/teacher/classes/:classKey/accessory-requests', { preHandler: requireTeacher, schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        tidyAccessory(c.id);
        // 待確認的，加上最近 30 天老師同意過的（教師端對帳用：後端已同意、這台還沒寫授予 → 補寫）
        const rows = db.prepare(`SELECT * FROM accessory_requests WHERE class_id = ? AND (status = 'pending' OR (status = 'approved' AND decided_at > ?)) ORDER BY created_at, id LIMIT ?`)
            .all(c.id, now() - ACCESSORY_LIMITS.recentDays * DAY, LIMITS.inboxPage);
        const seats = new Map(db.prepare('SELECT local_student_id, data FROM student_projections WHERE class_id = ?').all(c.id).map(r => [r.local_student_id, JSON.parse(r.data).seat]));
        return json(reply, 200, { requests: rows.map(r => ({ ...accessoryDto(r), studentId: r.local_student_id, seat: seats.get(r.local_student_id) ?? null })), limits: { expireDays: ACCESSORY_LIMITS.expireDays } });
    });
    /** 老師的決定：只在「還是待確認」時才改（條件式更新）；已經是同樣的結果 → 200 replay（重送安全）；其他 → 409 */
    const decideAccessory = (req, reply, c, to, fields) => {
        const out = db.transaction(() => {
            tidyAccessory(c.id);
            const r = db.prepare('SELECT * FROM accessory_requests WHERE id = ? AND class_id = ?').get(req.params.requestId, c.id);
            if (!r) return { code: 404, error: 'not_found', message: '找不到這筆申請' };
            if (r.status === to) return { code: 200, row: r, replay: true };
            if (r.status !== 'pending') return { code: 409, error: 'not_pending', message: '這筆申請已經處理過了（學生取消、過期或已經有結果）', status: r.status };
            if (to === 'approved' && fields.charged > r.price) return { code: 400, error: 'bad_request', message: '扣的分數不能比申請時的價格高' };
            db.prepare(`UPDATE accessory_requests SET status = ?, reason = ?, charged = ?, free = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'pending'`)
                .run(to, fields.reason ?? null, fields.charged ?? null, fields.free ? 1 : 0, now(), req.teacherId, r.id);
            return { code: 200, row: db.prepare('SELECT * FROM accessory_requests WHERE id = ?').get(r.id), replay: false };
        }).immediate();
        if (out.code !== 200) return json(reply, out.code, { error: out.error, message: out.message, ...(out.status ? { status: out.status } : {}) });
        if (!out.replay) audit(req, 'teacher', req.teacherId, `accessory.${to === 'approved' ? 'approve' : 'reject'}`, c.id, { request: out.row.id, item: out.row.item_id, charged: out.row.charged, reason: out.row.reason });
        return json(reply, 200, { ...accessoryDto(out.row), studentId: out.row.local_student_id, replay: out.replay });
    };
    app.post('/api/teacher/classes/:classKey/accessory-requests/:requestId/approve', {
        preHandler: requireTeacher,
        schema: { params: REQUEST_PARAMS, body: { type: 'object', additionalProperties: false, required: ['charged', 'free'], properties: { charged: { type: 'integer', minimum: 0, maximum: ACCESSORY_LIMITS.maxPrice }, free: { type: 'boolean' } } } },
    }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        return decideAccessory(req, reply, c, 'approved', { charged: req.body.free ? 0 : req.body.charged, free: req.body.free });
    });
    app.post('/api/teacher/classes/:classKey/accessory-requests/:requestId/reject', {
        preHandler: requireTeacher,
        schema: { params: REQUEST_PARAMS, body: { type: 'object', additionalProperties: false, required: ['reason'], properties: { reason: { type: 'string', enum: REJECT_REASONS.map(r => r.id) } } } },
    }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        return decideAccessory(req, reply, c, 'rejected', { reason: req.body.reason });
    });

    app.get('/api/teacher/classes/:classKey/care-summary', { preHandler: requireTeacher, schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const c = ownClass(req, reply); if (!c) return;
        const groups = db.prepare('SELECT data FROM group_projections WHERE class_id = ? ORDER BY group_id').all(c.id).map(r => JSON.parse(r.data));
        return json(reply, 200, { groups: groups.map(g => ({ groupId: g.groupId, name: g.name, care: groupCare(c.id, g) })) });
    });

    // ============================================================ 學生 API
    app.post('/api/student/login', {
        schema: { body: { type: 'object', additionalProperties: false, required: ['username', 'password'], properties: { username: { type: 'string', maxLength: 32 }, password: { type: 'string', maxLength: 128 } } } },
    }, async (req, reply) => {
        if (!studentOriginOk(req.headers.origin)) return fail(reply, 403, 'origin', '不允許的來源');
        const ipKey = `ip:${ipHash(req)}`;
        if (ipFailures(ipKey) >= LIMITS.ipFailLimit) { reply.header('Retry-After', String(LIMITS.ipWindowMs / 1000)); return fail(reply, 429, 'rate_limited', '嘗試太多次，請過幾分鐘再試'); }
        const username = String(req.body.username).trim().toLowerCase();
        const userKey = `user:${username}`;
        const locked = userLockedFor(userKey);
        if (locked > 0) { reply.header('Retry-After', String(Math.ceil(locked / 1000))); return fail(reply, 429, 'rate_limited', '嘗試太多次，請過幾分鐘再試'); }
        const cred = db.prepare('SELECT * FROM password_credentials WHERE username = ?').get(username);
        // BUG-021：先記一次「嘗試」再做非同步的 Argon2 驗證；否則同時送出的大量請求都會在計數增加前通過檢查
        ipFail(ipKey); userFail(userKey);
        const ok = cred ? await verifyPassword(cred.password_hash, req.body.password) : await dummyVerify(req.body.password);
        const u = cred ? db.prepare('SELECT * FROM users WHERE id = ?').get(cred.user_id) : null;
        if (!ok || !canUse(u)) {
            audit(req, 'anonymous', null, 'student.login.fail');
            return fail(reply, 401, 'invalid_credentials', '帳號或密碼錯誤');
        }
        rlReset(userKey); ipUndo(ipKey);
        revokeSession(req.cookies?.[COOKIE]);                                    // 防 session 固定：登入一定換新的
        const s = createSession('student', u.id, cred.must_change ? 'pwchange' : 'full');
        db.prepare("UPDATE student_accounts SET last_login_at = ? WHERE user_id = ? AND status = 'active'").run(now(), u.id);
        db.prepare('UPDATE password_credentials SET first_login_at = ? WHERE user_id = ? AND first_login_at IS NULL').run(now(), u.id);   // D3：從此老師不能重設
        db.prepare('DELETE FROM sessions WHERE expires_at < ? OR revoked_at < ?').run(now(), now() - 86400_000);
        audit(req, 'student', u.id, 'student.login');
        setStudentCookie(reply, s.token);
        return json(reply, 200, { mustChangePassword: !!cred.must_change, csrf: s.csrf });
    });

    app.post('/api/student/logout', { preHandler: studentGuard({ write: true, allowPwChange: true }), schema: { body: NO_BODY } }, async (req, reply) => {
        revokeSession(req.cookies[COOKIE]); clearStudentCookie(reply);
        return json(reply, 200, { ok: true });
    });

    app.post('/api/student/password', {
        preHandler: studentGuard({ write: true, allowPwChange: true }),
        schema: { body: { type: 'object', additionalProperties: false, required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string', maxLength: 128 }, newPassword: { type: 'string', maxLength: 128 } } } },
    }, async (req, reply) => {
        const { cred, user: u } = req.student;
        if (!cred) return fail(reply, 400, 'no_password', '這個帳號沒有設定密碼');
        const userKey = `user:${cred.username}`;
        if (userLockedFor(userKey) > 0) return fail(reply, 429, 'rate_limited', '嘗試太多次，請過幾分鐘再試');
        userFail(userKey);                                                       // 同上：先記再驗證
        if (!await verifyPassword(cred.password_hash, req.body.currentPassword)) return fail(reply, 400, 'wrong_password', '目前的密碼不正確');
        rlReset(userKey);
        const problem = passwordProblem(req.body.newPassword, { username: cred.username });
        if (problem) return fail(reply, 400, 'weak_password', problem);
        if (await verifyPassword(cred.password_hash, req.body.newPassword)) return fail(reply, 400, 'weak_password', '新密碼不能和目前的一樣');
        db.prepare('UPDATE password_credentials SET password_hash = ?, must_change = 0, updated_at = ? WHERE user_id = ?').run(await hashPassword(req.body.newPassword), now(), u.id);
        revokeAllOf('student', u.id);                                           // 其他裝置上的舊 Session 全部失效
        const s = createSession('student', u.id, 'full');
        audit(req, 'student', u.id, 'student.password');
        setStudentCookie(reply, s.token);
        return json(reply, 200, { ok: true, csrf: s.csrf });
    });

    app.get('/api/student/me', { preHandler: studentGuard({ allowPwChange: true }), schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const { user: u, cred, session: s } = req.student;
        const full = s.scope === 'full';
        const ms = full ? activeMembers(u.id) : [];
        // P3：等老師確認中的申請（只有班級名稱和時間）
        const pending = full ? db.prepare(`SELECT c.name AS class_name, j.created_at FROM join_requests j JOIN classes c ON c.id = j.class_id
            WHERE j.user_id = ? AND j.status = 'pending' AND c.status = 'active' AND j.created_at > ? ORDER BY j.created_at, j.id`).all(u.id, now() - LIMITS.joinKeepDays * DAY) : [];
        const google = !!db.prepare("SELECT 1 FROM auth_identities WHERE provider = 'google' AND user_id = ?").get(u.id);
        // classes：只有自己有效的班級（自己在該班的代號、班級名稱、是不是小老師）；沒有 classKey、名冊或其他成員的資料
        // helper：舊版學生頁用（只有一個班級時才有意義）
        return json(reply, 200, { username: cred?.username ?? null, mustChangePassword: !full, csrf: s.csrf,
            hasPassword: !!cred, google,
            helper: ms.length === 1 && !!ms[0].is_helper, classes: ms.map(m => ({ id: m.id, className: m.class_name, helper: !!m.is_helper })),
            pending: pending.map(r => ({ className: r.class_name, since: r.created_at })) });
    });

    // ------------------------------------------------------------ P3：學生 Google 登入（D6；FHES_STUDENT_GOOGLE，預設關閉）
    // 只存身分雜湊 SHA256(iss|sub)，不存 Email 或姓名。不用 Email 合併帳號。帳密登入永遠可用（學校可能不讓學生用 Google）。
    const STAFF_MSG = '這是老師或管理員的 Google 帳號，學生頁不能使用。請用學生自己的帳號。';
    const GOOGLE_BODY = { credential: { type: 'string', maxLength: 4096 }, nonce: { type: 'string', minLength: 8, maxLength: 128 } };
    const googleOff = (reply) => fail(reply, 404, 'not_found', '找不到');
    /** 驗證並用掉一張學生端的 Google ID token；成功回身分雜湊，失敗回 null（已經回覆錯誤） */
    const studentIdToken = async (req, reply) => {
        const ipKey = `sg-ip:${ipHash(req)}`;
        if (ipFailures(ipKey) >= LIMITS.teacherIpFailLimit) { fail(reply, 429, 'rate_limited', '嘗試太多次，請稍後再試'); return null; }
        let id;
        try { id = await verifyIdToken(req.body.credential, req.body.nonce); }
        catch (e) {
            ipFail(ipKey);
            audit(req, 'anonymous', null, 'student.google.fail', null, { code: e instanceof IdTokenError ? e.code : 'error' });
            fail(reply, 401, 'invalid_token', '無法驗證 Google 登入，請再試一次'); return null;
        }
        if (!consumeIdToken(req.body.credential, id)) { ipFail(ipKey); fail(reply, 401, 'replayed', '這個登入憑證已經用過，請再按一次 Google 登入'); return null; }
        return sha256(`https://accounts.google.com|${id.sub}`);
    };
    /** 敏感動作前重新輸入密碼（連結、解除 Google）。錯誤次數和登入共用鎖定 */
    const recheckPassword = async (reply, cred, password) => {
        const userKey = `user:${cred.username}`;
        if (userLockedFor(userKey) > 0) { fail(reply, 429, 'rate_limited', '嘗試太多次，請過幾分鐘再試'); return false; }
        userFail(userKey);
        if (!await verifyPassword(cred.password_hash, password)) { fail(reply, 400, 'wrong_password', '目前的密碼不正確'); return false; }
        rlReset(userKey); return true;
    };

    /** 學生頁要不要顯示 Google 按鈕（Client ID 本來就是公開的） */
    app.get('/api/student/config', { schema: { querystring: NO_QUERY } }, async (req, reply) =>
        json(reply, 200, { google: studentGoogle ? { clientId: config.clientId } : null }));

    /** Google 登入。沒連結過的 Google 帳號：預設回 not_linked；學生明確選「建立新帳號」（create:true）才建立沒有任何班級的新帳號 */
    app.post('/api/student/google', {
        schema: { body: { type: 'object', additionalProperties: false, required: ['credential', 'nonce'], properties: { ...GOOGLE_BODY, create: { type: 'boolean' } } } },
    }, async (req, reply) => {
        if (!studentGoogle) return googleOff(reply);
        if (!studentOriginOk(req.headers.origin)) return fail(reply, 403, 'origin', '不允許的來源');
        const subjectHash = await studentIdToken(req, reply); if (!subjectHash) return;
        const t = now();
        let found = identityUser(subjectHash); let created = false;
        if (!found) {
            if (req.body.create !== true) return fail(reply, 404, 'not_linked', '這個 Google 帳號還沒有連結學生帳號');
            const newKey = `sg-new:${ipHash(req)}`;
            if (ipFailures(newKey) >= LIMITS.googleNewPerIp) { reply.header('Retry-After', String(LIMITS.ipWindowMs / 1000)); return fail(reply, 429, 'rate_limited', '這個網路建立太多新帳號了，請過 15 分鐘再試'); }
            found = db.transaction(() => {
                const again = identityUser(subjectHash);
                if (again) return again;
                created = true; userForIdentity(subjectHash, t, 'student');
                return identityUser(subjectHash);
            }).immediate();
            if (created) ipFail(newKey);
        }
        if (found.kind !== 'student') { audit(req, 'anonymous', null, 'student.google.staff'); return fail(reply, 403, 'staff_account', STAFF_MSG); }
        const u = db.prepare('SELECT * FROM users WHERE id = ?').get(found.id);
        if (!canUse(u)) { audit(req, 'student', found.id, 'student.login.fail'); return fail(reply, 403, 'disabled', '這個帳號目前不能使用，請找老師'); }
        revokeSession(req.cookies?.[COOKIE]);                                    // 防 session 固定
        // 帳密是管理員剛重設的（must_change）→ 和帳密登入一樣只能先改密碼（P5 審查 #1：初始密碼不會一直有效）
        const mustChange = !!db.prepare('SELECT must_change FROM password_credentials WHERE user_id = ?').get(u.id)?.must_change;
        const s = createSession('student', u.id, mustChange ? 'pwchange' : 'full');
        db.prepare("UPDATE student_accounts SET last_login_at = ? WHERE user_id = ? AND status = 'active'").run(t, u.id);
        db.prepare("UPDATE auth_identities SET last_used_at = ? WHERE provider = 'google' AND subject_hash = ?").run(t, subjectHash);
        audit(req, 'student', u.id, created ? 'student.signup.google' : 'student.login.google');
        setStudentCookie(reply, s.token);
        return json(reply, 200, { created, csrf: s.csrf });
    });

    /** 連結 Google：要重新輸入密碼＋一張剛拿到的 Google 憑證。已經屬於別人的 Google 身分 → 409，不合併 */
    app.post('/api/student/identities/google', {
        preHandler: studentGuard({ write: true }),
        schema: { body: { type: 'object', additionalProperties: false, required: ['credential', 'nonce', 'currentPassword'], properties: { ...GOOGLE_BODY, currentPassword: { type: 'string', maxLength: 128 } } } },
    }, async (req, reply) => {
        if (!studentGoogle) return googleOff(reply);
        const { user: u, cred } = req.student;
        if (!cred) return fail(reply, 400, 'no_password', '這個帳號沒有設定密碼');
        if (!await recheckPassword(reply, cred, req.body.currentPassword)) return;
        const subjectHash = await studentIdToken(req, reply); if (!subjectHash) return;
        const out = db.transaction(() => {
            const owner = identityUser(subjectHash);
            if (owner) {
                if (owner.id === u.id) return { code: 200, linked: false };
                return owner.kind === 'student' ? { code: 409, error: 'identity_taken', message: '這個 Google 帳號已經連結到另一個學生帳號' } : { code: 403, error: 'staff_account', message: STAFF_MSG };
            }
            if (db.prepare("SELECT 1 FROM auth_identities WHERE provider = 'google' AND user_id = ?").get(u.id)) return { code: 409, error: 'already_linked', message: '你已經連結了另一個 Google 帳號，要換請先解除' };
            db.prepare("INSERT INTO auth_identities (id, user_id, provider, subject_hash, created_at) VALUES (?, ?, 'google', ?, ?)").run(`ai_${newToken().slice(0, 20)}`, u.id, subjectHash, now());
            return { code: 200, linked: true };
        }).immediate();
        if (out.code !== 200) { audit(req, 'student', u.id, 'student.google.link.denied', null, { error: out.error }); return fail(reply, out.code, out.error, out.message); }
        if (out.linked) audit(req, 'student', u.id, 'student.google.link');
        return json(reply, 200, { ok: true });
    });

    /** 解除 Google：要重新輸入密碼；沒有密碼的帳號（只用 Google 建立的）不能解除，否則就沒有任何登入方式 */
    app.post('/api/student/identities/google/unlink', {
        preHandler: studentGuard({ write: true }),
        schema: { body: { type: 'object', additionalProperties: false, required: ['currentPassword'], properties: { currentPassword: { type: 'string', maxLength: 128 } } } },
    }, async (req, reply) => {
        if (!studentGoogle) return googleOff(reply);
        const { user: u, cred } = req.student;
        if (!cred) return fail(reply, 409, 'last_method', 'Google 是你唯一的登入方式，不能解除');
        if (!await recheckPassword(reply, cred, req.body.currentPassword)) return;
        const r = db.prepare("DELETE FROM auth_identities WHERE provider = 'google' AND user_id = ?").run(u.id);
        if (r.changes) audit(req, 'student', u.id, 'student.google.unlink');
        return json(reply, 200, { ok: true });
    });

    /** 忘記密碼（D3）：連結過 Google 的學生，用 Google 再驗證一次就能自己設新密碼；其他裝置全部登出 */
    app.post('/api/student/password/google-reset', {
        preHandler: studentGuard({ write: true }),
        schema: { body: { type: 'object', additionalProperties: false, required: ['credential', 'nonce', 'newPassword'], properties: { ...GOOGLE_BODY, newPassword: { type: 'string', maxLength: 128 } } } },
    }, async (req, reply) => {
        if (!studentGoogle) return googleOff(reply);
        const { user: u, cred } = req.student;
        if (!cred) return fail(reply, 400, 'no_password', '這個帳號沒有設定密碼');
        const problem = passwordProblem(req.body.newPassword, { username: cred.username });
        if (problem) return fail(reply, 400, 'weak_password', problem);
        const subjectHash = await studentIdToken(req, reply); if (!subjectHash) return;
        if (identityUser(subjectHash)?.id !== u.id) { audit(req, 'student', u.id, 'student.password.google.denied'); return fail(reply, 403, 'not_linked', '要用你自己連結過的 Google 帳號'); }
        const t = now();
        db.prepare('UPDATE password_credentials SET password_hash = ?, must_change = 0, first_login_at = COALESCE(first_login_at, ?), updated_at = ? WHERE user_id = ?').run(await hashPassword(req.body.newPassword), t, t, u.id);
        rlReset(`user:${cred.username}`);
        revokeAllOf('student', u.id);
        const s = createSession('student', u.id, 'full');
        audit(req, 'student', u.id, 'student.password.google');
        setStudentCookie(reply, s.token);
        return json(reply, 200, { ok: true, csrf: s.csrf });
    });

    // ------------------------------------------------------------ P2：學生用邀請碼申請加入、用綁定碼直接綁定、自己退出
    const CODE_BODY = { code: { type: 'string', minLength: 1, maxLength: 32 } };
    const badCode = (req, reply, userId, what) => {
        codeFail(req, userId);
        audit(req, 'student', userId, `${what}.fail`);
        return fail(reply, 404, 'invalid_code', '這個代碼不能用：可能打錯、過期，或已經被老師關閉');
    };
    const rateLimitedCode = (reply) => { reply.header('Retry-After', String(LIMITS.ipWindowMs / 1000)); return fail(reply, 429, 'rate_limited', '輸入錯誤太多次，請過 15 分鐘再試'); };
    const BAD_CODE_MSG = '這個代碼不能用：可能打錯、過期，或已經被老師關閉';
    const findInvite = (code) => code ? db.prepare(`SELECT i.*, c.name AS class_name FROM class_invitations i JOIN classes c ON c.id = i.class_id JOIN teachers t ON t.id = c.teacher_id
        WHERE i.code_hash = ? AND c.status = 'active' AND t.status = 'active'`).get(codeHash(code)) : null;
    const findClaim = (code) => code ? db.prepare(`SELECT k.*, c.name AS class_name FROM claim_codes k JOIN classes c ON c.id = k.class_id JOIN teachers t ON t.id = c.teacher_id
        WHERE k.code_hash = ? AND c.status = 'active' AND t.status = 'active'`).get(codeHash(code)) : null;
    const claimUsable = (cc) => !!cc && !cc.used_at && !cc.revoked_at && cc.expires_at > now();
    /** 邀請碼只會產生「申請」：不給任何班級資料、名冊或成員資格；要等老師選定是哪一位學生才算加入（T25） */
    const joinWith = (req, reply, u, inv, displayName, seatHint) => {
        const out = db.transaction(() => {
            if (liveMember(inv.class_id, u.id)) return { code: 409, error: 'already_member', message: '你已經在這個班級了' };
            if (db.prepare("SELECT 1 FROM join_requests WHERE class_id = ? AND user_id = ? AND status = 'pending'").get(inv.class_id, u.id)) return { code: 200, replay: true };
            // 老師拒絕過的人，30 天內不能用同一班的邀請碼再申請（不會一直佔用邀請碼的次數和待審名單；P5 審查 #4）
            if (db.prepare("SELECT 1 FROM join_requests WHERE class_id = ? AND user_id = ? AND status = 'rejected' AND decided_at > ?").get(inv.class_id, u.id, now() - LIMITS.joinKeepDays * DAY)) return { code: 409, error: 'rejected', message: '老師已經拒絕過你加入這個班級的申請；如果弄錯了，請直接找老師' };
            const fresh = db.prepare('SELECT * FROM class_invitations WHERE id = ?').get(inv.id);
            if (!inviteLive(fresh)) return { code: 404, error: 'invalid_code', message: BAD_CODE_MSG };
            if (db.prepare("SELECT COUNT(*) n FROM join_requests WHERE class_id = ? AND status = 'pending'").get(inv.class_id).n >= LIMITS.pendingPerClass) return { code: 409, error: 'too_many_requests', message: '這個班級待確認的申請太多了，請找老師' };
            db.prepare("INSERT INTO join_requests (id, class_id, user_id, invitation_id, display_name, seat_hint, status, created_at) VALUES (?,?,?,?,?,?,'pending',?)")
                .run(`jr_${newToken().slice(0, 20)}`, inv.class_id, u.id, inv.id, displayName, seatHint ?? null, now());
            db.prepare('UPDATE class_invitations SET used_count = used_count + 1 WHERE id = ?').run(inv.id);
            return { code: 200, replay: false };
        }).immediate();
        if (out.code !== 200) return fail(reply, out.code, out.error, out.message);
        if (!out.replay) audit(req, 'student', u.id, 'join.request', inv.class_id);
        return json(reply, 200, { kind: 'invite', status: 'pending', className: inv.class_name, message: '已送出，等老師確認' });
    };
    /** 個別綁定碼：老師印給某位學生的一次性代碼 → 直接成為那一班的那一位學生 */
    const claimWith = (req, reply, u, cc) => {
        const out = db.transaction(() => {
            const fresh = db.prepare('SELECT used_at, revoked_at FROM claim_codes WHERE id = ?').get(cc.id);
            if (fresh.used_at || fresh.revoked_at) return { code: 404, error: 'invalid_code', message: BAD_CODE_MSG };
            const b = bindMember(cc.class_id, u.id, cc.local_student_id, 'claim');
            if (!b.memberId) return b;
            db.prepare('UPDATE claim_codes SET used_at = ?, used_by_user_id = ? WHERE id = ?').run(now(), u.id, cc.id);
            db.prepare("UPDATE join_requests SET status = 'cancelled', decided_at = ? WHERE class_id = ? AND user_id = ? AND status = 'pending'").run(now(), cc.class_id, u.id);
            return { code: 200, memberId: b.memberId };
        }).immediate();
        if (out.code !== 200) return fail(reply, out.code, out.error, out.message);
        audit(req, 'student', u.id, 'claim.use', out.memberId);
        return json(reply, 200, { kind: 'claim', id: out.memberId, className: cc.class_name });
    };
    app.post('/api/student/join', {
        preHandler: studentGuard({ write: true }),
        schema: { body: { type: 'object', additionalProperties: false, required: ['code', 'displayName'], properties: { ...CODE_BODY, displayName: { type: 'string', maxLength: 60 }, seatHint: { type: 'integer', minimum: 1, maximum: 99 } } } },
    }, async (req, reply) => {
        const u = req.student.user;
        if (codeLimited(req, u.id)) return rateLimitedCode(reply);
        const displayName = cleanName(req.body.displayName);
        if (!displayName) return fail(reply, 400, 'bad_name', '請輸入你的名字（1～20 個字）');
        const inv = findInvite(normalizeCode(req.body.code));
        if (!inv || !inviteLive(inv)) return badCode(req, reply, u.id, 'join');
        return joinWith(req, reply, u, inv, displayName, req.body.seatHint);
    });
    app.post('/api/student/claim', {
        preHandler: studentGuard({ write: true }),
        schema: { body: { type: 'object', additionalProperties: false, required: ['code'], properties: CODE_BODY } },
    }, async (req, reply) => {
        const u = req.student.user;
        if (codeLimited(req, u.id)) return rateLimitedCode(reply);
        const cc = findClaim(normalizeCode(req.body.code));
        if (!claimUsable(cc)) return badCode(req, reply, u.id, 'claim');
        return claimWith(req, reply, u, cc);
    });
    /**
     * P3：學生頁只有一個「輸入代碼」欄位。先找個別綁定碼，再找班級邀請碼。
     * 邀請碼沒有附名字 → 400 need_name（代碼是對的，不算輸入錯誤）；兩種都不是 → 和其他代碼錯誤一樣計數、限流。
     */
    app.post('/api/student/redeem', {
        preHandler: studentGuard({ write: true }),
        schema: { body: { type: 'object', additionalProperties: false, required: ['code'], properties: { ...CODE_BODY, displayName: { type: 'string', maxLength: 60 }, seatHint: { type: 'integer', minimum: 1, maximum: 99 } } } },
    }, async (req, reply) => {
        const u = req.student.user;
        if (codeLimited(req, u.id)) return rateLimitedCode(reply);
        const code = normalizeCode(req.body.code);
        const cc = findClaim(code);
        if (claimUsable(cc)) return claimWith(req, reply, u, cc);
        const inv = findInvite(code);
        if (inv && inviteLive(inv)) {
            const displayName = cleanName(req.body.displayName);
            if (!displayName) return fail(reply, 400, 'need_name', '這是班級邀請碼：請輸入你的名字（1～20 個字），讓老師認得你');
            return joinWith(req, reply, u, inv, displayName, req.body.seatHint);
        }
        return badCode(req, reply, u.id, 'redeem');
    });
    /** 自己退出某一班：立即失效；照顧紀錄留在那一班（老師端的統計不變） */
    app.route({ method: 'POST', url: '/api/student/classes/:memberId/leave', preHandler: [studentGuard({ write: true }), withMember], schema: { params: MEMBER_PARAMS, body: NO_BODY },
        handler: async (req, reply) => {
            const a = req.student.account;
            db.prepare("UPDATE student_accounts SET status = 'left', is_helper = 0, updated_at = ? WHERE id = ?").run(now(), a.id);
            audit(req, 'student', req.student.user.id, 'member.leave', a.id);
            return json(reply, 200, { ok: true });
        } });

    const classInfo = (a) => db.prepare('SELECT name, published_at, projection_version FROM classes WHERE id = ?').get(a.class_id);

    studentRoute('GET', 'dashboard', { schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const { account: a } = req.student;
        const p = myProjection(a); const c = classInfo(a);
        if (!p) return json(reply, 200, { published: false, className: c.name });
        const me = JSON.parse(p.data);
        const g = me.groupId != null ? db.prepare('SELECT data FROM group_projections WHERE class_id = ? AND group_id = ?').get(a.class_id, me.groupId) : null;
        const group = g ? JSON.parse(g.data) : null;
        return json(reply, 200, {
            published: true, className: c.name, publishedAt: c.published_at,
            // 個人收藏只給本人；舊投影沒有這個欄位 → null
            me: { name: me.name, seat: me.seat, score: me.score, personalCollection: me.personalCollection ?? null },
            group: group ? { groupId: group.groupId, name: group.name, xp: group.xp, animals: group.animals.length } : null,
            homeworkSummary: {
                total: me.homework.length,
                missing: me.homework.filter(h => h.submission === 'missing').length,
                needsCorrection: me.homework.filter(h => h.correction === 'needs').length,
                // 作業愛心（只給本人；舊投影沒有這個欄位 → 0）
                hearts: Array.isArray(me.homeworkHearts) ? me.homeworkHearts.length : 0,
            },
        });
    });

    studentRoute('GET', 'homework', { schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const { account: a } = req.student;
        const p = myProjection(a); const c = classInfo(a);
        if (!p) return json(reply, 200, { published: false, homework: [] });
        const me = JSON.parse(p.data);
        return json(reply, 200, { published: true, publishedAt: c.published_at, homework: me.homework, homeworkHearts: Array.isArray(me.homeworkHearts) ? me.homeworkHearts : [] });
    });

    // 批次 E5／E6：場景裡的同學角色。只給座號、小組與外觀（D4：不給姓名、學生 ID 或成員 ID）；
    // 穿著和「我的角色」一樣，讀取時用每位同學最新投影的 accessories.owned 過濾（撤銷就脫下）。
    const GROUP_SCENE_MAX = 12;
    const CLASS_SCENE_MAX = 40;
    const sceneMembers = (classId, { groupId = null, meSid = null, max }) => {
        // 兩句固定的 SQL（SQL 守則：不組字串）
        const rows = groupId != null
            ? db.prepare(`SELECT sp.local_student_id AS sid, sp.group_id, sp.data, sa.appearance, sa.equipped, sa.updated_at
                FROM student_projections sp LEFT JOIN student_avatars sa ON sa.class_id = sp.class_id AND sa.local_student_id = sp.local_student_id
                WHERE sp.class_id = ? AND sp.group_id = ?`).all(classId, groupId)
            : db.prepare(`SELECT sp.local_student_id AS sid, sp.group_id, sp.data, sa.appearance, sa.equipped, sa.updated_at
                FROM student_projections sp LEFT JOIN student_avatars sa ON sa.class_id = sp.class_id AND sa.local_student_id = sp.local_student_id
                WHERE sp.class_id = ?`).all(classId);
        const bySid = new Map();
        for (const r of rows) { const prev = bySid.get(r.sid); if (!prev || (r.updated_at ?? 0) > (prev.updated_at ?? 0)) bySid.set(r.sid, r); }
        return [...bySid.values()].map((r) => {
            const d = JSON.parse(r.data);
            let appearance = r.appearance ? JSON.parse(r.appearance) : defaultAppearance();
            if (validateAppearance(appearance).length) appearance = defaultAppearance();
            const equipped = dropUnowned(r.equipped ? JSON.parse(r.equipped) : {}, d.accessories?.owned || []);
            return { seat: Number.isInteger(d.seat) ? d.seat : null, group: r.group_id ?? null, me: r.sid === meSid, appearance, equipped };
        })
            // 超過上限時一定留下自己，其他依座號
            .sort((x, y) => (y.me - x.me) || ((x.seat ?? 999) - (y.seat ?? 999))).slice(0, max)
            .sort((x, y) => (x.seat ?? 999) - (y.seat ?? 999));
    };
    const groupMembers = (a, groupId) => sceneMembers(a.class_id, { groupId, meSid: a.local_student_id, max: GROUP_SCENE_MAX })
        .map(({ group, ...m }) => m);   
    const zooView = (a) => {
        const p = myProjection(a); const c = classInfo(a);
        if (!p) return { published: false, group: null };
        const me = JSON.parse(p.data);
        const g = me.groupId != null ? db.prepare('SELECT data FROM group_projections WHERE class_id = ? AND group_id = ?').get(a.class_id, me.groupId) : null;
        if (!g) return { published: true, publishedAt: c.published_at, group: null };
        const group = JSON.parse(g.data);
        const used = db.prepare('SELECT COUNT(*) AS n FROM group_care_events WHERE account_id = ? AND local_date = ? AND slot IS NOT NULL').get(a.id, localDate(now())).n;
        return {
            published: true, publishedAt: c.published_at,
            members: groupMembers(a, me.groupId),
            group: { groupId: group.groupId, name: group.name, worldId: group.worldId, xp: group.xp, animals: group.animals },
            care: groupCare(a.class_id, group),
            badges: CARE_BADGES,
            myToday: { used, limit: DAILY_CARE_LIMIT },
        };
    };
    studentRoute('GET', 'zoo', { schema: { querystring: NO_QUERY } }, async (req, reply) => json(reply, 200, zooView(req.student.account)));

    // 批次 E6：全班場景（學生平板）。全班同學的座號、小組與外觀；自己標 me，其他人沒有可辨識身分的欄位。
    studentRoute('GET', 'class-avatars', { schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const a = req.student.account;
        const p = myProjection(a);
        if (!p) return json(reply, 200, { published: false, members: [] });
        const me = JSON.parse(p.data);
        const studentTier = studentTierOf(a.class_id);
        if (studentTier === 'off') return json(reply, 200, { published: true, enabled: false, studentTier, myGroup: null, members: [] });
        return json(reply, 200, { published: true, enabled: true, studentTier, myGroup: me.groupId ?? null, members: sceneMembers(a.class_id, { meSid: a.local_student_id, max: CLASS_SCENE_MAX }) });
    });

    studentRoute('POST', 'care', {
        write: true,
        schema: { body: { type: 'object', additionalProperties: false, required: ['itemId', 'action', 'idempotencyKey'], properties: { itemId: { type: 'string', minLength: 1, maxLength: 64 }, action: { type: 'string', maxLength: 8 }, idempotencyKey: KEY } } },
    }, async (req, reply) => {
        const { account: a } = req.student;
        const { itemId, action, idempotencyKey } = req.body;
        if (!isCareAction(action)) return fail(reply, 400, 'bad_request', '不明的動作');
        const today = localDate(now());
        // 同步交易：檢查小組與動物、冪等、每日上限，一次完成（better-sqlite3 交易是同步的，不會和其他請求交錯）
        const result = db.transaction(() => {
            const prev = db.prepare('SELECT * FROM group_care_events WHERE account_id = ? AND idempotency_key = ?').get(a.id, idempotencyKey);
            if (prev) {
                if (prev.item_id !== itemId || prev.action !== action) return { code: 409, error: 'idempotency_conflict', message: '同一個操作代碼用在不同的動作' };
                return { code: 200, counted: prev.slot !== null, replay: true, groupId: prev.group_id };
            }
            const p = myProjection(a);
            const me = p ? JSON.parse(p.data) : null;
            if (!me || me.groupId == null) return { code: 409, error: 'no_group', message: '你還沒有小組' };
            const g = db.prepare('SELECT data FROM group_projections WHERE class_id = ? AND group_id = ?').get(a.class_id, me.groupId);
            const group = g ? JSON.parse(g.data) : null;
            if (!group || !group.animals.some(x => x.itemId === itemId)) return { code: 404, error: 'not_found', message: '你的小組沒有這隻動物' };
            const usedToday = db.prepare('SELECT COUNT(*) AS n FROM group_care_events WHERE account_id = ? AND local_date = ? AND slot IS NOT NULL').get(a.id, today).n;
            const slot = nextSlot(usedToday);
            if (slot === null) {
                // BUG-025：次數用完只回「不計入」；不計入的紀錄每天最多留 30 筆（給冪等用），不會無限新增資料列
                const extra = db.prepare('SELECT COUNT(*) AS n FROM group_care_events WHERE account_id = ? AND local_date = ? AND slot IS NULL').get(a.id, today).n;
                if (extra >= LIMITS.uncountedCarePerDay) return { code: 200, counted: false, replay: false, groupId: me.groupId };
            }
            db.prepare('INSERT INTO group_care_events (id, class_id, group_id, account_id, item_id, action, local_date, slot, idempotency_key, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
                .run(`ce_${newToken().slice(0, 20)}`, a.class_id, me.groupId, a.id, itemId, action, today, slot, idempotencyKey, now());
            return { code: 200, counted: slot !== null, replay: false, groupId: me.groupId };
        }).immediate();
        if (result.code !== 200) return fail(reply, result.code, result.error, result.message);
        const view = zooView(a);
        return json(reply, 200, { counted: result.counted, replay: result.replay, myToday: view.myToday, animal: view.care?.animals?.[itemId] || null, care: view.care });
    });

    // ------------------------------------------------------------ 批次 E2：學生申請配件（只看得到、只能動自己的申請）
    studentRoute('GET', 'accessories', { schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const { account: a } = req.student;
        tidyAccessory(a.class_id);
        const st = accessoryState(a);
        if (!st.me) return json(reply, 200, { published: false });
        return json(reply, 200, {
            published: true, publishedAt: st.c.published_at, enabled: st.balance !== null && !!st.costs,
            balance: st.balance, reserved: st.reserved, available: st.balance === null ? null : st.balance - st.reserved,
            costs: st.costs, owned: st.owned, requests: st.requests.map(({ counted: _c, ...r }) => r),
            limits: { pendingPerStudent: ACCESSORY_LIMITS.pendingPerStudent, expireDays: ACCESSORY_LIMITS.expireDays },
        });
    });
    studentRoute('POST', 'accessory-requests', {
        write: true,
        schema: { body: { type: 'object', additionalProperties: false, required: ['itemId'], properties: { itemId: { type: 'string', minLength: 1, maxLength: 64 } } } },
    }, async (req, reply) => {
        const { account: a } = req.student;
        const { itemId } = req.body;
        // 同步交易：重讀投影與自己的申請、檢查、寫入一次完成（同時按兩次只會有一筆）
        const out = db.transaction(() => {
            tidyAccessory(a.class_id);
            const t = now();
            const same = db.prepare("SELECT * FROM accessory_requests WHERE member_id = ? AND item_id = ? AND status = 'pending'").get(a.id, itemId);
            if (same) return { code: 200, row: same, replay: true };
            const recent = db.prepare('SELECT COUNT(*) AS n FROM accessory_requests WHERE member_id = ? AND created_at > ?');
            if (recent.get(a.id, t - 60_000).n >= ACCESSORY_LIMITS.perMinute) return { code: 429, error: 'rate_limited', message: '送出太快了，請等一分鐘再試' };
            if (recent.get(a.id, t - DAY).n >= ACCESSORY_LIMITS.perDay) return { code: 429, error: 'rate_limited', message: '今天的申請次數用完了，明天再試' };
            const st = accessoryState(a);
            if (!st.me) return { code: 409, error: 'not_published', message: '老師還沒有發布你的資料' };
            const chk = canRequest({ balance: st.balance, owned: st.owned, costs: st.costs, requests: st.requests, itemId });
            if (!chk.ok) return { code: chk.code === 'unknown_item' ? 404 : 409, error: chk.code, message: chk.reason };
            const id = `ar_${newToken().slice(0, 20)}`;
            db.prepare('INSERT INTO accessory_requests (id, class_id, member_id, local_student_id, item_id, price, created_at) VALUES (?,?,?,?,?,?,?)')
                .run(id, a.class_id, a.id, a.local_student_id, itemId, chk.price, t);
            return { code: 200, row: db.prepare('SELECT * FROM accessory_requests WHERE id = ?').get(id), replay: false };
        }).immediate();
        if (out.code !== 200) { if (out.code === 429) reply.header('Retry-After', '60'); return fail(reply, out.code, out.error, out.message); }
        if (!out.replay) audit(req, 'student', a.id, 'accessory.request', a.class_id, { request: out.row.id, item: itemId, price: out.row.price });
        return json(reply, 200, { ...accessoryDto(out.row), replay: out.replay });
    });
    studentRoute('POST', 'accessory-requests/cancel', {
        write: true,
        schema: { body: { type: 'object', additionalProperties: false, required: ['requestId'], properties: { requestId: { type: 'string', pattern: '^ar_[A-Za-z0-9_-]{8,64}$' } } } },
    }, async (req, reply) => {
        const { account: a } = req.student;
        const out = db.transaction(() => {
            tidyAccessory(a.class_id);
            const r = db.prepare('SELECT * FROM accessory_requests WHERE id = ? AND member_id = ?').get(req.body.requestId, a.id);
            if (!r) return { code: 404, error: 'not_found', message: '找不到這筆申請' };
            if (r.status === 'cancelled') return { code: 200, row: r, replay: true };
            if (r.status !== 'pending') return { code: 409, error: 'not_pending', message: '老師已經處理過這筆申請了' };
            db.prepare("UPDATE accessory_requests SET status = 'cancelled', decided_at = ? WHERE id = ? AND status = 'pending'").run(now(), r.id);
            return { code: 200, row: db.prepare('SELECT * FROM accessory_requests WHERE id = ?').get(r.id), replay: false };
        }).immediate();
        if (out.code !== 200) return fail(reply, out.code, out.error, out.message);
        if (!out.replay) audit(req, 'student', a.id, 'accessory.cancel', a.class_id, { request: out.row.id });
        return json(reply, 200, { ...accessoryDto(out.row), replay: out.replay });
    });

    // ------------------------------------------------------------ 批次 E4：我的角色（外觀與穿著；只讀寫自己的）
    const AVATAR_WRITES_PER_MIN = 20;
    const avatarView = (a) => {
        const p = myProjection(a);
        const me = p ? JSON.parse(p.data) : null;
        const owned = me?.accessories?.owned || [];
        const row = db.prepare('SELECT * FROM student_avatars WHERE member_id = ?').get(a.id);
        const appearance = row ? JSON.parse(row.appearance) : defaultAppearance();
        // 老師撤回（或換了投影）之後不再擁有的配件：讀的時候就拿掉（撤銷自動脫下，不必等學生存檔）
        const equipped = dropUnowned(row ? JSON.parse(row.equipped) : {}, owned);
        return { published: !!me, appearance: validateAppearance(appearance).length ? defaultAppearance() : appearance, equipped, owned, version: row?.version ?? 0, updatedAt: row?.updated_at ?? null };
    };
    studentRoute('GET', 'avatar', { schema: { querystring: NO_QUERY } }, async (req, reply) => json(reply, 200, avatarView(req.student.account)));
    const SLOT_VALUE = { anyOf: [{ type: 'null' }, { type: 'string', pattern: '^acc-[a-z]+-[0-9]{2}$' }] };
    studentRoute('PUT', 'avatar', {
        write: true,
        schema: { body: { type: 'object', additionalProperties: false, required: ['appearance', 'equipped', 'version'], properties: {
            appearance: { type: 'object', additionalProperties: false, required: ['v', 'hair', 'skin', 'top', 'bottom'], properties: { v: { type: 'integer' }, hair: { type: 'string', maxLength: 32 }, skin: { type: 'string', maxLength: 32 }, top: { type: 'string', maxLength: 32 }, bottom: { type: 'string', maxLength: 32 } } },
            equipped: { type: 'object', additionalProperties: false, required: AVATAR_SLOTS, properties: Object.fromEntries(AVATAR_SLOTS.map(s => [s, SLOT_VALUE])) },
            version: { type: 'integer', minimum: 0 },
        } } },
    }, async (req, reply) => {
        const { account: a } = req.student;
        const { appearance, equipped, version } = req.body;
        const key = `avatar:${a.id}`;
        const out = db.transaction(() => {
            const t = now(); const r = rlGet(key);
            if (r && t - r.window_start < 60_000 && r.count >= AVATAR_WRITES_PER_MIN) return { code: 429, error: 'rate_limited', message: '存太快了，請等一分鐘再試' };
            const p = myProjection(a);
            if (!p) return { code: 409, error: 'not_published', message: '老師還沒有發布你的資料' };
            const owned = JSON.parse(p.data).accessories?.owned || [];
            const errors = [...validateAppearance(appearance), ...validateEquipped(equipped, owned)];
            if (errors.length) return { code: 400, error: 'invalid_avatar', message: '外觀或配件不正確（只能穿自己擁有的配件）', details: errors.slice(0, 10) };
            const row = db.prepare('SELECT version FROM student_avatars WHERE member_id = ?').get(a.id);
            const cur = row?.version ?? 0;
            // 兩個分頁同時改：舊版本不能蓋掉新的
            if (version !== cur) return { code: 409, error: 'stale', message: '你在別的地方改過角色了，請重新整理', currentVersion: cur };
            db.prepare(`INSERT INTO student_avatars (member_id, class_id, local_student_id, appearance, equipped, version, updated_at) VALUES (?,?,?,?,?,?,?)
                ON CONFLICT(member_id) DO UPDATE SET appearance = excluded.appearance, equipped = excluded.equipped, version = excluded.version, updated_at = excluded.updated_at`)
                .run(a.id, a.class_id, a.local_student_id, JSON.stringify(appearance), JSON.stringify(equipped), cur + 1, t);
            if (!r || t - r.window_start >= 60_000) db.prepare('INSERT OR REPLACE INTO rate_limits (key, count, window_start, last_at) VALUES (?,1,?,?)').run(key, t, t);
            else db.prepare('UPDATE rate_limits SET count = count + 1, last_at = ? WHERE key = ?').run(t, key);
            return { code: 200 };
        }).immediate();
        if (out.code !== 200) { if (out.code === 429) reply.header('Retry-After', '60'); const { code, ...body } = out; return json(reply, code, body); }
        audit(req, 'student', a.id, 'avatar.save', a.class_id, null);
        return json(reply, 200, avatarView(a));
    });

    // ============================================================ 小老師（登記全班作業）
    // 權限一律從工作階段推導：帳號必須是這個班級老師指定的小老師；只能登記自己班級、已發布名單上的同學，不能登記自己。
    // 看得到：同學座號（只顯示座號模式下沒有姓名）與作業狀態。看不到：分數、愛心、其他班級。
    const helperGuard = (req, reply) => {
        const a = req.student.account;
        // 不在目前名單上的學生（轉出、被老師從發布中移除）即使帳號還開著，也不能當小老師
        if (!a.is_helper || !myProjection(a)) { fail(reply, 403, 'not_helper', '你不是小老師'); return false; }
        return true;
    };
    const helperView = (a) => {
        const c = db.prepare('SELECT name, published_at, inbox_seq FROM classes WHERE id = ?').get(a.class_id);
        const rows = db.prepare('SELECT data FROM student_projections WHERE class_id = ?').all(a.class_id).map(r => JSON.parse(r.data))
            .sort((x, y) => (x.seat ?? 999) - (y.seat ?? 999) || String(x.studentId).localeCompare(String(y.studentId)));
        const assignments = new Map();
        for (const s of rows) for (const hw of s.homework) if (!assignments.has(hw.assignmentId)) assignments.set(hw.assignmentId, { assignmentId: hw.assignmentId, title: hw.title, type: hw.type, assignedDate: hw.assignedDate, dueDate: hw.dueDate });
        const states = {};
        for (const s of rows) for (const hw of s.homework) (states[hw.assignmentId] ||= {})[s.studentId] = simpleOf(hw.submission, hw.correction);
        // 教師端還沒收取／還沒重新發布的登記：蓋在投影上面，小老師馬上看得到自己剛剛的登記
        const pending = db.prepare('SELECT assignment_id, local_student_id, state FROM hw_registrations WHERE class_id = ? AND seq > ? ORDER BY seq').all(a.class_id, c.inbox_seq || 0);
        for (const r of pending) if (states[r.assignment_id] && r.local_student_id in states[r.assignment_id]) states[r.assignment_id][r.local_student_id] = r.state;
        return {
            published: rows.length > 0, publishedAt: c.published_at, className: c.name, selfId: a.local_student_id,
            students: rows.map(s => ({ studentId: s.studentId, seat: s.seat, name: s.name })),
            assignments: [...assignments.values()].sort((x, y) => (y.assignedDate || '').localeCompare(x.assignedDate || '')),
            states,
        };
    };
    studentRoute('GET', 'helper', { schema: { querystring: NO_QUERY } }, async (req, reply) => {
        if (!helperGuard(req, reply)) return;
        return json(reply, 200, helperView(req.student.account));
    });
    studentRoute('POST', 'helper/register', {
        write: true,
        schema: { body: { type: 'object', additionalProperties: false, required: ['assignmentId', 'studentIds', 'state', 'idempotencyKey'], properties: {
            assignmentId: { type: 'string', minLength: 1, maxLength: 64 },
            studentIds: { type: 'array', minItems: 1, maxItems: 80, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 64 } },
            state: { type: 'string', maxLength: 16 }, idempotencyKey: KEY } } },
    }, async (req, reply) => {
        if (!helperGuard(req, reply)) return;
        const { account: a } = req.student;
        const { assignmentId, studentIds, state, idempotencyKey } = req.body;
        if (!isSimpleState(state)) return fail(reply, 400, 'bad_request', '不明的狀態');
        if (studentIds.includes(a.local_student_id)) return fail(reply, 403, 'self', '自己的作業請交給老師登記');
        const today = localDate(now());
        const result = db.transaction(() => {
            const prev = db.prepare('SELECT assignment_id, state, local_student_id FROM hw_registrations WHERE helper_account_id = ? AND idempotency_key = ?').all(a.id, idempotencyKey);
            if (prev.length) {
                const same = prev.every(p => p.assignment_id === assignmentId && p.state === state) && prev.length === studentIds.length && studentIds.every(id => prev.some(p => p.local_student_id === id));
                return same ? { code: 200, saved: prev.length, replay: true } : { code: 409, error: 'idempotency_conflict', message: '同一個操作代碼用在不同的登記' };
            }
            const roster = new Map(db.prepare('SELECT local_student_id, data FROM student_projections WHERE class_id = ?').all(a.class_id).map(r => [r.local_student_id, JSON.parse(r.data)]));
            if (!studentIds.every(id => roster.has(id))) return { code: 400, error: 'bad_student', message: '名單上沒有這位同學' };
            if (![...roster.values()].some(s => s.homework.some(hw => hw.assignmentId === assignmentId))) return { code: 404, error: 'not_found', message: '找不到這份作業' };
            const exempt = studentIds.filter(id => roster.get(id).homework.some(hw => hw.assignmentId === assignmentId && hw.submission === 'exempt'));
            if (exempt.length) return { code: 409, error: 'exempt', message: '老師設為免交的同學不能登記' };
            const used = db.prepare('SELECT COUNT(*) AS n FROM hw_registrations WHERE helper_account_id = ? AND local_date = ?').get(a.id, today).n;
            if (used + studentIds.length > LIMITS.helperRowsPerDay) return { code: 429, error: 'rate_limited', message: '今天登記的次數太多了，請找老師' };
            const ins = db.prepare('INSERT INTO hw_registrations (id, class_id, helper_account_id, helper_local_id, assignment_id, local_student_id, state, local_date, idempotency_key, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
            const t = now();
            for (const sid of studentIds) ins.run(`hr_${newToken().slice(0, 20)}`, a.class_id, a.id, a.local_student_id, assignmentId, sid, state, today, idempotencyKey, t);
            return { code: 200, saved: studentIds.length, replay: false };
        }).immediate();
        if (result.code !== 200) return fail(reply, result.code, result.error, result.message);
        if (!result.replay) audit(req, 'student', a.id, 'helper.register', a.class_id, { count: result.saved, state });   // a.id＝成員 id（每班不同）
        const view = helperView(a);
        return json(reply, 200, { saved: result.saved, replay: result.replay, states: view.states[assignmentId] || {} });
    });

    // ============================================================ 平台管理員（D3a、T34）
    // 只有 platform_admins 裡的身分能用（本版只有一位 owner）。第一次：Google 帳號的 email 已驗證、在設定的管理員 email 裡，
    // 而且還沒有任何 owner → 建立；之後只認身分雜湊，不再看 email。管理 API 只用 Bearer（不用 Cookie），工作階段 4 小時。
    const adminEnabled = adminEmails.length > 0;
    const requireAdmin = async (req, reply) => {
        if (!adminEnabled) return fail(reply, 404, 'not_found', '找不到');
        const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.headers.authorization || '');
        const s = m && liveSession(m[1], 'admin');
        if (!s) return fail(reply, 401, 'unauthenticated', '請重新登入');
        if (!db.prepare('SELECT 1 FROM platform_admins WHERE user_id = ?').get(s.subject_id)) { revokeSession(m[1]); return fail(reply, 403, 'not_admin', '沒有管理權限'); }
        req.adminId = s.subject_id; req.adminToken = m[1];
    };
    app.post('/api/admin/session', {
        schema: { body: { type: 'object', additionalProperties: false, required: ['credential', 'nonce'], properties: { credential: { type: 'string', maxLength: 4096 }, nonce: { type: 'string', minLength: 8, maxLength: 128 } } } },
    }, async (req, reply) => {
        if (!adminEnabled) return fail(reply, 404, 'not_found', '找不到');
        const ipKey = `aip:${ipHash(req)}`;
        if (ipFailures(ipKey) >= LIMITS.teacherIpFailLimit) return fail(reply, 429, 'rate_limited', '嘗試太多次，請稍後再試');
        const { credential, nonce } = req.body;
        let id;
        try { id = await verifyIdToken(credential, nonce); }
        catch (e) {
            ipFail(ipKey);
            audit(req, 'anonymous', null, 'admin.session.fail', null, { code: e instanceof IdTokenError ? e.code : 'error' });
            return fail(reply, 401, 'invalid_token', '無法驗證 Google 登入，請重新登入');
        }
        if (!consumeIdToken(credential, id)) { ipFail(ipKey); return fail(reply, 401, 'replayed', '這個登入憑證已經用過，請重新登入'); }
        const subjectHash = sha256(`https://accounts.google.com|${id.sub}`);
        const userId = db.transaction(() => {
            const ident = identityUser(subjectHash);
            if (ident && db.prepare('SELECT 1 FROM platform_admins WHERE user_id = ?').get(ident.id)) return ident.id;
            if (ident?.kind === 'student') return null;                       // 學生的 Google 身分不能變成管理員
            const bootstrap = id.emailVerified && adminEmails.includes(String(id.email || '').toLowerCase()) && !db.prepare("SELECT 1 FROM platform_admins WHERE role = 'owner'").get();
            if (!bootstrap) return null;
            const uid = userForIdentity(subjectHash, now());
            db.prepare("INSERT INTO platform_admins (user_id, role, created_at) VALUES (?, 'owner', ?)").run(uid, now());
            return uid;
        }).immediate();
        if (!userId) {
            ipFail(ipKey);
            audit(req, 'anonymous', null, 'admin.session.denied');
            return fail(reply, 403, 'not_admin', '這個 Google 帳號沒有管理權限');
        }
        const s = createSession('admin', userId);
        audit(req, 'admin', userId, 'admin.session');
        return json(reply, 200, { token: s.token, expiresAt: s.expiresAt });
    });
    app.post('/api/admin/logout', { preHandler: requireAdmin, schema: { body: NO_BODY } }, async (req, reply) => { revokeSession(req.adminToken); return json(reply, 200, { ok: true }); });

    /** 重設申請：管理員看得到班級名稱、帳號名稱、這個人在幾位老師的班上；看不到成績或其他資料 */
    const resetView = (r) => {
        const m = db.prepare('SELECT m.*, c.name AS class_name, c.teacher_id FROM student_accounts m JOIN classes c ON c.id = m.class_id WHERE m.id = ?').get(r.member_id);
        const cred = m && db.prepare('SELECT username, issued_by_class_id FROM password_credentials WHERE user_id = ?').get(m.user_id);
        const teachers = m ? db.prepare("SELECT COUNT(DISTINCT c.teacher_id) n FROM student_accounts x JOIN classes c ON c.id = x.class_id WHERE x.user_id = ? AND x.status IN ('active', 'disabled')").get(m.user_id).n : 0;
        return { id: r.id, status: r.status, createdAt: r.created_at, decidedAt: r.decided_at, requestedBy: r.requested_by, className: m?.class_name ?? null, memberStatus: m?.status ?? null,
            username: cred?.username ?? null, issuedByThisClass: !!cred && cred.issued_by_class_id === m?.class_id, teacherCount: teachers };
    };
    app.get('/api/admin/reset-requests', { preHandler: requireAdmin, schema: { querystring: NO_QUERY } }, async (req, reply) => {
        db.prepare("UPDATE password_reset_requests SET status = 'expired', decided_at = ? WHERE status = 'pending' AND created_at < ?").run(now(), now() - LIMITS.resetRequestDays * DAY);
        const pending = db.prepare("SELECT * FROM password_reset_requests WHERE status = 'pending' ORDER BY created_at").all();
        const recent = db.prepare("SELECT * FROM password_reset_requests WHERE status <> 'pending' ORDER BY decided_at DESC LIMIT 50").all();
        return json(reply, 200, { pending: pending.map(resetView), recent: recent.map(resetView) });
    });
    const ADMIN_ID_PARAMS = (name) => ({ type: 'object', additionalProperties: false, required: [name], properties: { [name]: { type: 'string', pattern: '^[A-Za-z0-9_-]{4,64}$' } } });
    app.post('/api/admin/reset-requests/:requestId/approve', { preHandler: requireAdmin, schema: { params: ADMIN_ID_PARAMS('requestId'), body: NO_BODY } }, async (req, reply) => {
        const initialPassword = generateInitialPassword(); const hash = await hashPassword(initialPassword);
        const out = db.transaction(() => {
            const r = db.prepare('SELECT * FROM password_reset_requests WHERE id = ?').get(req.params.requestId);
            if (!r) return { code: 404, error: 'not_found', message: '找不到這筆申請' };
            if (r.status !== 'pending') return { code: 409, error: 'not_pending', message: '這筆申請已經處理過了' };
            const m = db.prepare("SELECT m.*, c.teacher_id FROM student_accounts m JOIN classes c ON c.id = m.class_id WHERE m.id = ? AND m.status IN ('active', 'disabled')").get(r.member_id);
            // 送出申請之後學生被移出、或老師已不是這班的老師 → 申請作廢
            if (!m || m.teacher_id !== r.requested_by) { db.prepare("UPDATE password_reset_requests SET status = 'expired', decided_at = ? WHERE id = ?").run(now(), r.id); return { code: 409, error: 'stale', message: '學生已不在這個班級，申請作廢' }; }
            const cred = db.prepare('SELECT username FROM password_credentials WHERE user_id = ?').get(m.user_id);
            if (!cred) return { code: 409, error: 'no_password', message: '這位學生沒有帳號密碼' };
            db.prepare('UPDATE password_credentials SET password_hash = ?, must_change = 1, updated_at = ? WHERE user_id = ?').run(hash, now(), m.user_id);
            // 帳號可能被別人拿走並連結了他自己的 Google：管理員重設時一併解除 Google 連結，學生改好密碼後可以再連結自己的（P5 審查 #1）
            const googleUnlinked = db.prepare("DELETE FROM auth_identities WHERE provider = 'google' AND user_id = ?").run(m.user_id).changes > 0;
            db.prepare("UPDATE password_reset_requests SET status = 'approved', decided_at = ?, decided_by = ? WHERE id = ?").run(now(), req.adminId, r.id);
            return { code: 200, userId: m.user_id, username: cred.username, memberId: m.id, googleUnlinked };
        }).immediate();
        if (out.code !== 200) return fail(reply, out.code, out.error, out.message);
        revokeAllOf('student', out.userId); rlReset(`user:${out.username}`);
        audit(req, 'admin', req.adminId, 'reset.approve', out.memberId, { request: req.params.requestId, googleUnlinked: out.googleUnlinked });
        return json(reply, 200, { username: out.username, initialPassword, googleUnlinked: out.googleUnlinked });            // 只顯示這一次；學生登入後必須改密碼
    });
    app.post('/api/admin/reset-requests/:requestId/reject', { preHandler: requireAdmin, schema: { params: ADMIN_ID_PARAMS('requestId'), body: NO_BODY } }, async (req, reply) => {
        const r = db.prepare("UPDATE password_reset_requests SET status = 'rejected', decided_at = ?, decided_by = ? WHERE id = ? AND status = 'pending'").run(now(), req.adminId, req.params.requestId);
        if (!r.changes) return fail(reply, 404, 'not_found', '找不到這筆待審的申請');
        audit(req, 'admin', req.adminId, 'reset.reject', null, { request: req.params.requestId });
        return json(reply, 200, { ok: true });
    });
    /** 老師名單（不存 email，所以用老師 id、註冊方式和班級名稱辨識） */
    app.get('/api/admin/teachers', { preHandler: requireAdmin, schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const rows = db.prepare('SELECT * FROM teachers ORDER BY created_at').all();
        const classes = db.prepare('SELECT name, created_at FROM classes WHERE teacher_id = ? ORDER BY created_at');
        return json(reply, 200, { teachers: rows.map(t => ({ id: t.id, status: t.status, signup: t.signup, createdAt: t.created_at, classes: classes.all(t.id).map(c => c.name) })) });
    });
    for (const [path, status] of [['suspend', 'suspended'], ['unsuspend', 'active']]) {
        app.post(`/api/admin/teachers/:teacherId/${path}`, { preHandler: requireAdmin, schema: { params: ADMIN_ID_PARAMS('teacherId'), body: NO_BODY } }, async (req, reply) => {
            const r = db.prepare('UPDATE teachers SET status = ? WHERE id = ?').run(status, req.params.teacherId);
            if (!r.changes) return fail(reply, 404, 'not_found', '找不到這位老師');
            if (status === 'suspended') revokeAllOf('teacher', req.params.teacherId);
            audit(req, 'admin', req.adminId, `teacher.${path}`, req.params.teacherId);
            return json(reply, 200, { id: req.params.teacherId, status });
        });
    }
    // v6.5：管理員直接在管理頁加入或移除可以使用學生系統的老師（完整 email 或 @學校網域），不用改伺服器設定。
    // 公用信箱網域（例如 @gmail.com）不能整個加入，否則等於開放所有人。設定檔裡的項目只能看、不能從這裡移除。
    // 移除只影響之後的登入；老師的班級與學生資料都不會被刪除（要立即登出，請用上面的停權）。
    const PUBLIC_DOMAINS = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.com.tw', 'hotmail.com', 'hotmail.com.tw', 'outlook.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'yandex.com', 'qq.com', '163.com', 'pchome.com.tw', 'hinet.net', 'msa.hinet.net']);
    const ALLOW_EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/;
    const ALLOW_DOMAIN = /^@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/;
    const allowProblem = (entry) => {
        if (!ALLOW_EMAIL.test(entry) && !ALLOW_DOMAIN.test(entry)) return '請輸入完整的 Google 帳號 email（例如 teacher@school.edu.tw），或以 @ 開頭的學校網域（例如 @school.edu.tw）';
        if (entry.startsWith('@') && PUBLIC_DOMAINS.has(entry.slice(1))) return '公用信箱網域不能整個加入（等於開放給所有人），請改輸入老師完整的 email';
        return null;
    };
    const ALLOW_BODY = { type: 'object', additionalProperties: false, required: ['entry'], properties: { entry: { type: 'string', minLength: 3, maxLength: 254 } } };
    app.get('/api/admin/teacher-allow', { preHandler: requireAdmin, schema: { querystring: NO_QUERY } }, async (req, reply) => {
        const rows = db.prepare('SELECT entry, created_at FROM teacher_allow ORDER BY created_at, entry').all();
        return json(reply, 200, { signupMode, entries: [...allow.map(entry => ({ entry, source: 'config', createdAt: null })), ...rows.map(r => ({ entry: r.entry, source: 'admin', createdAt: r.created_at }))] });
    });
    app.post('/api/admin/teacher-allow', { preHandler: requireAdmin, schema: { body: ALLOW_BODY } }, async (req, reply) => {
        const entry = req.body.entry.trim().toLowerCase();
        const problem = allowProblem(entry);
        if (problem) return fail(reply, 400, 'bad_entry', problem);
        if (allow.includes(entry)) return fail(reply, 409, 'exists', '這個帳號已經在設定檔的名單裡了');
        const out = db.transaction(() => {
            if (db.prepare('SELECT 1 FROM teacher_allow WHERE entry = ?').get(entry)) return 'exists';
            if (db.prepare('SELECT COUNT(*) n FROM teacher_allow').get().n >= LIMITS.teacherAllowMax) return 'full';
            db.prepare('INSERT INTO teacher_allow (entry, added_by, created_at) VALUES (?, ?, ?)').run(entry, req.adminId, now());
            return 'ok';
        }).immediate();
        if (out === 'exists') return fail(reply, 409, 'exists', '這個帳號已經在名單裡了');
        if (out === 'full') return fail(reply, 409, 'full', `名單最多 ${LIMITS.teacherAllowMax} 筆`);
        audit(req, 'admin', req.adminId, 'teacher_allow.add', null, { entry });
        return json(reply, 200, { entry, source: 'admin' });
    });
    app.post('/api/admin/teacher-allow/remove', { preHandler: requireAdmin, schema: { body: ALLOW_BODY } }, async (req, reply) => {
        const entry = req.body.entry.trim().toLowerCase();
        if (allow.includes(entry) && !db.prepare('SELECT 1 FROM teacher_allow WHERE entry = ?').get(entry)) return fail(reply, 409, 'config_entry', '這一筆寫在伺服器設定檔裡，不能從管理頁移除');
        const r = db.prepare('DELETE FROM teacher_allow WHERE entry = ?').run(entry);
        if (!r.changes) return fail(reply, 404, 'not_found', '名單裡沒有這個帳號');
        audit(req, 'admin', req.adminId, 'teacher_allow.remove', null, { entry });
        return json(reply, 200, { removed: entry });
    });
    // 隱私：依學生或家長的要求完整刪除一位學生。先用帳號名稱或成員 ID（老師的帳號清單上有）查出是誰、在哪些班，確認後才刪
    const studentView = (userId) => {
        const cred = db.prepare('SELECT username FROM password_credentials WHERE user_id = ?').get(userId);
        const classes = db.prepare("SELECT c.name, m.status FROM student_accounts m JOIN classes c ON c.id = m.class_id WHERE m.user_id = ? ORDER BY m.created_at").all(userId);
        return { userId, username: cred?.username ?? null, google: !!db.prepare('SELECT 1 FROM auth_identities WHERE user_id = ?').get(userId), classes: classes.map(x => ({ name: x.name, status: x.status })) };
    };
    app.post('/api/admin/students/lookup', {
        preHandler: requireAdmin,
        schema: { body: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string', pattern: '^[A-Za-z0-9_-]{3,64}$' } } } },
    }, async (req, reply) => {
        const q = req.body.query;
        const hit = db.prepare('SELECT user_id FROM password_credentials WHERE username = ?').get(q) || db.prepare('SELECT user_id FROM student_accounts WHERE id = ?').get(q);
        const u = hit && db.prepare('SELECT id, kind FROM users WHERE id = ?').get(hit.user_id);
        if (!u || u.kind !== 'student') return fail(reply, 404, 'not_found', '找不到這位學生（請確認帳號名稱或成員 ID）');
        return json(reply, 200, studentView(u.id));
    });
    app.post('/api/admin/students/:userId/delete', { preHandler: requireAdmin, schema: { params: ADMIN_ID_PARAMS('userId'), body: NO_BODY } }, async (req, reply) => {
        const r = db.transaction(() => purgeStudentUser(req.params.userId)).immediate();
        if (!r) return fail(reply, 404, 'not_found', '找不到這位學生');
        audit(req, 'admin', req.adminId, 'student.delete', req.params.userId);
        return json(reply, 200, { deleted: true });
    });
    app.get('/api/admin/audit', {
        preHandler: requireAdmin,
        schema: { querystring: { type: 'object', additionalProperties: false, properties: { before: { type: 'string', pattern: '^[0-9]{1,15}$' } } } },
    }, async (req, reply) => {
        const before = req.query.before ? Number(req.query.before) : Number.MAX_SAFE_INTEGER;
        const rows = db.prepare('SELECT id, ts, actor_kind, actor_id, action, target, detail FROM audit_events WHERE id < ? ORDER BY id DESC LIMIT ?').all(before, LIMITS.auditPage);
        return json(reply, 200, { events: rows.map(r => ({ id: r.id, ts: r.ts, actorKind: r.actor_kind, actorId: r.actor_id, action: r.action, target: r.target, detail: r.detail ? JSON.parse(r.detail) : null })) });
    });

    // ============================================================ 學生頁面（同源靜態檔，只開放白名單）
    if (config.staticRoot) {
        const root = resolve(config.staticRoot);
        // 批次 E4：3D 角色要用的 three.js、meshopt（只有這兩個第三方資料夾）與 assets/3d 的模型、目錄
        const allowed = (p) => p === '/student.html' || p === '/src/ui/dom.js' || /^\/src\/(core|data|art|student)\/[A-Za-z0-9_\-/]+\.(js|css)$/.test(p) || /^\/assets\/[A-Za-z0-9_\-/]+\.(webp|png|svg)$/.test(p)
            || /^\/src\/vendor\/(three|meshoptimizer)\/[A-Za-z0-9_\-/]+(\.module|\.core)?\.js$/.test(p) || /^\/assets\/3d\/[A-Za-z0-9_\-/]+\.(glb|png)$/.test(p) || p === '/assets/3d/manifest.json' || p === '/assets/3d/versions.json';
        // 內容碼（SHA-256 前 12 碼，和 scripts/asset-versions.mjs 一樣）；依修改時間與大小快取，不必每次重算
        const hashes = new Map();
        const staticFile = async (file) => {
            const st = await stat(file);
            const stamp = `${st.mtimeMs}:${st.size}`;
            const body = await readFile(file);
            const known = hashes.get(file);
            if (known && known.stamp === stamp) return { body, etag: known.etag };
            const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 12)}"`;
            hashes.set(file, { stamp, etag });
            return { body, etag };
        };
        app.get('/', async (req, reply) => reply.redirect('/student.html'));
        app.get('/*', async (req, reply) => {
            const path = decodeURIComponent(req.url.split('?')[0]);
            if (path.includes('..') || !allowed(path)) return fail(reply, 404, 'not_found', '找不到');
            const file = resolve(root, `.${path}`);
            if (!file.startsWith(root + sep)) return fail(reply, 404, 'not_found', '找不到');
            try {
                const { body, etag } = await staticFile(file);
                // 3D 模型與貼圖：網址的 ?v= 等於內容碼才給 1 年 immutable（換檔一定換碼）；其他一律每次用 ETag 確認（304 很便宜）
                const v = new URLSearchParams(req.url.split('?')[1] || '').get('v');
                const immutable = /^\/assets\/3d\/.+\.(glb|png)$/.test(path) && !!v && etag === `"${v}"`;
                reply.header('ETag', etag).header('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
                if (req.headers['if-none-match'] === etag) return reply.code(304).send();
                return reply.code(200).type(STATIC_TYPES[extname(file)] || 'application/octet-stream').send(body);
            } catch { return fail(reply, 404, 'not_found', '找不到'); }
        });
    }

    return app;
};
