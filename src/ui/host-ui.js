// 自己的主機（老師端）：登入、同步設定畫面、副本上傳與核對、裝置與刪除。同步流程本身仍在 sync-ui.js。
// base 留空時這個模組什麼都不做，畫面也不會出現（退回方式：src/config.js 的 TEACHER_STORE_BASE 改回 ''）。
import { h, fill, makeModal } from './dom.js';
import { createHostApi, createHostAdapter, withoutLocalNames, copyToHost, verifyHost } from '../sync/host-adapter.js';
import { createHostState } from '../sync/host-state.js';
import { asSyncError } from '../sync/engine.js';
import { createHashCache } from '../core/ids.js';
import { SYNC_TABLES } from '../sync/schema.js';
import { hostMode, textsWithNames } from '../core/sync-target.js';

const DAY_LOG = 30;
/**
 * ctx：{ app, local, cfg, saveCfg, signIn(): createGoogleSignIn 實例, identity(), changed(): 重畫與更新狀態, startMain(), stopMain(), syncNow() }
 */
export const createHostUI = ({ app, base, local, cfg, saveCfg, signIn, identity, changed, startMain, stopMain, syncNow }) => {
    const on = !!base;
    const api = on ? createHostApi({ base }) : null;
    let state = null; let info = { copy: null, days: [] }; let message = ''; let busy = false; let stopped = false; let details = null; let lastKind = null;
    const hashCache = createHashCache();      // 副本用：沒改過的資料不必每次重算；登出時清除
    const mode = () => hostMode(cfg(), on);
    const connected = () => !!api?.connected;
    const nameless = withoutLocalNames(local);
    const today = () => app.localDateTime(Date.now()).slice(0, 10);
    const fail = (err) => {
        const e = asSyncError(err); message = e.message; lastKind = e.kind;
        if (e.kind === 'auth') api.invalidate();
        return e;
    };

    /** credential 只用一次；成功後只留下記憶體裡的登入狀態 */
    const connect = async (handoff) => {
        try {
            await api.connect({ credential: handoff.credential, verifier: handoff.verifier, deviceId: app.deviceId() });
            message = '';
            if (stopped) { api.invalidate(); return false; }
            await showNotices();
            return true;
        } catch (err) { fail(err); return false; }
        finally { changed(); }
    };
    /** 新裝置登入、短時間大量下載：提醒老師一次 */
    const showNotices = async () => {
        try {
            const seen = await state.getMeta('seenNotice');
            if (!seen) { await state.setMeta('seenNotice', Date.now()); return; }   // 這台第一次使用：從現在開始提醒
            const entries = (await api.activity()).entries.filter(e => e.action.startsWith('notice.') && e.ts > seen && !(e.action === 'notice.new_device' && e.deviceId === app.deviceId()));
            if (!entries.length) return;
            await state.setMeta('seenNotice', Math.max(...entries.map(e => e.ts)));
            alert(`主機安全提醒：\n${entries.slice(0, 5).map(e => `${app.localDateTime(e.ts)} ${e.action === 'notice.new_device' ? `有新裝置登入（${e.deviceId}）` : `裝置 ${e.deviceId} 短時間大量下載資料`}`).join('\n')}\n\n不是你本人的話，請到「雲端同步」的「主機裝置與資料」撤銷那台裝置，並變更 Google 密碼。`);
        } catch { /* 提醒讀不到不影響同步 */ }
    };
    // 登入按鈕放在獨立、不會重畫的視窗：重畫會讓 Google 的按鈕重新載入
    const login = async () => {
        const m = makeModal('host-login-modal', { label: '登入主機' });
        const box = h('div', { id: 'host-gsi' }); const say = h('p', { id: 'host-login-status', role: 'status' });
        fill(m.card, h('h2', { text: '登入主機' }), h('p', { text: `請選目前登入的帳號：${identity()?.email || ''}` }), box, say, h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-secondary', text: '關閉', onclick: () => m.close() })));
        m.open();
        try {
            await signIn().mount(box, { onVerifying: () => { say.textContent = '驗證中…'; }, onResult: async ({ identity: who, error, handoff }) => {
                if (error) { say.textContent = `登入失敗：${error.message}`; return; }
                if (who.sub !== identity()?.sub) { say.textContent = '選到的不是目前登入的帳號，已拒絕。'; return; }
                if (await connect(handoff)) { m.close(); if (mode()) syncNow(); } else say.textContent = message;
            } });
        } catch { say.textContent = '無法載入 Google 登入元件，請確認網路後再試。'; }
    };

    // ------------------------------------------------------------ 主機只收副本
    /** 試算表同步完整成功之後才呼叫，副本才不會是半套資料 */
    const runCopy = async ({ allowDeletes = false, verify = false } = {}) => {
        if (mode() !== 'copy' || !connected() || busy || stopped) return null;
        busy = true;
        try {
            const r = await copyToHost({ api, local: nameless, tables: SYNC_TABLES, allowDeletes, hashCache });
            info.copy = { at: Date.now(), checked: r.expected.size, uploaded: r.uploaded, removed: r.removed }; message = '';
            await state.setMeta('copy', info.copy);
            // 每天第一次（或老師按下核對）把主機內容整份下載回來逐筆比對
            if (verify || info.days.at(-1)?.date !== today()) {
                const v = await verifyHost({ api, expected: r.expected });
                info.days = [...info.days.filter(d => d.date !== today()), { date: today(), at: Date.now(), checked: v.checked, different: v.different, wrong: v.wrong.slice(0, 20) }].slice(-DAY_LOG);
                await state.setMeta('days', info.days);
                if (v.different) message = `主機副本有 ${v.different} 筆和這台電腦不同，請看下方核對紀錄。`;
            }
            return r;
        } catch (err) { fail(err); return null; }
        finally { busy = false; changed(); }
    };

    // ------------------------------------------------------------ 老師的操作
    const act = (f) => async () => { try { message = ''; await f(); } catch (err) { alert(fail(err).message); } changed(); };
    const enable = act(async () => {
        const main = !cfg().spreadsheetId; const found = textsWithNames(app.S);
        if (!confirm(`${main ? '開始用主機同步？\n主機會成為雲端正本，這台電腦照常可以離線使用。' : '讓主機保存一份副本？\nGoogle 試算表仍是雲端正本，主機只收副本，不會改到這台電腦或試算表。'}\n\n主機只收座號，不收學生姓名。${found ? `\n注意：有 ${found} 筆原因、備註或標題裡面出現學生姓名，這些文字會照原樣上傳。介意的話請先按取消，修改後再開始。` : ''}`)) return;
        await saveCfg({ host: main ? 'main' : 'copy' });
        if (main) await startMain(); else await runCopy({ verify: true });
    });
    const disable = act(async () => {
        const main = mode() === 'main';
        if (!confirm(`停止使用主機？\n這台電腦的資料不受影響；主機上的資料也會保留，要刪除請用「永久刪除主機上的資料」。`)) return;
        await saveCfg({ host: null }); await state.clear();
        if (main) await stopMain();
        await api.disconnect();
    });
    const verifyNow = act(async () => {
        await app.reloadLocal?.();          // 別的分頁可能剛改過
        if (await runCopy({ verify: true })) return;
        if (lastKind === 'confirm' && confirm(`${message}\n\n這台電腦的資料確定完整，要讓主機副本照這台更新嗎？（主機保留舊版本 30 天）`) && await runCopy({ verify: true, allowDeletes: true })) return;
        if (message) alert(message);
    });
    const refill = act(async () => {
        if (!confirm('用這台電腦的資料補回主機？\n請在「最後同步、資料最新」的那台電腦操作。主機上和這台不同的內容會被取代（主機保留舊版本 30 天）。')) return;
        await copyToHost({ api, local: nameless, tables: SYNC_TABLES, allowDeletes: true });
        await state.clear(); await startMain();
    });
    const loadDetails = act(async () => { details = { devices: (await api.devices()).devices, activity: (await api.activity()).entries.slice(0, 20) }; });
    const revoke = (d) => act(async () => {
        if (!confirm(`撤銷裝置 ${d.deviceId}？\n它會立刻被登出，也不能再用這個裝置代號登入。\n\n注意：如果那台電腦還登著你的 Google 帳號，清除瀏覽器資料後仍可能以新裝置登入。電腦遺失時，請同時到 Google 帳戶的「安全性 → 你的裝置」登出那台電腦並變更密碼，或請管理者停用帳號。`)) return;
        await api.revokeDevice(d.deviceId); await loadDetails();
    });
    const allow = (d) => act(async () => { await api.restoreDevice(d.deviceId); await loadDetails(); });
    const exportAll = act(async () => app.downloadFile(`芽芽園_主機匯出_${app.stampForFile()}.json`, JSON.stringify(await api.exportAll())));
    const wipe = act(async () => {
        if (prompt('永久刪除主機上你的所有資料（包含 30 天內的舊版本）？這台電腦的資料不受影響。\n主機的加密備份會在保留期滿後消失。\n\n建議先按「下載主機上的資料」。確定要刪除請輸入：永久刪除') !== '永久刪除') return;
        await api.wipe('永久刪除'); app.notify('主機上的資料已永久刪除，同步已停止。', 6000);
        const main = mode() === 'main'; await saveCfg({ host: null }); await state.clear(); if (main) await stopMain();
    });
    const reopen = act(async () => {
        if (!confirm('重新啟用主機？接著會把這台電腦的資料上傳到主機。')) return;
        await api.reopen('重新啟用'); await saveCfg({ lastError: null }); syncNow();
    });

    const ACTION = { login: '登入', 'login.revoked_device': '已撤銷的裝置嘗試登入', 'rows.read': '下載', 'rows.write': '上傳', 'rows.delete': '刪除', export: '匯出', wipe: '永久刪除', reopen: '重新啟用', 'device.revoke': '撤銷裝置', 'device.restore': '重新允許裝置', 'history.read': '查看舊版本', 'notice.new_device': '⚠ 新裝置登入', 'notice.heavy_download': '⚠ 短時間大量下載' };
    const btn = (id, text, onclick, kind = 'secondary') => h('button', { class: `btn btn-${kind}`, id, text, onclick });
    const section = () => {
        if (!on) return null;
        const m = mode(); const c = connected(); const err = cfg().lastError;
        const problem = m === 'main' ? err?.kind : null; const copy = info.copy;
        const days = info.days; let streak = 0; for (const d of [...days].reverse()) { if (d.different) break; streak++; }
        return h('section', { id: 'sync-host' },
            h('h3', { class: 'hw-sec', text: '自己的主機' }),
            h('p', { id: 'host-mode', text: m === 'main' ? '主機是雲端正本；這台電腦照常可以離線使用。' : m === 'copy' ? 'Google 試算表是雲端正本，主機只保存副本。' : '尚未使用。登入後可以開始；主機只收座號，不收學生姓名。原因與備註請不要寫學生姓名、健康或家庭狀況。' }),
            h('p', { id: 'host-status', role: 'status', class: message ? 'warn' : null, text: message || (c ? `已登入主機，有效至 ${app.localDateTime(api.expiresAt)}` : m ? '需要重新登入主機；這段時間的修改都保留在這台電腦。' : '尚未登入主機') }),
            h('div', { class: 'modal-actions wrap' },
                btn('host-login', c ? '重新登入主機' : '登入主機', login, c ? 'secondary' : 'primary'),
                c && !m ? btn('host-enable', cfg().spreadsheetId ? '讓主機保存副本' : '開始用主機同步', enable, 'success') : null,
                c && m === 'copy' ? btn('host-verify', '更新副本並逐筆核對', verifyNow) : null,
                m ? btn('host-disable', '停止使用主機', disable, 'danger') : null),
            c && problem === 'rolled-back' ? h('div', { class: 'modal-actions wrap' }, btn('host-refill', '用這台電腦的資料補回主機', refill, 'primary')) : null,
            c && m && (problem === 'deleted' || /永久刪除/.test(message)) ? h('div', { class: 'modal-actions wrap' }, btn('host-reopen', '重新啟用主機', reopen, 'primary')) : null,
            copy && m === 'copy' ? h('p', { id: 'host-copy', text: `副本更新：${app.localDateTime(copy.at)}，共 ${copy.checked} 筆（這次上傳 ${copy.uploaded}、標記刪除 ${copy.removed}）` }) : null,
            days.length && m === 'copy' ? h('details', { id: 'host-days' }, h('summary', { text: `逐筆核對：最近連續 ${streak} 天一致` }), h('ul', {}, [...days].reverse().map(d => h('li', { class: d.different ? 'warn' : null, text: `${d.date}：核對 ${d.checked} 筆，${d.different ? `不同 ${d.different} 筆（${d.wrong.join('、')}）` : '全部一致'}` })))) : null,
            c ? h('details', { id: 'host-details', open: details ? true : null }, h('summary', { text: '主機裝置與資料' }),
                h('div', { class: 'modal-actions wrap' }, btn('host-load', '查看裝置與紀錄', loadDetails), btn('host-export', '下載主機上的資料', exportAll), btn('host-wipe', '永久刪除主機上的資料', wipe, 'danger')),
                details ? h('ul', { id: 'host-devices' }, details.devices.map(d => h('li', {}, `${d.deviceId}${d.current ? '（這台）' : ''}：最後登入 ${app.localDateTime(d.lastSeen)}${d.revokedAt ? '，已撤銷' : ''} `,
                    d.current ? null : h('button', { class: 'btn btn-secondary', dataset: { device: d.deviceId }, text: d.revokedAt ? '重新允許' : '撤銷', onclick: d.revokedAt ? allow(d) : revoke(d) })))) : null,
                details ? h('ul', { id: 'host-activity' }, details.activity.map(e => h('li', { text: `${app.localDateTime(e.ts)} ${ACTION[e.action] || e.action}${e.count == null ? '' : ` ${e.count} 筆`}（${e.deviceId || '主機'}）` }))) : null) : null);
    };

    return {
        on, mode, connected, section, runCopy, connect, login,
        nameless,
        get expiresAt() { return api?.expiresAt || 0; },
        invalidate: () => api?.invalidate(),
        adapter: (hashCache) => createHostAdapter({ api, local: nameless, hashCache }),
        async open(accountDb) {
            if (!on) return;
            state = createHostState(accountDb);
            info = { copy: (await state.getMeta('copy')) || null, days: (await state.getMeta('days')) || [] };
        },
        loadState: () => state.load(), saveState: (entries) => state.save(entries), clearState: () => state.clear(),
        async stop() { stopped = true; hashCache.clear(); const s = state; await api?.disconnect().catch(() => {}); await s?.close(); },
    };
};
