// 雲端同步 UI：Google 帳號連線、試算表建立／指定、狀態、排程與重試、衝突處理。
// 取代 v5 的 Firebase 設定畫面。舊的 Firebase 遠端資料不會被讀取、修改或刪除。
import { h, makeModal, fill } from './dom.js';
import { entityHash } from '../core/ids.js';
import { createSyncEngine, backoffMs, asSyncError, diffKeys } from '../sync/engine.js';
import { createSheetsAdapter, createSpreadsheet, parseSpreadsheetId, findAppSpreadsheets } from '../sync/sheets-adapter.js';
import { createGoogleAuth } from '../sync/google-auth.js';
import { SYNC_TABLES } from '../sync/schema.js';

const TABLE_LABEL = { classes: '班級', students: '學生', events: '加扣分紀錄', dailySnapshots: '每日結算', hwAssignments: '作業', hwEvents: '作業紀錄', xpEvents: 'XP', specialItems: '特殊收藏', grants: '收藏', settings: '設定', syncMeta: '裝置' };
const LEGACY_FB_KEY = 'classroomPowerhouse_fbConfig';

/**
 * app：{ S, S_KEY, dbWrite, dbGetAll, dbDelete, setMeta, notify, appVersion, deviceId, onRemoteChange, localDateTime, $ }
 */
export const initSyncUI = (app) => {
    const { S } = app;
    const cfg = () => S.meta.sync || {};
    const saveCfg = (patch) => app.setMeta('sync', { ...cfg(), ...patch });
    let auth = null; let engine = null;
    let identity = null; let clientId = '';
    let stopped = false;      // 登出／切換帳號後：不再同步任何東西（A 帳號的佇列絕不送到 B）
    let syncState = new Map();
    let timer = null; let running = false; let again = false; let attempt = 0;
    /** 老師對衝突的選擇先排隊：若剛好有背景同步在跑，下一輪一定會套用（BUG-005） */
    const queuedResolutions = new Map();
    let status = { kind: 'local', text: '僅存本機', pending: 0 };
    /** 在 Google 雲端找到、但這台電腦還沒選定的試算表（不只一份時讓老師選） */
    let candidates = null;

    // ------------------------------------------------------------ 本機資料存取（IndexedDB + 記憶體 S）
    const SPECIAL = {
        settings: {
            list: () => [{ id: 'lastSettledDate', value: S.meta.lastSettledDate || {} }],
            put: async (e) => { if (e.id === 'lastSettledDate') await app.setMeta('lastSettledDate', e.value || {}); },
            del: async () => {},
        },
        syncMeta: {
            list: () => [{ id: app.deviceId(), lastSyncAt: S.meta.lastSyncAt || 0, appVersion: app.appVersion }, ...Object.values(S.meta.syncPeers || {})],
            put: async (e) => { if (e.id !== app.deviceId()) await app.setMeta('syncPeers', { ...(S.meta.syncPeers || {}), [e.id]: e }); },
            del: async (id) => { const p = { ...(S.meta.syncPeers || {}) }; delete p[id]; await app.setMeta('syncPeers', p); },
        },
    };
    const local = {
        list: async (table) => SPECIAL[table] ? SPECIAL[table].list() : (S[app.S_KEY(table)] || []),
        apply: async (table, puts, dels, expected) => {
            const cur = new Map((await local.list(table)).map(e => [String(e.id), e]));
            const same = (id) => (cur.has(id) ? entityHash(cur.get(id)) : null) === (expected.get(id) ?? null);
            const okPuts = puts.filter(e => !expected.has(String(e.id)) || same(String(e.id)));
            const okDels = dels.filter(id => !expected.has(String(id)) || same(String(id)));
            const skipped = [...puts.filter(e => !okPuts.includes(e)).map(e => String(e.id)), ...dels.filter(id => !okDels.includes(id)).map(String)];
            if (SPECIAL[table]) { for (const e of okPuts) await SPECIAL[table].put(e); for (const id of okDels) await SPECIAL[table].del(id); }
            else {
                const k = app.S_KEY(table);
                const putIds = new Set(okPuts.map(e => String(e.id))); const delIds = new Set(okDels.map(String));
                S[k] = S[k].filter(x => !putIds.has(String(x.id)) && !delIds.has(String(x.id))).concat(okPuts);
                await app.dbWrite(okPuts.length ? { [table]: okPuts } : {}, okDels.length ? { [table]: okDels } : {});
            }
            return { applied: okPuts.length + okDels.length, skipped };
        },
        getState: async () => new Map(syncState),
        setState: async (entries) => {
            const puts = []; const dels = [];
            for (const [k, v] of entries) { if (v == null) { syncState.delete(k); dels.push(k); } else { syncState.set(k, v); puts.push({ key: k, ...v }); } }
            await app.dbWrite(puts.length ? { syncState: puts } : {}, dels.length ? { syncState: dels } : {});
        },
        getConflicts: async () => S.meta.syncConflicts || [],
        setConflicts: async (list) => app.setMeta('syncConflicts', list),
    };

    const loadSyncState = async () => { syncState = new Map((await app.dbGetAll('syncState')).map(({ key, ...v }) => [key, v])); };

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
        const show = !!auth && !stopped && !c.autoOff && !auth.isConnected() && status.kind !== 'syncing';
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
        if (!c.spreadsheetId) return setStatus('local', '僅存本機');
        if (conflicts) return setStatus('warn', `⚠ 同步衝突 ${conflicts} 筆`);
        if (!auth?.isConnected()) return setStatus('warn', pend ? `需要重新連線（${pend} 筆待同步）` : '需要重新連線 Google');
        if (!navigator.onLine) return setStatus('pending', `離線中（${pend} 筆待同步）`);
        if (pend) return setStatus('pending', `${pend} 筆待同步`);
        setStatus('ok', c.lastSyncAt ? `已同步 ${app.localDateTime(c.lastSyncAt).slice(11)}` : '已連線');
    };

    // ------------------------------------------------------------ 同步執行與排程
    const buildEngine = () => {
        const c = cfg();
        if (!c.spreadsheetId || !auth) { engine = null; return; }
        const remote = createSheetsAdapter({ spreadsheetId: c.spreadsheetId, getToken: () => auth.getToken() });
        engine = createSyncEngine({ local, remote, deviceId: app.deviceId(), tables: SYNC_TABLES });
    };
    const runSync = async ({ resolutions = [], manual = false } = {}) => {
        if (stopped) return null;
        resolutions.forEach(r => queuedResolutions.set(r.key, r.use));
        if (!engine) { if (manual) openModal(); return null; }
        if (running) { again = true; return null; }
        if (!auth.isConnected()) { await refreshIdle(); if (manual) openModal(); return null; }
        if (!navigator.onLine) { await refreshIdle(); return null; }
        running = true; clearTimeout(timer);
        setStatus('syncing', '同步中…');
        const taken = [...queuedResolutions].map(([key, use]) => ({ key, use }));
        queuedResolutions.clear();
        try {
            await app.setMeta('lastSyncAt', Date.now());
            const r = await engine.sync({ resolutions: taken });
            attempt = 0;
            await saveCfg({ lastSyncAt: r.at, lastError: null, lastStats: r });
            if (r.pulled) app.onRemoteChange();
            if (manual) app.notify(`同步完成：上傳 ${r.pushed}、下載 ${r.pulled}${r.conflicts ? `、衝突 ${r.conflicts}` : ''}${r.raced ? `、${r.raced} 筆稍後重試` : ''}`, 3500);
            if (r.badRows || r.duplicates) app.notify(`試算表中有 ${r.badRows} 列無法讀取、${r.duplicates} 列重複，已略過（請勿手動修改 A–G 欄）`, 6000);
            if (r.raced) schedule(3000);
            return r;
        } catch (err) {
            taken.forEach(r => { if (!queuedResolutions.has(r.key)) queuedResolutions.set(r.key, r.use); });   // 失敗就放回去，下次再套用
            const e = asSyncError(err);
            await saveCfg({ lastError: { kind: e.kind, message: e.message, at: Date.now() } });
            if (e.kind === 'auth') auth.invalidate();
            if (e.retryable) { const wait = backoffMs(attempt++); timer = setTimeout(() => runSync(), wait); setStatus('pending', `${e.message}（${Math.round(wait / 1000)} 秒後重試）`); }
            else setStatus('error', e.message);
            if (manual) app.notify(e.message, 5000);
            return null;
        } finally {
            running = false;
            if (!timer || attempt === 0) await refreshIdle().catch(() => {});
            if (again) { again = false; schedule(500); }
        }
    };
    const schedule = (delay = 4000) => {
        if (stopped) return;
        if (!cfg().spreadsheetId) { refreshIdle(); return; }
        clearTimeout(timer);
        timer = setTimeout(() => runSync(), delay);
        refreshIdle();
    };
    window.addEventListener('online', () => schedule(500));
    window.addEventListener('offline', () => refreshIdle());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(1500); });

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
    /** 改用某一份試算表：先確認目前帳號能存取（不能就拒絕、什麼都不寫），再完整同步一次 */
    const adopt = async (id) => {
        try { await createSheetsAdapter({ spreadsheetId: id, getToken: () => auth.getToken() }).probe(); }
        catch (err) { const e = asSyncError(err); const msg = ['permission', 'notfound'].includes(e.kind) ? '目前登入的 Google 帳號無法存取這份試算表（找不到或沒有權限），已拒絕。請確認網址，或用建立它的帳號登入。' : e.message; setStatus('error', msg); alert(msg); renderModal(); return false; }
        await saveCfg({ spreadsheetId: id, autoOff: false });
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
        if (!auth?.isConnected()) { alert('請先連接 Google 帳號。'); return; }
        try {
            setStatus('syncing', '建立試算表…');
            const id = await createSpreadsheet({ title: `班級經營動力站 雲端紀錄（${app.localDateTime(Date.now()).slice(0, 10)}）`, getToken: () => auth.getToken() });
            await saveCfg({ spreadsheetId: id, autoOff: false });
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
        await saveCfg({ spreadsheetId: null, lastSyncAt: null, lastError: null, autoOff: true });
        candidates = null;
        syncState.clear(); await app.dbWrite({}, {}, ['syncState']);
        await app.setMeta('syncConflicts', []);
        renderModal(); refreshIdle();
    };
    const resolve = async (key, use) => {
        const r = await runSync({ resolutions: [{ key, use }], manual: true });
        if (r) app.notify(use === 'local' ? '已用本機版本更新雲端' : '已改用雲端版本');
        renderModal();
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
        fill(modal.card, 
            h('h2', { text: '☁️ 雲端同步（Google 帳號＋Google 試算表）' }),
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
            h('h3', { class: 'hw-sec', text: '3. 狀態' }),
            h('ul', { class: 'sync-status' },
                h('li', { text: `狀態：${status.text}` }),
                h('li', { text: `待同步：${status.pending} 筆（存在本機，不會遺失）` }),
                h('li', { text: `上次同步：${c.lastSyncAt ? app.localDateTime(c.lastSyncAt) : '—'}` }),
                c.lastError ? h('li', { class: 'warn', text: `上次錯誤：${c.lastError.message}（${app.localDateTime(c.lastError.at)}）` }) : null,
                c.lastStats ? h('li', { class: 'muted', text: `上次結果：上傳 ${c.lastStats.pushed}、下載 ${c.lastStats.pulled}、衝突 ${c.lastStats.conflicts}` }) : null),
            h('div', { class: 'modal-actions wrap' }, h('button', { class: 'btn btn-primary', id: 'sync-now', disabled: engine && connected ? null : true, text: '🔄 立即同步', onclick: () => runSync({ manual: true }) })),
            conflicts.length ? h('h3', { class: 'hw-sec warn', text: `⚠ 衝突 ${conflicts.length} 筆：兩台裝置改了同一筆資料，請選擇要保留哪一個` }) : null,
            conflicts.length ? h('div', { class: 'sync-conflicts' }, conflicts.map(cf => h('div', { class: 'sync-conflict', dataset: { key: cf.key } },
                h('strong', { text: `${TABLE_LABEL[cf.table] || cf.table}：${summary(cf.local || cf.remote)}` }),
                h('span', { class: 'muted', text: `不同的欄位：${diffKeys(cf.local, cf.remote).join('、')}` }),
                h('div', { class: 'sync-cmp' },
                    h('div', {}, h('b', { text: '這台電腦' }), h('pre', { text: preview(cf.local, cf.remote) })),
                    h('div', {}, h('b', { text: `雲端（${cf.remoteDevice || '其他裝置'}）` }), h('pre', { text: preview(cf.remote, cf.local) }))),
                h('div', { class: 'modal-actions wrap' },
                    h('button', { class: 'btn btn-secondary', dataset: { use: 'local' }, text: '用這台電腦的', onclick: () => resolve(cf.key, 'local') }),
                    h('button', { class: 'btn btn-secondary', dataset: { use: 'remote' }, text: '用雲端的', onclick: () => resolve(cf.key, 'remote') }))))) : null,
            h('details', { class: 'hw-hist' }, h('summary', { text: '同步怎麼運作？' }),
                h('ul', {}, ['每次修改先存在這台電腦，再自動同步（離線也能用）。', '只會新增或更新有變動的那幾列，不會整張表覆蓋。', '兩台電腦改到同一筆資料時，不會自動蓋掉，會在這裡讓你選。',
                    'Google 授權約 1 小時過期，過期時請按「重新連線」；這段時間的修改都會保留。', '請不要手動修改試算表的 A–G 欄（同步用）；H 欄之後是給你閱讀的。'].map(t => h('li', { text: t })))),
            h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-secondary', text: '關閉', onclick: () => modal.close() })));
    };
    const summary = (e) => !e ? '（已刪除）' : e.name ? `${e.seat ? `${e.seat}號 ` : ''}${e.name}` : e.reason ? `${e.date || ''} ${e.reason}` : e.title || e.id;
    const preview = (a, b) => { if (!a) return '（已刪除）'; const keys = diffKeys(a, b).filter(k => !k.startsWith('（')); return keys.map(k => `${k}: ${JSON.stringify(a[k])}`).join('\n') || '（相同）'; };

    app.$('db-status-badge')?.addEventListener('click', openModal);
    app.$('class-sync-badge')?.addEventListener('click', openModal);
    app.$('reload-cloud-btn')?.addEventListener('click', () => runSync({ manual: true }));

    return {
        /** 登入後呼叫：試算表授權綁定登入帳號（sub）；設定與同步狀態都在這個帳號自己的資料庫裡 */
        async init({ identity: id, clientId: cid }) {
            identity = id; clientId = cid;
            await loadSyncState();
            auth = createGoogleAuth({ clientId, expectedSub: identity.sub, loginHint: identity.email });
            buildEngine();
            await refreshIdle();
            renderBanner();
        },
        /** 登出／切換帳號：停止排程、撤銷記憶體中的 token、不再送出任何資料 */
        async stop() {
            stopped = true; clearTimeout(timer); queuedResolutions.clear();
            const a = auth; auth = null; engine = null;
            renderBanner();
            await a?.disconnect().catch(() => {});
        },
        /** 待同步筆數；尚未指定試算表（只存本機）時回傳 null：不是「待同步」，而是根本沒有雲端（BUG-012） */
        pendingCount: async () => !cfg().spreadsheetId ? null : (engine || createSyncEngine({ local, remote: null, deviceId: app.deviceId(), tables: SYNC_TABLES })).pending(),
        schedule, runSync, openModal, restore, status: () => status,
    };
};
