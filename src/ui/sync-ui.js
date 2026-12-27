// 雲端同步 UI：Google 帳號連線、試算表建立／指定、狀態、排程與重試、衝突處理。
// 取代 v5 的 Firebase 設定畫面。舊的 Firebase 遠端資料不會被讀取、修改或刪除。
import { h, makeModal, fill } from './dom.js';
import { entityHash, createHashCache } from '../core/ids.js';
import { scoreRevisionView, planRevisionResolution } from '../core/score-revisions.js';
import { observeDeviceVersions, deviceVersionStatus, assertDeviceVersions, planDeviceRetirement, planContradictionRetirement, contradictionEvidence } from '../core/device-versions.js';
import { createSyncEngine, backoffMs, asSyncError, diffKeys } from '../sync/engine.js';
import { createSheetsAdapter, createSpreadsheet, parseSpreadsheetId, findAppSpreadsheets } from '../sync/sheets-adapter.js';
import { createGoogleAuth } from '../sync/google-auth.js';
import { SYNC_TABLES } from '../sync/schema.js';
import { createHostUI } from './host-ui.js';
import { syncTarget } from '../core/sync-target.js';
import { scheduledSlots, completeScheduledSlots, deferScheduledSync, scheduledRetryReady, scheduleText } from '../core/sync-schedule.js';

const TABLE_LABEL = { classes: '班級', students: '學生', events: '加扣分紀錄', dailySnapshots: '每日結算', hwAssignments: '作業', hwEvents: '作業紀錄', xpEvents: 'XP', specialItems: '特殊收藏', grants: '收藏', settings: '設定', syncMeta: '裝置' };
const LEGACY_FB_KEY = 'classroomPowerhouse_fbConfig';

/**
 * app：{ S, S_KEY, dbWrite, dbGetAll, dbDelete, setMeta, notify, appVersion, deviceId, onRemoteChange, localDateTime, $, hostBase }
 * hostBase：老師端主機的網址；空字串＝沒有主機，行為和以前完全相同
 */
export const initSyncUI = (app) => {
    const { S } = app;
    const cfg = () => S.meta.sync || {};
    const saveCfg = (patch) => app.setMeta('sync', { ...cfg(), ...patch });
    /** 目前的雲端正本：試算表 ID、主機（HOST_TARGET）或 null */
    const target = () => syncTarget(cfg(), !!app.hostBase);
    const onHost = () => !!target() && !cfg().spreadsheetId;
    const connection = () => onHost() ? { isConnected: host.connected, invalidate: host.invalidate, expiresAt: () => host.expiresAt } : auth;
    const versionStatus = () => deviceVersionStatus(cfg().versionGate, target(), Object.values(S.meta.syncPeers || {}));
    let auth = null; let engine = null;
    let identity = null; let clientId = ''; let signIn = null;
    let stopped = false;      // 登出／切換帳號後：不再同步任何東西（A 帳號的佇列絕不送到 B）
    let syncState = new Map();
    const hashCache = createHashCache();   // 只放記憶體；登出時清除
    let timer = null; let running = false; let again = false; let attempt = 0;
    let cadence = null; let lockPending = false;
    /** 老師對衝突的選擇先排隊：若剛好有背景同步在跑，下一輪一定會套用（BUG-005） */
    const queuedResolutions = new Map();
    let status = { kind: 'local', text: '僅存本機', pending: 0 };
    /** 在 Google 雲端找到、但這台電腦還沒選定的試算表（不只一份時讓老師選） */
    let candidates = null;

    // ------------------------------------------------------------ 本機資料存取（IndexedDB + 記憶體 S）
    const SPECIAL = {
        settings: {
            list: () => [{ id: 'lastSettledDate', value: S.meta.lastSettledDate || {} }, ...(S.meta.primaryDevice ? [{ id: 'primaryDevice', value: S.meta.primaryDevice }] : [])],
            put: async (e) => { if (e.id === 'lastSettledDate') await app.setMeta('lastSettledDate', e.value || {}); if (e.id === 'primaryDevice') await app.setMeta('primaryDevice', e.value || null); },
            del: async id => { if (id === 'primaryDevice') await app.setMeta('primaryDevice', null); },
        },
        syncMeta: {
            list: () => [{ id: app.deviceId(), ...(S.meta.deviceName ? { name: S.meta.deviceName } : {}), lastSyncAt: S.meta.lastSyncAt || 0, appVersion: app.appVersion }, ...Object.values(S.meta.syncPeers || {})],
            put: async (e) => { if (e.id !== app.deviceId()) await app.setMeta('syncPeers', { ...(S.meta.syncPeers || {}), [e.id]: e }); },
            del: async (id) => { const p = { ...(S.meta.syncPeers || {}) }; delete p[id]; await app.setMeta('syncPeers', p); },
        },
    };
    const local = {
        list: async (table) => SPECIAL[table] ? SPECIAL[table].list() : (S[app.S_KEY(table)] || []),
        apply: async (table, puts, dels, expected) => {
            if (table === 'syncMeta' && app.applySyncPeers) return app.applySyncPeers(puts, dels, expected);
            const cur = new Map((await local.list(table)).map(e => [String(e.id), e]));
            const same = (id) => (cur.has(id) ? entityHash(cur.get(id)) : null) === (expected.get(id) ?? null);
            const okPuts = puts.filter(e => !expected.has(String(e.id)) || same(String(e.id)));
            const okDels = dels.filter(id => !expected.has(String(id)) || same(String(id)));
            const skipped = [...puts.filter(e => !okPuts.includes(e)).map(e => String(e.id)), ...dels.filter(id => !okDels.includes(id)).map(String)];
            if (SPECIAL[table]) { for (const e of okPuts) await SPECIAL[table].put(e); for (const id of okDels) await SPECIAL[table].del(id); }
            else {
                if (app.applyRemote) return app.applyRemote(table, puts, dels, expected);
                await app.dbWrite(okPuts.length ? { [table]: okPuts } : {}, okDels.length ? { [table]: okDels } : {});
                const k = app.S_KEY(table);
                const putIds = new Set(okPuts.map(e => String(e.id))); const delIds = new Set(okDels.map(String));
                S[k] = S[k].filter(x => !putIds.has(String(x.id)) && !delIds.has(String(x.id))).concat(okPuts);
            }
            return { applied: okPuts.length + okDels.length, skipped };
        },
        getState: async () => new Map(syncState),
        setState: async (entries) => {
            const puts = []; const dels = [];
            for (const [k, v] of entries) { if (v == null) dels.push(k); else puts.push({ key: k, ...v }); }
            if (onHost()) await host.saveState(entries);
            else await app.dbWrite(puts.length ? { syncState: puts } : {}, dels.length ? { syncState: dels } : {});
            for (const [k, v] of entries) { if (v == null) syncState.delete(k); else syncState.set(k, v); }
        },
        getConflicts: async () => S.meta.syncConflicts || [],
        setConflicts: async (list) => app.setMeta('syncConflicts', list),
    };

    const host = createHostUI({ app, base: app.hostBase || '', local, cfg, saveCfg, signIn: () => signIn, identity: () => identity,
        changed: () => { if (modal.el.classList.contains('visible')) renderModal(); refreshIdle().catch(() => {}); },
        startMain: async () => {
            await saveCfg({ autoOff: false, lastSyncAt: null, lastError: null, dailySchedule: { startedAt: Date.now(), completedThrough: 0 } });
            await app.setMeta('syncConflicts', []); await loadSyncState(); buildEngine(); await runSync({ manual: true });
        },
        stopMain: async () => { clearTimeout(timer); engine = null; syncState.clear(); await saveCfg({ lastSyncAt: null, lastError: null, dailySchedule: null }); await app.setMeta('syncConflicts', []); },
        syncNow: () => { runSync({ manual: true }); } });
    const loadSyncState = async () => { if (onHost()) { syncState = await host.loadState(); return; } syncState = new Map((await app.dbGetAll('syncState')).map(({ key, ...v }) => [key, v])); };

    // ------------------------------------------------------------ 狀態徽章
    const setStatus = (kind, text) => {
        status = { ...status, kind, text };
        const dotCls = 'db-dot' + ({ ok: ' connected', syncing: ' syncing', error: ' error', warn: ' error', pending: ' syncing' }[kind] || '');
        // 總覽與班級畫面各有一個狀態徽章（老師在班級畫面也要看得到「需要重新連線」）
        for (const [d, t, b] of [['db-dot', 'db-status-text', 'db-status-badge'], ['class-sync-dot', 'class-sync-text', 'class-sync-badge']]) {
            if (app.$(d)) app.$(d).className = dotCls;
            if (app.$(t)) app.$(t).textContent = text;
            if (app.$(b)) app.$(b).dataset.state = kind;
        }
        const next = app.$('overview-next-sync');
        if (next) next.textContent = target() ? scheduleText({ schedule: cfg().dailySchedule, now: Date.now(), connected: !!connection()?.isConnected(), online: navigator.onLine, format: app.localDateTime }) : '連線試算表後，開頁期間每日台北 07:00／16:00';
        if (modal.el.classList.contains('visible')) renderModal();
        renderBanner();
    };
    /**
     * v6.3 總覽上方的雲端提示：登入後還沒有 Google 試算表授權時出現，按一下就連線並自動找回班級。
     * 瀏覽器只允許在使用者點擊時開 Google 授權視窗，所以這一步必須是老師按的；之後的尋找、載入全部自動。
     * 老師按「只用這台電腦」或「中斷同步」後不再出現（存在這個帳號自己的資料庫）。
     */
    const renderBanner = () => {
        const el = app.$('cloud-banner');
        if (!el) return;
        const c = cfg();
        const show = !!auth && !stopped && !onHost() && !c.autoOff && !auth.isConnected() && status.kind !== 'syncing';
        if (auth || stopped) el.dataset.ready = '1';   // 已經依這個帳號的設定決定過要不要顯示（測試用來等待，不是狀態）
        el.hidden = !show;
        if (!show) { fill(el); return; }
        fill(el,
            h('span', { class: 'cloud-banner-text', text: c.spreadsheetId ? '☁️ 連線 Google 雲端，把這台電腦的修改同步到你的試算表。' : '☁️ 在其他電腦用過雲端同步？按一下，自動從你的 Google 雲端載入已建立的班級。' }),
            h('button', { class: 'btn btn-primary', id: 'cloud-restore', text: c.spreadsheetId ? '連線雲端' : '從 Google 雲端載入班級', onclick: () => restore() }),
            c.spreadsheetId ? null : h('button', { class: 'btn btn-secondary', id: 'cloud-local-only', text: '只用這台電腦', onclick: async () => { await saveCfg({ autoOff: true }); renderBanner(); app.notify('好的，資料只存在這台電腦。之後可以在右上角「僅存本機」開啟雲端同步。', 5000); } }));
    };
    const refreshIdle = async () => {
        const c = cfg();
        const pend = engine ? await engine.pending() : 0;
        status.pending = pend;
        const conflicts = (S.meta.syncConflicts || []).length;
        const revisionIssues = scoreRevisionView(S.events).issues;
        if (revisionIssues.length) return setStatus('warn', `分數更正鏈需處理 ${revisionIssues.length} 筆（查看同步詳情）`);
        if (!target()) return setStatus('local', '僅存本機');
        if (!navigator.locks) return setStatus('warn', '瀏覽器不支援跨分頁同步鎖，請更新瀏覽器後同步');
        if (conflicts) return setStatus('warn', `⚠ 同步衝突 ${conflicts} 筆`);
        if (!connection()?.isConnected()) return setStatus('warn', pend ? `需要重新${onHost() ? '登入主機' : '連線'}（${pend} 筆待同步）` : `需要重新${onHost() ? '登入主機' : '連線 Google'}`);
        if (!navigator.onLine) return setStatus('pending', `離線中（${pend} 筆待同步）`);
        if (c.lastError) return setStatus('error', c.lastError.message);
        if (c.lastStats?.badRows || c.lastStats?.raced) return setStatus('warn', '同步尚未完成：有無法讀取或並發變更，請查看詳情');
        if (pend) return setStatus('pending', `${pend} 筆待同步`);
        const versions = versionStatus();
        setStatus(versions.blocked.length ? 'warn' : 'ok', (c.lastSyncAt ? `已同步 ${app.localDateTime(c.lastSyncAt).slice(11)}` : '已連線') + (versions.attention ? `；學生發布暫停，${versions.attention}` : ''));
    };

    // ------------------------------------------------------------ 同步執行與排程
    const buildEngine = () => {
        const c = cfg();
        const where = target();
        if (!where || stopped || (!onHost() && !auth)) { engine = null; return; }
        const remote = onHost() ? host.adapter(hashCache) : createSheetsAdapter({ spreadsheetId: c.spreadsheetId, getToken: () => auth.getToken() });
        const scopedLocal = { ...(onHost() ? host.nameless : local), observeDeviceVersions: async rows => {
            if (target() === where) await saveCfg({ versionGate: observeDeviceVersions(cfg().versionGate, rows, where) });
        } };
        engine = createSyncEngine({ local: scopedLocal, remote, deviceId: app.deviceId(), tables: SYNC_TABLES, hashCache });
    };
    const runUnlocked = async ({ resolutions = [], manual = false, daily = false } = {}) => {
        if (stopped) return null;
        resolutions.forEach(r => queuedResolutions.set(r.key, r));
        if (!engine) { if (manual) openModal(); return null; }
        if (running) { again = true; return null; }
        if (!connection()?.isConnected()) { await refreshIdle(); if (manual) openModal(); return null; }
        if (!navigator.onLine) { await refreshIdle(); return null; }
        running = true; clearTimeout(timer);
        setStatus('syncing', '同步中…');
        const taken = [...queuedResolutions.values()];
        queuedResolutions.clear();
        const due = scheduledSlots(cfg().dailySchedule, Date.now());
        try {
            await app.setMeta('lastSyncAt', Date.now());
            const r = await engine.sync({ resolutions: taken });
            attempt = 0;
            const clean = !r.conflicts && !r.raced && !r.badRows;
            const dailySchedule = clean ? { ...completeScheduledSlots(cfg().dailySchedule, due, r, Date.now()), retryAt: null, retryAttempt: 0, retryReason: null } : deferScheduledSync(cfg().dailySchedule, r, Date.now());
            await saveCfg({ ...(clean ? { lastSyncAt: Date.now() } : {}), lastError: null, lastStats: r, decisions: [...(cfg().decisions || []), ...(r.decisions || [])].slice(-30), dailySchedule });
            if (r.pulled) await app.onRemoteChange();
            if (manual) app.notify(`同步完成：上傳 ${r.pushed}、下載 ${r.pulled}${r.conflicts ? `、衝突 ${r.conflicts}` : ''}${r.raced ? `、${r.raced} 筆稍後重試` : ''}`, 3500);
            if (r.badRows || r.duplicates) app.notify(onHost() ? `主機上有 ${r.badRows} 筆無法讀取，已略過，請聯絡管理者` : `試算表中有 ${r.badRows} 列無法讀取、${r.duplicates} 列重複，已略過（請勿手動修改 A–G 欄）`, 6000);
            if (r.raced && !daily) schedule(3000);
            else if (clean) host.runCopy().catch(() => {});      // 試算表完整同步後，主機副本才跟著更新（沒有開啟時什麼都不做）
            return r;
        } catch (err) {
            taken.forEach(r => { if (!queuedResolutions.has(r.key)) queuedResolutions.set(r.key, r); });   // 失敗就放回去，下次再套用
            const e = asSyncError(err);
            await saveCfg({ lastError: { kind: e.kind, message: e.message, at: Date.now() }, dailySchedule: deferScheduledSync(cfg().dailySchedule, {}, Date.now()) });
            if (e.kind === 'auth') connection()?.invalidate();
            if (e.retryable && !daily) { const wait = backoffMs(attempt++); timer = setTimeout(() => runSync(), wait); setStatus('pending', `${e.message}（${Math.round(wait / 1000)} 秒後重試）`); }
            else setStatus('error', e.message);
            if (manual) app.notify(e.message, 5000);
            return null;
        } finally {
            running = false;
            if (!timer || attempt === 0) await refreshIdle().catch(() => {});
            if (again) { again = false; schedule(500); }
        }
    };
    const runSync = async (options = {}) => {
        if (stopped) return null;
        (options.resolutions || []).forEach(r => queuedResolutions.set(r.key, r));
        if (running || lockPending) { if (!options.daily) again = true; return null; }
        if (!target()) { if (options.manual) openModal(); return null; }
        const execute = async () => {
            if (stopped) return null;
            await app.reloadLocal?.();
            await loadSyncState();
            buildEngine();
            if (!cfg().dailySchedule) await saveCfg({ dailySchedule: { startedAt: Date.now(), completedThrough: 0 } });
            if (options.daily && !scheduledRetryReady(cfg().dailySchedule, Date.now())) { await refreshIdle(); return null; }
            if (options.daily && !scheduledSlots(cfg().dailySchedule, Date.now()).length) return null;
            return runUnlocked(options);
        };
        lockPending = true;
        try {
            if (!navigator.locks) {
                setStatus('warn', '瀏覽器不支援跨分頁同步鎖，請更新瀏覽器後同步');
                return null;
            }
            const sheet = target();
            return await navigator.locks.request(`fhes-sync|${app.accountTag?.() || identity?.sub}|${sheet}`, { ifAvailable: true }, async lock => {
                if (!lock) { if (!options.daily) schedule(2000); return null; }
                return execute();
            });
        } finally { lockPending = false; }
    };
    const schedule = (delay = 4000) => {
        if (stopped) return;
        if (!target()) { refreshIdle(); return; }
        clearTimeout(timer);
        timer = setTimeout(() => runSync(), delay);
        refreshIdle();
    };
    window.addEventListener('online', () => schedule(500));
    window.addEventListener('offline', () => refreshIdle());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(1500); });
    const checkDaily = async () => {
        if (stopped || !target()) return;
        // Refresh receipts written by another tab before deciding whether a slot is still due.
        const saved = await app.readMeta?.('sync');
        if (saved) S.meta.sync = saved;
        await refreshIdle();
        if (scheduledSlots(cfg().dailySchedule, Date.now()).length && scheduledRetryReady(cfg().dailySchedule, Date.now()) && connection()?.isConnected() && navigator.onLine) await runSync({ daily: true });
    };

    // ------------------------------------------------------------ 連線與試算表
    const connect = async () => {
        if (!auth) { alert('請先登入 Google 帳號。'); return; }
        try {
            setStatus('syncing', '等待 Google 授權…');
            await auth.connect({ prompt: cfg().consented ? '' : 'consent' });
            await saveCfg({ consented: true, autoOff: false });
            buildEngine();
            app.notify('已連接 Google 試算表授權');
            if (cfg().spreadsheetId) await runSync({ manual: true });
        } catch (err) { const e = asSyncError(err); await saveCfg({ lastError: { kind: e.kind, message: e.message, at: Date.now() } }); setStatus('error', e.message); alert(e.message); }
        renderModal(); refreshIdle();
    };
    const blockedByHost = () => { if (onHost()) { alert('目前以主機同步。試算表和主機不可以同時當正本，請先在「自己的主機」按「停止使用主機」。'); return true; } return false; };
    /** 改用某一份試算表：先確認目前帳號能存取（不能就拒絕、什麼都不寫），再完整同步一次 */
    const adopt = async (id) => {
        if (blockedByHost()) return false;
        try { await createSheetsAdapter({ spreadsheetId: id, getToken: () => auth.getToken() }).probe(); }
        catch (err) { const e = asSyncError(err); const msg = ['permission', 'notfound'].includes(e.kind) ? '目前登入的 Google 帳號無法存取這份試算表（找不到或沒有權限），已拒絕。請確認網址，或用建立它的帳號登入。' : e.message; setStatus('error', msg); alert(msg); renderModal(); return false; }
        await saveCfg({ spreadsheetId: id, autoOff: false, dailySchedule: { startedAt: Date.now(), completedThrough: 0 } });
        candidates = null;
        syncState.clear(); await app.dbWrite({}, {}, ['syncState']);
        buildEngine();
        const r = auth?.isConnected() ? await runSync({ manual: true }) : null;
        renderModal();
        return !!r;
    };
    const liveClasses = () => (S.classes || []).filter(c => !c.deleted).length;
    /**
     * v6.3「從 Google 雲端載入班級」：一次點擊完成 授權 → 在雲端找這個 App 建立的試算表 → 載入。
     * 只找到一份就直接使用；找到好幾份讓老師選；一份都沒有就說明要先在原本的電腦建立。
     */
    const restore = async () => {
        if (blockedByHost()) return;
        if (!auth) { alert('請先登入 Google 帳號。'); return; }
        try {
            if (!auth.isConnected()) { setStatus('syncing', '等待 Google 授權…'); await auth.connect({ prompt: '' }); }
            await saveCfg({ consented: true, autoOff: false });
            buildEngine();
            if (cfg().spreadsheetId) { await runSync({ manual: true }); return; }
            setStatus('syncing', '在 Google 雲端尋找你的班級資料…');
            const found = await findAppSpreadsheets({ getToken: () => auth.getToken() });
            if (found.length === 1) {
                const before = liveClasses();
                if (await adopt(found[0].id)) app.notify(`已從 Google 雲端載入班級（現在共有 ${liveClasses()} 個班級${before ? `，其中 ${before} 個原本就在這台電腦` : ''}）`, 6000);
            } else if (found.length > 1) {
                candidates = found;
                openModal();
            } else {
                candidates = [];
                app.notify('你的 Google 雲端還沒有這個 App 的試算表。第一次使用請在「雲端同步」按「建立新的試算表」。', 7000);
                openModal();
            }
        } catch (err) {
            const e = asSyncError(err);
            await saveCfg({ lastError: { kind: e.kind, message: e.message, at: Date.now() } });
            setStatus('error', e.message); alert(e.message);
        }
        renderModal(); await refreshIdle();
    };
    /** 設定視窗裡的「在 Google 雲端尋找」：已授權但這台電腦還沒指定試算表時使用 */
    const findSheets = async () => {
        if (!auth?.isConnected()) { await restore(); return; }
        try { candidates = await findAppSpreadsheets({ getToken: () => auth.getToken() }); }
        catch (err) { const e = asSyncError(err); setStatus('error', e.message); alert(e.message); }
        renderModal();
    };
    const createSheet = async () => {
        if (blockedByHost()) return;
        if (!auth?.isConnected()) { alert('請先連接 Google 帳號。'); return; }
        try {
            setStatus('syncing', '建立試算表…');
            const id = await createSpreadsheet({ title: `芽芽園 SproutPark 雲端紀錄（${app.localDateTime(Date.now()).slice(0, 10)}）`, getToken: () => auth.getToken() });
            await saveCfg({ spreadsheetId: id, autoOff: false, lastSyncAt: null, lastError: null, dailySchedule: { startedAt: Date.now(), completedThrough: 0 } });
            candidates = null;
            syncState.clear(); await app.dbWrite({}, {}, ['syncState']);
            buildEngine();
            await runSync({ manual: true });
        } catch (err) { const e = asSyncError(err); setStatus('error', e.message); alert(e.message); }
        renderModal();
    };
    const useSheet = async () => {
        const id = parseSpreadsheetId(app.$('sync-sheet-id')?.value);
        if (!id) { alert('請貼上 Google 試算表的網址或 ID。'); return; }
        if (!auth?.isConnected()) { alert('請先按「連接 Google 試算表授權」。'); return; }
        if (cfg().spreadsheetId && cfg().spreadsheetId !== id && !confirm('改用另一份試算表？\n本機資料不會刪除，會與新試算表合併；有不同的地方會列為衝突讓你決定。')) return;
        // 先確認目前帳號真的能存取這份試算表；沒有權限就拒絕，不改用其他試算表、也不寫入任何東西
        await adopt(id);
    };
    const disconnect = async () => {
        if (!confirm('中斷雲端同步？\n本機資料與 Google 試算表的內容都會保留，只是不再同步。')) return;
        clearTimeout(timer);
        await auth?.disconnect().catch(() => {});
        auth = null; engine = null;
        // 老師自己中斷：登入後不再出現「從 Google 雲端載入」提示（要再用時從設定視窗重新連線）
        await saveCfg({ spreadsheetId: null, host: null, lastSyncAt: null, lastError: null, dailySchedule: null, autoOff: true });
        candidates = null;
        syncState.clear(); await app.dbWrite({}, {}, ['syncState']);
        await app.setMeta('syncConflicts', []);
        renderModal(); refreshIdle();
    };
    const resolve = async (key, use) => {
        const cf = (S.meta.syncConflicts || []).find(c => c.key === key);
        if (!cf || !confirm(`確認保留${use === 'local' ? '這台電腦' : '雲端'}的整筆版本？\n另一邊不同欄位的內容將被取代：\n${preview(use === 'local' ? cf.remote : cf.local, use === 'local' ? cf.local : cf.remote)}\n若資料再次變更，會停止並要求重新比較。`)) return;
        const r = await runSync({ resolutions: [{ key, use, localHash: cf.local == null ? null : entityHash(cf.local), remoteHash: cf.remote == null ? null : entityHash(cf.remote), remoteRev: cf.remoteRev }], manual: true });
        if (r && !r.conflicts && !r.raced) app.notify(use === 'local' ? '已用本機版本更新雲端' : '已改用雲端版本');
        renderModal();
    };
    const resolveRevisions = async (plan, btn) => {
        if (btn.disabled) return;
        const details = plan.issues.map(i => `${i.id} ← ${i.sourceId}：目前可驗證來源 ${i.verified ?? '缺少'} 分；來源列現值 ${i.actual ?? '缺少'} 分；失配更正主張 ${i.expected} → ${i.to} 分（差額不計入）`).join('\n');
        if (!confirm(`以目前可驗證版本為準，將失配的後續更正標記已處理？\n${details}\n\n保留所有原事件、時間與原因；只新增處理記號，可同步。後來新增或變更的疑義仍需重新核對。`)) return;
        btn.disabled = true;
        try {
            await app.resolveRevisions(plan);
            await app.onRemoteChange();
            schedule(500); await refreshIdle(); renderModal();
            app.notify('已保留目前可驗證版本，失配後續標記已處理；原事件完整保留。');
        } catch (err) { alert(err.message); btn.disabled = false; }
    };
    const revisionSection = () => {
        const issues = scoreRevisionView(S.events).issues;
        if (!issues.length) return null;
        return h('section', { id: 'sync-revision-issues', role: 'alert' }, h('h3', { text: '分數更正鏈需處理' }), h('p', { text: '失配後續暫不計入分數／XP，所有原事件保留。只暫停受影響對象計分／結算，其他學生與小隊可繼續；本班發布待處理完才開放。請先備份，再核對下列兩邊數值。' }), [...new Set(issues.map(i => i.classId))].map(classId => {
            const plan = planRevisionResolution(S.events, classId);
            const btn = h('button', { class: 'btn btn-secondary', dataset: { resolveRevisions: classId }, text: '以目前可驗證版本為準，將失配的後續更正標記已處理', onclick: () => resolveRevisions(plan, btn) });
            return h('div', {}, h('h4', { text: S.classes.find(c => c.id === classId)?.name || classId }), h('ul', {}, plan.issues.map(i => h('li', { text: `班級 ${i.classId}／對象 ${i.targetId}：${i.id} ← ${i.sourceId}；目前可驗證來源 ${i.verified ?? '缺少'} 分；改前 ${i.expected}，來源現值 ${i.actual}；失配更正欲改成 ${i.to}；${i.reason}` }))), btn);
        }));
    };

    const receiptText = r => `名稱：${r.name || '未知'}；版本：${r.appVersion || '未知'}；列版本：${r.rev}；寫入裝置：${r.sourceDevice || '未知'}；寫入時間：${r.at || '未知'}；最後同步時間：${r.lastSyncAt ? app.localDateTime(r.lastSyncAt) : '未知'}；刪除：${r.deleted ? '是' : '否'}`;
    const retireDevice = async (id, contradictory = false) => {
        try {
            const plan = (contradictory ? planContradictionRetirement : planDeviceRetirement)(cfg().versionGate, target(), id, Object.values(S.meta.syncPeers || {})), r = plan.receipt;
            if (!confirm(`${contradictory ? '請檢查試算表是否被手動改過。已核對以下矛盾，並確認這台裝置已遺失或停用？\n' + plan.evidence.map(receiptText).join('\n') : '這台舊裝置已停用？'}\n名稱：${r.name || '未知'}\nID：${id}\n最後版本：${r.appVersion || '未知'}\n列版本：${r.rev || '未知'}\n最後同步時間：${r.lastSyncAt ? app.localDateTime(r.lastSyncAt) : '未知'}\n\n請先備份並核對，確認已遺失或停止使用，不再以舊程式同步。原裝置列與歷史保留；這只確認當下收據及矛盾證據，新矛盾或之後舊版回流寫入較新列會重新封鎖。`)) return;
            await app.retireDevice(plan);
            schedule(500); await refreshIdle(); renderModal();
            app.notify('已記錄這台舊裝置停用；同步後其他新版裝置也會收到。');
        } catch (err) { alert(err.message); }
    };
    const versionSection = () => {
        const v = versionStatus();
        return h('section', { id: 'sync-version-gate' }, h('h4', { text: '老師裝置版本與發布限制' }), h('p', { role: 'status', text: v.message }),
            h('details', { id: 'sync-version-details' }, h('summary', { text: '查看裝置與停用紀錄' }), h('p', { text: v.details }),
                h('p', { text: '已不再使用的裝置可明確確認停用。最後同步時間是該裝置回報，不保證整批成功；未知資料顯示未知。舊程式及未被觀察到的發布無法攔截。' }),
                ...v.devices.map(d => h('div', {}, h('p', { text: `名稱：${d.name || '未知'}；ID：${d.id}；最後版本：${d.appVersion || '未知'}；列版本：${d.rev || '未知'}；最後同步時間：${d.lastSyncAt ? app.localDateTime(d.lastSyncAt) : '未知'}；寫入裝置：${d.sourceDevice || '未知'}${v.retired.includes(d) ? '；這張收據已確認停用' : ''}` }),
                    d.ambiguous ? h('ul', {}, contradictionEvidence(d).map(r => h('li', { text: receiptText(r) }))) : null,
                    v.blocked.includes(d) ? h('button', { class: 'btn btn-secondary', dataset: { retireDevice: d.id }, text: d.ambiguous ? '已核對矛盾，確認這台裝置已停用' : '這台舊裝置已停用', onclick: () => retireDevice(d.id, d.ambiguous) }) : null)),
                ...v.retirements.map(e => h('p', { class: 'muted', text: `停用確認：${e.retirement.deviceId}／列版本 ${e.retirement.receipt.rev}；${app.localDateTime(e.retirement.at)}，確認裝置 ${e.retirement.byDevice}（僅適用該張收據${e.retirement.evidence ? '及已核對矛盾' : ''}）` }))));
    };

    // ------------------------------------------------------------ 設定視窗
    const modal = makeModal('sync-modal', { wide: true, label: '雲端同步設定' });
    const openModal = () => { renderModal(); modal.open(); };
    const renderModal = () => {
        const c = cfg();
        const connected = !!auth?.isConnected();
        const conflicts = S.meta.syncConflicts || [];
        const legacy = (() => { try { return !!localStorage.getItem(LEGACY_FB_KEY); } catch { return false; } })();
        const sheetUrl = c.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${c.spreadsheetId}/edit` : null;
        const main = onHost(); const linked = !!connection()?.isConnected();
        const sheets = [
            h('p', { class: 'setup-note', text: '不設定也能使用，資料存在這台電腦。設定後，資料會同步到「你自己的」Google 試算表，可在多台電腦使用。請先確認符合學校的個人資料規定；試算表預設不分享給任何人。' }),
            legacy ? h('p', { class: 'hw-banner teacher', text: '偵測到舊版 Firebase 設定：v6 已不再連線 Firebase，舊雲端資料不會被讀取或刪除。若需要舊雲端資料，請用 v5.1 版「匯出備份」後，在這裡「載入備份」。' }) : null,
            h('h3', { class: 'hw-sec', text: '1. Google 試算表授權' }),
            h('p', { id: 'sync-account', text: `授權帳號必須是目前登入的帳號：${identity?.email || identity?.name || '（未登入）'}。Google 視窗若選了其他帳號，系統會拒絕。` }),
            h('div', { class: 'modal-actions wrap' },
                h('button', { class: 'btn btn-primary', id: 'sync-connect', text: connected ? '✅ 已授權（重新授權）' : (c.consented ? '🔄 重新連線 Google' : '🔐 連接 Google 試算表授權'), onclick: connect }),
                c.spreadsheetId || connected ? h('button', { class: 'btn btn-danger', id: 'sync-disconnect', text: '中斷同步', onclick: disconnect }) : null),
            h('h3', { class: 'hw-sec', text: '2. 試算表' }),
            c.spreadsheetId ? h('p', {}, '目前：', h('a', { href: sheetUrl, target: '_blank', rel: 'noopener', id: 'sync-sheet-link', text: '開啟 Google 試算表 ↗' }), h('span', { class: 'muted', text: `（${c.spreadsheetId.slice(0, 8)}…）` })) : h('p', { class: 'muted', text: '尚未指定。第一台電腦請按「建立新的試算表」；其他電腦按「在 Google 雲端尋找」就會自動找到（也可以貼上網址）。' }),
            !c.spreadsheetId && candidates?.length ? h('div', { class: 'sync-found', id: 'sync-found' },
                h('p', { text: `在你的 Google 雲端找到 ${candidates.length} 份這個 App 建立的試算表，請選要使用哪一份（通常是最近修改的那一份）：` }),
                h('ul', {}, candidates.map(f => h('li', { dataset: { id: f.id } },
                    h('span', { text: `${f.name}${f.modifiedTime ? `（最後修改 ${app.localDateTime(f.modifiedTime).slice(0, 16)}）` : ''}` }),
                    h('button', { class: 'btn btn-secondary', dataset: { pick: f.id }, text: '使用這份', onclick: () => adopt(f.id) }))))) : null,
            !c.spreadsheetId && candidates && !candidates.length ? h('p', { class: 'muted', id: 'sync-found-none', text: '你的 Google 雲端還沒有這個 App 的試算表。' }) : null,
            h('div', { class: 'modal-actions wrap' },
                c.spreadsheetId ? null : h('button', { class: 'btn btn-primary', id: 'sync-find', text: '🔎 在 Google 雲端尋找', onclick: findSheets }),
                h('button', { class: 'btn btn-success', id: 'sync-create', disabled: connected ? null : true, text: '＋ 建立新的試算表', onclick: createSheet }),
                h('input', { id: 'sync-sheet-id', type: 'text', placeholder: '或貼上試算表網址／ID', style: 'flex:2 1 220px' }),
                h('button', { class: 'btn btn-secondary', id: 'sync-use', text: '使用這份', onclick: useSheet })),
        ];
        fill(modal.card,
            h('h2', { text: main ? '☁️ 雲端同步（自己的主機）' : '☁️ 雲端同步（Google 帳號＋Google 試算表）' }),
            main ? null : sheets,
            host.section(),
            h('h3', { class: 'hw-sec', text: main ? '狀態' : '3. 狀態' }),
            h('h4', { text: `${main ? '主機同步' : '試算表副本'} · 台北每日 07:00／16:00` }),
            h('ul', { class: 'sync-status' },
                h('li', { text: `狀態：${status.text}` }),
                h('li', { text: `待同步：${status.pending} 筆（存在本機，不會遺失）` }),
                h('li', { text: `上次同步：${c.lastSyncAt ? app.localDateTime(c.lastSyncAt) : '—'}` }),
                h('li', { id: 'sync-next-slot', text: scheduleText({ schedule: c.dailySchedule, now: Date.now(), connected: linked, online: navigator.onLine, format: app.localDateTime }) }),
                h('li', { id: 'sync-due-slots', text: `待補時段：${scheduledSlots(c.dailySchedule, Date.now()).map(app.localDateTime).join('、') || '無'}（頁面開著、網路和授權可用時執行）` }),
                main ? null : h('li', { text: `Google 授權：${connected ? `有效至 ${app.localDateTime(auth.expiresAt())}` : '需重新連線；未授權不會執行同步'}` }),
                c.dailySchedule?.lastCompletedAt ? h('li', { id: 'sync-slot-receipt', text: `時段收據：${(c.dailySchedule.lastSlots || []).map(app.localDateTime).join('、')}，完成 ${app.localDateTime(c.dailySchedule.lastCompletedAt)}` }) : null,
                c.lastError ? h('li', { class: 'warn', text: `上次錯誤：${c.lastError.message}（${app.localDateTime(c.lastError.at)}）` }) : null,
                c.lastStats ? h('li', { class: 'muted', text: `上次結果：上傳 ${c.lastStats.pushed}、下載 ${c.lastStats.pulled}、衝突 ${c.lastStats.conflicts}` }) : null),
            h('section', { id: 'sync-student-channel' }, h('h4', { text: '學生系統發布 · 獨立管道' }), h('p', { text: app.studentStatus?.() || '請從班級的「學生系統」查看發布版本；試算表同步不會自動發布。' })),
            versionSection(),
            revisionSection(),
            h('details', {}, h('summary', { text: '裝置與主要電腦' }),
                h('p', { text: `這台：${S.meta.deviceName || '尚未命名'}（${app.deviceId()}）。主要電腦：${S.meta.primaryDevice ? `${S.meta.primaryDevice.name}，指派 ${app.localDateTime(S.meta.primaryDevice.assignedAt)}` : '尚未指派；有疑義時由老師比較並確認'}` }),
                h('label', {}, '這台電腦名稱 ', h('input', { id: 'sync-device-name', maxlength: 40, value: S.meta.deviceName || '' })),
                h('button', { class: 'btn btn-secondary', text: '儲存名稱', onclick: async () => { const value = modal.card.querySelector('#sync-device-name').value.trim(); await app.setMeta('deviceName', value); schedule(); renderModal(); } }),
                h('button', { class: 'btn btn-secondary', id: 'sync-assign-primary', text: '指定這台為主要電腦', onclick: async () => {
                    if (!S.meta.deviceName) { alert('請先儲存可辨識的電腦名稱。'); return; }
                    if (!confirm(`指定「${S.meta.deviceName}」為主要電腦？設定成功同步後才可信；兩端都改或沒有共同基準時仍需老師選擇。`)) return;
                    await app.setMeta('primaryDevice', { id: app.deviceId(), name: S.meta.deviceName, assignedAt: Date.now() }); schedule(); renderModal();
                } })),
            c.decisions?.length ? h('details', { id: 'sync-decisions' }, h('summary', { text: '已完成的版本採用收據（保留最近 30 筆）' }), c.decisions.map(d => h('section', {}, h('b', { text: `${d.use === 'local' ? '這台電腦' : '雲端'} · ${d.source?.name || d.source?.id}（${d.source?.id || '未知裝置'}）· ${app.localDateTime(d.at)} · ${d.reason}` }), h('pre', { text: d.before && d.after ? diffKeys(d.before, d.after).map(k => `${fieldLabel(k)}：${readable(d.before[k])} → ${readable(d.after[k])}`).join('\n') : preview(d.after, d.before) })))) : null,
            h('div', { class: 'modal-actions wrap' }, h('button', { class: 'btn btn-primary', id: 'sync-now', disabled: engine && linked ? null : true, text: '🔄 立即同步', onclick: () => runSync({ manual: true }) })),
            conflicts.length ? h('h3', { class: 'hw-sec warn', text: `⚠ 衝突 ${conflicts.length} 筆：兩台裝置改了同一筆資料，請選擇要保留哪一個` }) : null,
            conflicts.length ? h('div', { class: 'sync-conflicts' }, conflicts.map(cf => h('div', { class: 'sync-conflict', dataset: { key: cf.key } },
                h('strong', { text: `${TABLE_LABEL[cf.table] || cf.table}：${summary(cf.local || cf.remote)}` }),
                h('span', { class: 'muted', text: `不同的欄位：${diffKeys(cf.local, cf.remote).map(fieldLabel).join('、')}。整筆選擇，不會逐欄合併。` }),
                h('div', { class: 'sync-cmp' },
                    h('div', {}, h('b', { text: '共同基準' }), h('pre', { text: cf.base === undefined ? '舊同步尚無欄位快照；無法推定共同值' : cf.base == null ? '（已刪除）' : diffKeys(cf.local, cf.remote).filter(k => !k.startsWith('（')).map(k => `${fieldLabel(k)}：${readable(cf.base[k])}`).join('\n') })),
                    h('div', {}, h('b', { text: `這台：${S.meta.deviceName || '未命名裝置'} · ${app.localDateTime(cf.local?.updatedAt || cf.local?.ts || cf.detectedAt)}` }), h('pre', { text: preview(cf.local, cf.remote) })),
                    h('div', {}, h('b', { text: `雲端：${S.meta.syncPeers?.[cf.remoteDevice]?.name || cf.remoteDevice || '未知裝置'} · ${app.localDateTime(cf.remoteUpdatedAt)}` }), h('pre', { text: preview(cf.remote, cf.local) }))),
                h('div', { class: 'modal-actions wrap' },
                    h('button', { class: 'btn btn-secondary', dataset: { use: 'local' }, text: '用這台電腦的', onclick: () => resolve(cf.key, 'local') }),
                    h('button', { class: 'btn btn-secondary', dataset: { use: 'remote' }, text: '用雲端的', onclick: () => resolve(cf.key, 'remote') }))))) : null,
            h('details', { class: 'hw-hist' }, h('summary', { text: '同步怎麼運作？' }),
                h('ul', {}, ['每次修改先存在這台電腦，再自動同步（離線也能用）。', '只會新增或更新有變動的那幾列，不會整張表覆蓋。', '兩台電腦改到同一筆資料時，不會自動蓋掉，會在這裡讓你選。',
                    ...(main ? ['主機的登入最長 8 小時，過期或主機重新啟動後請按「登入主機」；這段時間的修改都會保留。', '主機沒有學生姓名。換電腦時先顯示「N號」，在學生名單匯入一次就會補上。', '斷網時不要重新整理網頁：重新整理需要連線才能登入。']
                        : ['Google 授權約 1 小時過期，過期時請按「重新連線」；這段時間的修改都會保留。', '請不要手動修改試算表的 A–G 欄（同步用）；H 欄之後是給你閱讀的。'])].map(t => h('li', { text: t })))),
            h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-secondary', text: '關閉', onclick: () => modal.close() })));
    };
    const summary = (e) => !e ? '（已刪除）' : e.name ? `${e.seat ? `${e.seat}號 ` : ''}${e.name}` : e.seat ? `${e.seat}號` : e.reason ? `${e.date || ''} ${e.reason}` : e.title || e.id;
    const labels = { name: '名稱', groupCount: '小隊數', penaltyReasons: '愛心提醒原因', clearReasons: '愛心消除原因', redeemItems: '兌換清單', scoreReasons: '加扣分原因', sessionTimes: '記錄時段', hwTypes: '作業類型', hwReward: '作業獎勵', hwAutoHeart: '作業逾期提醒', collection: '圖鑑設定', groupWorlds: '小隊主題', collectionTags: '收藏標籤', studentSystem: '學生系統設定', updatedAt: '修改時間', createdAt: '建立時間', deleted: '刪除標記', seat: '座號', group: '小隊', removed: '移除標記', delta: '分數增減', reason: '原因', status: '確認狀態', undone: '已復原標記', revoked: '已撤銷標記', ts: '記錄時間', date: '記錄日期', confirmedAt: '確認時間', confirmedDate: '確認日期', redeem: '兌換標記', reviewNote: '審核備註', value: '設定內容', primaryDevice: '主要電腦', id: '識別碼', classId: '班級識別碼', targetId: '對象識別碼', targetType: '對象類型', kind: '紀錄類別', cost: '所需分數', correction: '更正軌跡', correctionOf: '更正來源', undoOf: '復原來源', batchId: '批次', xpv: 'XP版本', xpGroup: 'XP所屬小隊', recordedBy: '記錄人', session: '時段', assignedAt: '指派時間', from: '修改前', to: '修改後', at: '操作時間' };
    const fieldLabel = k => labels[k] || `其他欄位（${k}）`;
    const readable = value => {
        if (value == null) return '未設定';
        if (value === true) return '是'; if (value === false) return '否';
        if (Array.isArray(value)) return value.map(readable).join('、');
        if (typeof value === 'object') return Object.entries(value).map(([k, v]) => `${fieldLabel(k)}：${readable(v)}`).join('；');
        return String(value);
    };
    const preview = (a, b) => { if (!a) return '（已刪除）'; const keys = diffKeys(a, b).filter(k => !k.startsWith('（')); return keys.map(k => `${fieldLabel(k)}：${/At$|^ts$/.test(k) && Number(a[k]) ? app.localDateTime(a[k]) : readable(a[k])}`).join('\n') || '（相同）'; };

    app.$('db-status-badge')?.addEventListener('click', openModal);
    app.$('class-sync-badge')?.addEventListener('click', openModal);
    app.$('reload-cloud-btn')?.addEventListener('click', () => runSync({ manual: true }));

    return {
        /** 登入後呼叫：試算表授權綁定登入帳號（sub）；設定與同步狀態都在這個帳號自己的資料庫裡 */
        async init({ identity: id, clientId: cid, signIn: si = null, hostHandoff = null }) {
            identity = id; clientId = cid; signIn = si;
            await host.open(app.accountTag?.());
            await loadSyncState();
            auth = createGoogleAuth({ clientId, expectedSub: identity.sub, loginHint: identity.email });
            buildEngine();
            if (target() && !cfg().dailySchedule) await saveCfg({ dailySchedule: { startedAt: Date.now(), completedThrough: 0 } });
            await refreshIdle();
            renderBanner();
            cadence = setInterval(() => checkDaily().catch(() => {}), 30_000);
            // 只有老師已經開始用主機，才會把登入憑證送到主機
            if (host.mode() && hostHandoff?.verifier) host.connect(hostHandoff).then(ok => { if (ok && onHost()) return runSync(); }).catch(() => {});
        },
        /** 登出／切換帳號：停止排程、撤銷記憶體中的 token、不再送出任何資料 */
        async stop() {
            stopped = true; clearTimeout(timer); clearInterval(cadence); queuedResolutions.clear();
            const a = auth; auth = null; engine = null; hashCache.clear();
            renderBanner();
            await Promise.all([a?.disconnect().catch(() => {}), host.stop().catch(() => {})]);
        },
        /** 待同步筆數；尚未指定試算表（只存本機）時回傳 null：不是「待同步」，而是根本沒有雲端（BUG-012） */
        pendingCount: async () => !target() ? null : (engine || createSyncEngine({ local: onHost() ? host.nameless : local, remote: null, deviceId: app.deviceId(), tables: SYNC_TABLES, hashCache })).pending(),
        versionStatus,
        async assertCompatibleForPublish() {
            const latest = await app.readVersionMeta?.();
            const saved = latest ? latest.sync : await app.readMeta?.('sync');
            if (saved) S.meta.sync = saved;
            if (latest) S.meta.syncPeers = latest.peers;
            return assertDeviceVersions(cfg().versionGate, target(), Object.values(S.meta.syncPeers || {}));
        },
        schedule, runSync, openModal, restore, status: () => status,
    };
};
