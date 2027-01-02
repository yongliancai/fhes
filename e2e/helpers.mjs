// E2E 共用：啟動靜態伺服器 + 系統瀏覽器（playwright-core，不下載瀏覽器）
// 本機 Windows 預設 Edge；CI（ubuntu）預設 Chrome。可用 E2E_CHANNEL 覆寫（chrome / msedge / chromium）。
import { chromium, firefox, webkit } from 'playwright-core';
import { mkdirSync, readFileSync, appendFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { startServer } from '../scripts/serve.mjs';
import { createTestKeys, fakeGisScript, subOfAccessToken, TEST_CLIENT_ID, TEACHER_A } from '../tests/helpers/fake-google.mjs';
export { TEST_CLIENT_ID, TEACHER_A };
export { TEACHER_B, OTHER_CLIENT_ID } from '../tests/helpers/fake-google.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = join(ROOT, 'test-results');
mkdirSync(OUT, { recursive: true });
export const fixturePath = (name) => join(ROOT, 'tests', 'fixtures', name);
export const fixture = (name) => JSON.parse(readFileSync(fixturePath(name), 'utf8'));

const channel = process.env.E2E_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome');
/** E2E_BROWSER=firefox|webkit：用 playwright 官方建置的 Firefox / WebKit（CI 相容性工作會先安裝） */
export const ENGINE = process.env.E2E_BROWSER || 'chromium';
/**
 * E2E_DIAG=1（CI 的 Firefox/WebKit 工作開啟）：蒐集失敗證據，不改變任何斷言。
 * - 瀏覽器程序自己的 stderr（崩潰訊息）→ test-results/diag-browser-<engine>.log
 * - 每個 context 的 trace（含快照）→ test-results/trace-<engine>-<n>.zip
 * - 每則主控台訊息、頁面錯誤、導覽、崩潰的時間線 → test-results/diag-<engine>.log
 * - 頁面內的 error / unhandledrejection（含 stack）：用來分辨「App 的 JS 丟出」與「瀏覽器內部訊息」
 */
const DIAG = process.env.E2E_DIAG === '1';
const DIAG_LOG = join(OUT, `diag-${ENGINE}.log`);
const diag = (line) => { if (DIAG) appendFileSync(DIAG_LOG, `${new Date().toISOString()} ${line}
`); };
let diagSeq = 0;

/**
 * 學生系統 API 的測試用 TLS 憑證（自簽、只給 127.0.0.1、執行時才產生、不進版控）。
 * 為什麼要 HTTPS：WebKit 在 http://127.0.0.1 不保存 Secure Cookie（Edge／Firefox 會），
 * 學生 Session 是 `__Host-` + Secure，用 http 測試時 WebKit 一登入就沒有工作階段（CI 失敗的原因）。
 * 改用 HTTPS 讓三個瀏覽器都在和正式環境相同的條件下測試，不放寬任何 Cookie 設定。
 */
let tls = null;
const findOpenssl = () => {
    if (process.env.OPENSSL) return process.env.OPENSSL;
    if (process.platform !== 'win32') return 'openssl';
    for (const p of ['C:\\Program Files\\Git\\usr\\bin\\openssl.exe', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe']) if (existsSync(p)) return p;
    return 'openssl';
};
export const testTls = () => {
    if (tls) return tls;
    const dir = mkdtempSync(join(tmpdir(), 'fhes-e2e-tls-'));
    const cnf = join(dir, 'req.cnf'); const key = join(dir, 'key.pem'); const cert = join(dir, 'cert.pem');
    writeFileSync(cnf, '[req]\nprompt = no\ndistinguished_name = dn\nx509_extensions = ext\n[dn]\nCN = 127.0.0.1\n[ext]\nsubjectAltName = IP:127.0.0.1\n');
    execFileSync(findOpenssl(), ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', key, '-out', cert, '-config', cnf], { stdio: 'pipe', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
    tls = { key: readFileSync(key), cert: readFileSync(cert) };
    rmSync(dir, { recursive: true, force: true });
    return tls;
};

let shared = null;
/** 一個測試檔共用一個瀏覽器與伺服器；每個測試用全新 context（全新 IndexedDB） */
export const setup = async () => {
    if (shared) return shared;
    // admin.html?testApi=https://127.0.0.1:<port>：把 CSP 裡的正式 API 來源換成這個測試用的學生系統 API（只接受本機 https）
    const prodApi = (readFileSync(join(ROOT, 'src', 'config.js'), 'utf8').match(/export const STUDENT_API_BASE = '([^']*)';/) || [])[1] || '';
    const transform = (p, q, body) => {
        const api = q.get('testApi') || '';
        if (p !== '/admin.html' || !prodApi || !/^https:\/\/127\.0\.0\.1:\d+$/.test(api)) return body;
        return Buffer.from(body.toString('utf8').split(prodApi).join(api), 'utf8');
    };
    const { server, url } = await startServer(0, { transform });
    const headless = process.env.E2E_HEADED !== '1';
    const logger = DIAG ? { isEnabled: (name) => name === 'browser', log: (name, sev, msg) => appendFileSync(join(OUT, `diag-browser-${ENGINE}.log`), `${new Date().toISOString()} [${sev}] ${msg}
`) } : undefined;
    const browser = ENGINE === 'firefox' ? await firefox.launch({ headless, logger })
        : ENGINE === 'webkit' ? await webkit.launch({ headless, logger })
            : await chromium.launch({ channel: channel === 'chromium' ? undefined : channel, headless, logger });
    if (DIAG) browser.on('disconnected', () => diag('BROWSER DISCONNECTED'));
    shared = { server, url, browser, keys: await createTestKeys() };
    return shared;
};
export const teardown = async () => {
    if (!shared) return;
    await shared.browser.close(); shared.server.close(); shared = null;
};

/** 假 Google：GIS 程式庫、JWKS、userinfo（每個 context 都要接；外部網路其他一律擋掉） */
export const wireFakeGoogle = async (context) => {
    const { keys } = await setup();
    const revoked = [];   // Google 撤銷端點收到的 token（測試登出／換帳號是否真的撤銷授權）
    await context.route('https://oauth2.googleapis.com/revoke', async (r) => {
        revoked.push(decodeURIComponent(String(r.request().postData() || '').replace(/^token=/, '')));
        await r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await context.route('https://accounts.google.com/gsi/client', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: fakeGisScript(keys) }));
    await context.route('https://www.googleapis.com/oauth2/v3/certs', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(keys.jwks) }));
    await context.route('https://openidconnect.googleapis.com/v1/userinfo', async (r) => {
        const sub = subOfAccessToken(((await r.request().allHeaders()).authorization || '').replace(/^Bearer\s+/, ''));
        await r.fulfill(sub ? { status: 200, contentType: 'application/json', body: JSON.stringify({ sub }) } : { status: 401, body: '{}' });
    });
    return { revoked };
};
/** Google 試算表 API（與 Drive files.list）→ 模擬器（網路層） */
export const wireSheets = async (context, emu) => {
    // v6.3：Drive files.list（自動找回試算表）也由同一個模擬器回應
    await context.route(/^https:\/\/(sheets\.googleapis\.com\/|www\.googleapis\.com\/drive\/v3\/files)/, async (r) => {
        const req = r.request();
        let res;
        try { res = emu.handle(req.method(), req.url(), req.postData() ? JSON.parse(req.postData()) : undefined, await req.allHeaders()); }
        catch { await r.abort('failed'); return; }
        await r.fulfill({ status: res.status, contentType: 'application/json', body: JSON.stringify(res.body) });
    });
};

/** 在登入畫面按（假）Google 登入按鈕。mode='ok' 時等到進入主畫面 */
export const signIn = async (page, account = TEACHER_A, mode = 'ok') => {
    await page.waitForSelector('#fake-gsi-btn', { timeout: 10000 });
    await page.evaluate(([a, m]) => { Object.assign(window.__fakeGoogle, { account: a, mode: m }); }, [account, mode]);
    await page.click('#fake-gsi-btn');
    if (mode === 'ok') await page.waitForSelector('#add-class-card', { timeout: 10000 });
};

/** 重新整理後一定回到登入畫面（方案 A）；再用同一個帳號登入 */
export const reloadAndSignIn = async (page, account = TEACHER_A) => {
    await page.reload();
    await page.waitForSelector('#auth-gate', { state: 'visible' });
    await signIn(page, account);
};

/**
 * 開新頁面：自動接受 confirm/alert，回答 prompt（依佇列），收集 console error / pageerror。
 * opts.viewport、opts.reducedMotion、opts.query、opts.emu（Sheets 模擬器）
 * opts.signIn（預設 true：以合成老師帳號登入）、opts.account、opts.clientId（null = 不預設 Client ID）
 * opts.waitFor（signIn: false 時等待的元素，預設 #auth-gate）
 */
export const openApp = async (opts = {}) => {
    const { url, browser } = await setup();
    // ignoreHTTPSErrors：只為了接受測試用學生系統 API 的自簽憑證（testTls）；教師頁本身仍是 http://127.0.0.1
    const context = await browser.newContext({ acceptDownloads: true, ignoreHTTPSErrors: true, viewport: opts.viewport || { width: 1280, height: 800 },
        // E2E_REDUCED_MOTION=1：只給 CI 的對照實驗用（BUG-032），預設一律是一般動態效果
        reducedMotion: opts.reducedMotion || (process.env.E2E_REDUCED_MOTION === '1' ? 'reduce' : 'no-preference'), locale: 'zh-TW', timezoneId: 'Asia/Taipei', ...(opts.context || {}) });
    // 外部網路一律擋掉（字型等）；Google 相關端點由假 Google／模擬器回應
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
    const { revoked } = await wireFakeGoogle(context);
    if (opts.emu) await wireSheets(context, opts.emu);
    const clientId = opts.clientId === undefined ? TEST_CLIENT_ID : opts.clientId;
    // clientId: null = 模擬「部署時沒有設定 Client ID」：這個 context 拿到的 src/config.js 是空的 Client ID（來源清單照舊）。
    // 其他測試使用 repo 裡的 config：假 GIS 會用 App 設定的 Client ID 簽 aud，所以真正的 Client ID 不影響測試。
    // studentApi（v6.2）：這個 context 的 src/config.js 指向測試用的學生系統 API；沒給就是 ''（測試永遠不連正式 API）。
    //   admin.html 的 meta CSP connect-src 也同步換成測試 API（setup() 的 transform；正式設定兩者一致，tests/deploy-config.test.mjs 檢查）。
    {
        let cfg = readFileSync(join(ROOT, 'src', 'config.js'), 'utf8');
        if (opts.clientId === null) cfg = cfg.replace(/export const GOOGLE_CLIENT_ID = '[^']*';/, "export const GOOGLE_CLIENT_ID = '';");
        cfg = cfg.replace(/export const STUDENT_API_BASE = '[^']*';/, `export const STUDENT_API_BASE = '${opts.studentApi || ''}';`);
        cfg = cfg.replace(/export const TEACHER_STORE_BASE = '[^']*';/, `export const TEACHER_STORE_BASE = '${opts.teacherStore || ''}';`);   // 測試永遠不連正式主機
        await context.route(/\/src\/config\.js$/, r => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: cfg }));
    }
    if (clientId) await context.addInitScript((cid) => { try { if (!localStorage.getItem('fhes_google_client_id')) localStorage.setItem('fhes_google_client_id', cid); } catch { /* ignore */ } }, clientId);
    const seq = ++diagSeq;
    if (DIAG) {
        await context.tracing.start({ screenshots: true, snapshots: true });
        // 頁面自己的 JS 丟出的錯誤一定會經過這兩個事件；主控台錯誤若沒有對應的這兩個事件，代表不是 App 的程式碼丟出
        await context.addInitScript(() => {
            const out = (kind, e) => console.debug(`[diag-page] ${kind}: ${e?.name || ''} ${e?.message || e} | stack=${(e?.stack || '').replace(/\s+/g, ' ').slice(0, 600)}`);
            addEventListener('error', ev => out('error', ev.error || ev.message));
            addEventListener('unhandledrejection', ev => out('unhandledrejection', ev.reason));
        });
    }
    const page = await context.newPage();
    let closingOnPurpose = false;
    if (DIAG) {
        diag(`--- context #${seq} opened (${ENGINE})`);
        page.on('framenavigated', f => { if (f === page.mainFrame()) diag(`#${seq} navigated ${f.url().replace(/^https?:\/\/[^/]+/, '')}`); });
        page.on('console', m => diag(`#${seq} console.${m.type()} ${JSON.stringify(m.text()).slice(0, 800)} loc=${JSON.stringify(m.location())}`));
        page.on('pageerror', e => diag(`#${seq} pageerror ${e.name}: ${e.message} stack=${JSON.stringify((e.stack || '').slice(0, 600))}`));
        // BUG-032：崩潰與「不是測試自己關的」關閉，同時印到標準輸出（CI 的工作紀錄看得到，不必下載 artifact）
        page.on('crash', () => { diag(`#${seq} PAGE CRASH url=${page.url()}`); console.log(`[diag ${ENGINE}] context #${seq} PAGE CRASH url=${page.url().replace(/^https?:\/\/[^/]+/, '')}`); });
        page.on('close', () => { diag(`#${seq} page closed`); if (!closingOnPurpose) console.log(`[diag ${ENGINE}] context #${seq} PAGE CLOSED UNEXPECTEDLY url=${page.url().replace(/^https?:\/\/[^/]+/, '')}`); });
        page.on('requestfailed', r => diag(`#${seq} requestfailed ${r.method()} ${r.url().slice(0, 120)} ${r.failure()?.errorText}`));
    }
    const errors = [];
    const prompts = [];
    const consoleAll = [];
    page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    // 測試刻意擋掉外部網路（字型）；各瀏覽器的訊息不同：Chromium「net::ERR_FAILED / Failed to load resource」、Firefox「Cross-Origin Request Blocked … fonts.googleapis.com」
    page.on('console', m => { consoleAll.push(m.text()); if (m.type() === 'error' && !/ERR_FAILED|net::|Failed to load resource|Cross-Origin Request Blocked.*fonts\.googleapis\.com/.test(m.text())) errors.push(`console: ${m.text()} @ ${m.location()?.url?.replace(/^.*\//, '') || '?'}:${m.location()?.lineNumber ?? '?'}`); });
    page.on('crash', () => errors.push('page crashed (browser renderer crash)'));
    const dialogs = [];
    page.on('dialog', async d => {
        dialogs.push(d.message());
        if (d.type() === 'prompt') { const v = prompts.shift(); if (v === null) await d.dismiss(); else await d.accept(v ?? ''); }
        else await d.accept();
    });
    let query = opts.query || '';
    if (opts.studentApi && /^admin\.html/.test(query)) query += (query.includes('?') ? '&' : '?') + 'testApi=' + encodeURIComponent(new URL(opts.studentApi).origin);
    await page.goto(url + query);
    if (opts.signIn !== false) {
        // 等到 App 真的跑起來（「新增班級」卡片由模組腳本產生）；腳本壞掉時立即失敗並附上錯誤
        try { await signIn(page, opts.account || TEACHER_A); }
        catch { throw new Error(`App did not start: ${errors.join(' | ') || 'no page error captured'}`); }
    } else await page.waitForSelector(opts.waitFor || '#auth-gate', { timeout: 10000 });
    const close = async () => {
        closingOnPurpose = true;
        if (DIAG) {
            diag(`#${seq} closing; collected errors=${JSON.stringify(errors)}`);
            await context.tracing.stop({ path: join(OUT, `trace-${ENGINE}-${seq}.zip`) }).catch(e => diag(`#${seq} trace stop failed: ${e.message}`));
        }
        await context.close();
    };
    return { page, context, errors, prompts, consoleAll, dialogs, url, revoked, close };
};

export const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: false });

/** 建立班級並進入 */
export const createClass = async (page, name = '測試班', size = 4) => {
    await page.click('#add-class-card');
    await page.fill('#new-class-name', name);
    await page.fill('#new-class-size', String(size));
    await page.click('#confirm-add-class');
    await page.click(`.class-card:has(h3:text-is("${name}"))`);
    await page.waitForSelector('#student-grid .student-card');
};

export const cardOf = (page, seat) => page.locator('#student-grid .student-card').filter({ has: page.locator(`.student-seat:text-is("${seat}")`) });
export const cardVal = async (page, seat, which) => Number(await cardOf(page, seat).locator(`.${which}-num .val`).textContent());
/** 等到卡片數字變成預期值（點擊後的寫入是非同步的），逾時則回傳當下的值讓 assert 顯示差異 */
export const waitVal = async (page, seat, which, want, timeout = 4000) => {
    const end = Date.now() + timeout;
    let v;
    while (Date.now() < end) { v = await cardVal(page, seat, which); if (v === want) return v; await page.waitForTimeout(50); }
    return v;
};

/** 匯入 fixture（整包取代） */
export const importFile = async (page, path, mode = 'all') => {
    await page.setInputFiles('#file-input', path);
    await page.waitForSelector('#import-modal.visible');
    await page.check(`input[name="import-mode"][value="${mode}"]`);
    await page.click('#import-ok');
    await page.waitForSelector('#import-modal', { state: 'hidden' });
    await page.waitForFunction(() => document.getElementById('class-dashboard')?.classList.contains('active'));
};

/** BUG-007 回歸：畫面上不可出現由 null 轉成的 "null" 文字節點 */
export const strayNullTexts = (page) => page.evaluate(() => {
    const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) if (w.currentNode.nodeValue.trim() === 'null') out.push(w.currentNode.parentElement?.closest('[id]')?.id || w.currentNode.parentElement?.tagName);
    return out;
});

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** 頁面水平溢出：回傳超出視窗寬度的可見元素（最多 5 個） */
export const overflow = (page) => page.evaluate(() => {
    const W = document.documentElement.clientWidth; const out = [];
    if (document.documentElement.scrollWidth > W + 1) out.push(`document ${document.documentElement.scrollWidth}>${W}`);
    for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (!r.width || getComputedStyle(el).visibility === 'hidden') continue;
        // .zoo-view：園區舞台本身 overflow:hidden，裡面的雲、角色在放大或飄出畫面時會被裁切，不會造成頁面捲動（舞台外框仍照常檢查）
        if (el.closest('.table-wrap, .hw-matrix-wrap, .modal:not(.visible), #fx-layer, #confetti-container, canvas, .col-scene, .zoo-view, svg')) continue;
        // 收合的 <details> 裡面（summary 以外）不會畫出來，也不會造成捲動；Firefox 改視窗寬度後還會回報舊版面的方框（BUG-044）
        const shut = el.closest('details:not([open])'); if (shut && shut !== el && !el.closest('summary')) continue;
        // 固定定位的提示（徽章 toast、通知）平常停在畫面外等待滑入，不會造成頁面捲動
        let fixed = false; for (let a = el; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).position === 'fixed' && !a.classList.contains('modal')) { fixed = true; break; }
        if (fixed) continue;
        if (r.right > W + 1) out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].join('.')} right=${Math.round(r.right)}`);
        if (out.length >= 5) break;
    }
    return out;
});
// Wait for actual finite screen fades, rather than assuming wall-clock sleep
// means a loaded WebKit compositor has presented its final opacity frame.
export const settleScreenTransitions = (page) => page.evaluate(async () => {
    await Promise.all(document.getAnimations().filter(a =>
        a.effect?.target?.matches?.('.app-screen.active, .tab-content.active')
        && Number.isFinite(a.effect.getComputedTiming().endTime)
    ).map(a => a.finished));
});

export const axe = async (page, include) => {
    await settleScreenTransitions(page);
    await page.addScriptTag({ content: AXE });
    return page.evaluate(async (inc) => {
        const r = await window.axe.run(inc ? { include: [inc] } : document, { resultTypes: ['violations'], rules: { 'color-contrast': { enabled: true } } });
        return r.violations.filter(v => ['critical', 'serious'].includes(v.impact)).map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0]?.target?.join(' '), detail: v.nodes[0]?.any?.[0]?.message || '' }));
    }, include || null);
};

