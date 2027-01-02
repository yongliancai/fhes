// v6.2 學生系統（真瀏覽器）：教師端連線學生系統、發帳號、發布；學生登入、改密碼、看資料、照顧動物。
// 後端是真正的 server/src/app.mjs（記憶體資料庫），Google 公開金鑰換成本次測試的金鑰；全部合成資料。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, teardown, openApp, createClass, shot, overflow, axe, OUT, ENGINE, testTls, importFile } from './helpers.mjs';
import { writeFileSync } from 'node:fs';
import { buildApp } from '../server/src/app.mjs';
import { openDb } from '../server/src/db.mjs';
import { GOOGLE_CLIENT_ID } from '../src/config.js';
import { signJwt, basePayload, fakeGisScript, TEACHER_B, TEACHER_A, ADMIN } from '../tests/helpers/fake-google.mjs';
import { buildClassProjection, projectionHash } from '../src/core/student-projection.js';
import { buildFixture, classData } from '../tests/helpers/v62-fixture.mjs';
import { ACCESSORIES, HAIRSTYLES, SKIN_COLORS, TOP_COLORS, BOTTOM_COLORS, accessoryById } from '../src/data/avatar-catalog.js';
import { ROOT } from './helpers.mjs';
import { join } from 'node:path';
import { createHash, webcrypto } from 'node:crypto';
import { request as httpsRequest } from 'node:https';

const apis = {};
/** google：P3 學生 Google 登入打開的另一台 API（其他測試用的預設 API 維持關閉，CSP 不變） */
const startApi = async (teacherOrigin, { google = false } = {}) => {
    const name = google ? 'google' : 'plain';
    if (apis[name]) return apis[name];
    const { keys } = await setup();
    const config = { clientId: GOOGLE_CLIENT_ID, teacherOrigins: [teacherOrigin], teacherAllow: ['@example.test'], studentOrigins: [], ipSalt: 'e2e-salt-0123456789', cookieSecure: true, staticRoot: ROOT, adminEmails: [ADMIN.email], studentGoogle: google };
    const db = openDb(':memory:');
    // HTTPS（自簽）：和正式環境一樣用 __Host- + Secure Cookie；WebKit 在 http 不保存 Secure Cookie
    const app = buildApp({ db, config, jwks: async () => keys.jwks, https: testTls() });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const url = `https://127.0.0.1:${app.server.address().port}`;
    config.studentOrigins.push(url);
    apis[name] = { app, db, url, keys };
    return apis[name];
};
after(async () => { for (const a of Object.values(apis)) await a.app.close(); await teardown(); });

/** 用測試金鑰簽一張「老師乙」的 Google ID token，直接呼叫 API 發布含有惡意字串的合成班級（測 XSS 與園區） */
/** 另一位合成老師：同一位老師每天最多開 10 個新班（LIMITS.classesPerDay），測試多的話分給不同老師 */
const TEACHER_C = Object.freeze({ sub: '100000000000000000003', email: 'teacher.c@example.test', name: '測試老師丙' });
const seedViaApi = async (A, mutate = (fx) => fx, { name = '合成甲班', account = TEACHER_B } = {}) => {
    const priv = await webcrypto.subtle.importKey('jwk', A.keys.goodPrivateJwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const nonce = `e2e-nonce-${Date.now()}`;
    const credential = await signJwt(priv, basePayload({ account, clientId: GOOGLE_CLIENT_ID, nonce }));
    // Node 端直接呼叫測試 API：只信任這次產生的自簽憑證（不關閉憑證檢查）
    const call = (method, path, body, token) => new Promise((ok, bad) => {
        const req = httpsRequest(A.url + path, { method, ca: testTls().cert, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } }, (res) => {
            let data = ''; res.setEncoding('utf8'); res.on('data', (c) => { data += c; }); res.on('end', () => ok({ status: res.statusCode, json: JSON.parse(data || '{}') }));
        });
        req.on('error', bad); if (body) req.write(JSON.stringify(body)); req.end();
    });
    const { json: { token } } = await call('POST', '/api/teacher/session', { credential, nonce });
    const fx = mutate(buildFixture());
    fx.classes.find(c => c.id === 'cls-a').name = name;          // 發布時班名以投影為準
    const made = await call('POST', '/api/teacher/classes', { localClassId: `cls-a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name }, token);
    assert.equal(made.status, 200, `create class: ${JSON.stringify(made.json)}`);
    const { classKey } = made.json;
    const projection = buildClassProjection(classData(fx, 'cls-a'), { today: new Intl.DateTimeFormat('sv', { timeZone: 'Asia/Taipei' }).format(new Date()) });
    const created = (await call('POST', `/api/teacher/classes/${classKey}/accounts`, { students: projection.students.map(s => ({ localStudentId: s.studentId })) }, token)).json.created;
    const pub = await call('PUT', `/api/teacher/classes/${classKey}/projection`, { version: Date.now(), hash: await projectionHash(projection), projection }, token);
    assert.equal(pub.status, 200);
    return { accounts: new Map(created.map(a => [a.localStudentId, a])), classKey, token, call };
};

/** 學生端：獨立的瀏覽器 context（不同的人、不同的裝置） */
const openStudent = async (A, { viewport = { width: 390, height: 844 }, bypassCSP = false, hash = '', gis = false } = {}) => {
    const { browser } = await setup();
    // Firefox 沒有手機模擬（isMobile 會直接丟錯）：一樣用手機尺寸的視窗檢查版面，只是不開 isMobile
    const mobile = viewport.width < 600;
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport, locale: 'zh-TW', timezoneId: 'Asia/Taipei', bypassCSP, hasTouch: mobile, ...(ENGINE === 'firefox' ? {} : { isMobile: mobile }) });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
    // P3：假的 Google 登入元件（在瀏覽器裡用本次測試的金鑰簽 ID token；伺服器照樣驗簽、nonce、防重放）。後註冊的路由優先
    if (gis) { const { keys } = await setup(); await context.route('https://accounts.google.com/gsi/client', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: fakeGisScript(keys) })); }
    const page = await context.newPage();
    const errors = [];
    // WebKit：Playwright 截圖時會注入一段 <style>，被頁面的嚴格 CSP 擋下並印出「Refused to apply a stylesheet」。
    // 那不是 App 的行為：只在截圖進行中、只在 WebKit、只略過這一句；其他任何錯誤（包括截圖以外的 CSP 違規）照樣算失敗。
    let shooting = false;
    page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    page.on('console', m => {
        if (m.type() !== 'error') return;
        if (shooting && ENGINE === 'webkit' && /^Refused to apply a stylesheet/.test(m.text())) return;
        errors.push(`console: ${m.text()}`);
    });
    const snap = async (name) => { shooting = true; try { await shot(page, name); await page.waitForTimeout(100); } finally { shooting = false; } };
    await page.goto(`${A.url}/student.html${hash}`);
    return { page, context, errors, snap };
};
// CI 的 Linux Firefox 完全沒有 WebGL：3D 測試在那裡改查「退回 2D」（和 avatar-lab.e2e.mjs 一樣）
const hasWebGL = (page) => page.evaluate(() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } });
const studentLogin = async (page, username, password) => {
    await page.fill('#stu-user', username); await page.fill('#stu-pass', password);
    await page.click('.stu-login button[type="submit"]');
};
const changePassword = async (page, current, next) => {
    await page.waitForSelector('#stu-new');
    await page.fill('#stu-cur', current); await page.fill('#stu-new', next); await page.fill('#stu-new2', next);
    await page.click('.stu-login button[type="submit"]');
};

test('human-approved adult dog and puppy display real production pixels in the student zoo on desktop and phone', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const account = { sub: '100000000000000000009', email: 'teacher.art@example.test', name: '合成美術驗收老師' };
    const hashes = {
        adult: '63cfd2e5838fd9fa893c79f0a39459873c5d2159ef74c16d22be2a8c9c436cdb',
        young: 'b50ebfedace74744c27211318014f3ec2780dd29a576d319ba9b268597178525',
    };
    for (const stage of ['young', 'adult']) {
        const seeded = await seedViaApi(A, fx => {
            fx.events = [];
            fx.xpEvents = stage === 'adult' ? [{ id: 'art-adult-xp', classId: 'cls-a', scope: 'group', scopeId: 1, delta: 45, ts: Date.now(), voided: false }] : [];
            fx.grants.push({ id: 'g|cls-a|group|1|fantasy-12', classId: 'cls-a', ownerType: 'group', ownerId: 1, itemId: 'fantasy-12', special: false, source: 'xp', cost: 20, note: '', acquiredAt: Date.now(), revoked: false, revokeNote: '' });
            return fx;
        }, { name: `合成狗圖驗收 ${stage}`, account });
        const acc = seeded.accounts.get('cls-a-s1');
        const S = await openStudent(A, { viewport: { width: 1280, height: 900 } });
        try {
            await studentLogin(S.page, acc.username, acc.initialPassword);
            await changePassword(S.page, acc.initialPassword, 'Art-Garden-2026');
            await S.page.click('.stu-tab[data-tab="zoo"]');
            const href = `assets/creatures/land-02_${stage}.webp`;
            const image = S.page.locator(`.stu-scene .scene-actor image[href="${href}"]`);
            await image.waitFor({ state: 'visible' });
            const response = await S.context.request.get(`${A.url}/${href}`);
            assert.equal(response.status(), 200);
            assert.equal(createHash('sha256').update(await response.body()).digest('hex'), hashes[stage], 'actual served image matches human-reviewed bytes');
            const backdrop = S.page.locator('.stu-scene .scene-backdrop');
            await backdrop.waitFor({ state: 'visible' });
            assert.equal(await backdrop.getAttribute('href'), 'assets/creatures/bg-land.webp');
            const bgResponse = await S.context.request.get(A.url + '/assets/creatures/bg-land.webp');
            assert.equal(bgResponse.status(), 200);
            assert.equal(createHash('sha256').update(await bgResponse.body()).digest('hex'), '6ca948f7748469986c49d551398d5e849aebeaf882264b6816df27f6fef7ca18', 'served background matches user-approved f2373aa bytes');
            assert.deepEqual(await backdrop.evaluate(async el => { const im = new Image(); im.src = el.getAttribute('href'); await im.decode(); return [im.naturalWidth, im.naturalHeight]; }), [1920, 864]);
            assert.equal(await backdrop.evaluate(el => Boolean(el.compareDocumentPosition(el.closest('svg.scene').querySelector('.scene-creatures')) & Node.DOCUMENT_POSITION_FOLLOWING)), true, 'backdrop stays behind the animals');
            assert.equal(await S.page.locator('.stu-scene .scene-actor .creature-img').count(), 3, 'approved cat, dog and fantasy-12 use images');
            assert.equal(await S.page.locator('.stu-scene .scene-actor .creature:not(.creature-img)').count(), 0, 'every granted animal now has approved art');
            for (const [device, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 375, height: 812 }]]) {
                await S.page.setViewportSize(viewport);
                // The animal bobs continuously; scroll its stationary scene, then assert actual image visibility.
                await S.page.locator('.stu-scene').scrollIntoViewIfNeeded();
                const visible = await image.evaluate(async el => {
                    const probe = new Image(); probe.src = el.getAttribute('href'); await probe.decode();
                    const box = el.getBoundingClientRect();
                    let shown = true;
                    for (let node = el; node instanceof Element; node = node.parentElement) {
                        const css = getComputedStyle(node);
                        if (css.display === 'none' || css.visibility === 'hidden' || Number(css.opacity) === 0) shown = false;
                    }
                    return { size: [probe.naturalWidth, probe.naturalHeight], shown, width: box.width, height: box.height, inViewport: box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth };
                });
                assert.deepEqual(visible.size, [512, 512]);
                assert.ok(visible.shown && visible.inViewport && visible.width > 20 && visible.height > 20, JSON.stringify(visible));
                const proportions = await image.evaluate(el => {
                    const dog = el.getBoundingClientRect(), bg = document.querySelector('.stu-scene .scene-backdrop').getBoundingClientRect();
                    return { dogHeight: dog.height / bg.height, foot: (dog.bottom - bg.top) / bg.height, aspect: bg.width / bg.height };
                });
                assert.ok(Math.abs(proportions.aspect - 20 / 9) < 0.01);
                assert.ok(Math.abs(proportions.dogHeight - (stage === 'young' ? 0.74 / 3 : 1 / 3)) < 0.01, JSON.stringify(proportions));
                assert.ok(proportions.foot > 0.75 && proportions.foot < 0.95, 'dog feet remain in the foreground ground area');
                assert.deepEqual(await overflow(S.page), []);
                await S.snap(`approved-dog-${stage}-${device}-${ENGINE}`);
                await S.snap(`approved-bg-land-${stage}-${device}-${ENGINE}`);
            }
            assert.deepEqual(S.errors.filter(e => !/status of 401/.test(e)), []);
        } finally { await S.context.close(); }
    }
});

test('unapproved worlds keep SVG habitats and a failed approved backdrop leaves its SVG fallback visible', async () => {
    const { url, browser } = await setup();
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
        await page.goto(url + 'tests/fixtures/backup-v4.json');
        const result = await page.evaluate(async () => {
            const { sceneSVG } = await import('/src/art/scenes.js');
            const plain = sceneSVG('land', { backdrops: [] }).svg;
            // A world missing from the approved backdrop list keeps its SVG habitat; every world now has an approved backdrop.
            const unlisted = sceneSVG('ocean', { backdrops: ['land'] }).svg;
            const ocean = sceneSVG('ocean').svg;
            return { plainImages: plain.querySelectorAll('image').length, unlistedImages: unlisted.querySelectorAll('image').length, oceanImages: ocean.querySelectorAll('image').length, hasOriginalGround: plain.querySelectorAll('path').length > 0 };
        });
        assert.deepEqual(result, { plainImages: 0, unlistedImages: 0, oceanImages: 1, hasOriginalGround: true });
        await context.route('**/assets/creatures/bg-land.webp', route => route.abort());
        await page.evaluate(async () => { const { sceneSVG } = await import('/src/art/scenes.js'); document.body.replaceChildren(sceneSVG('land').svg); });
        assert.ok(await page.locator('svg.scene > path').count() > 0, 'original SVG ground remains beneath a failed image');
        assert.equal(await page.locator('svg.scene > path').first().isVisible(), true);
    } finally { await context.close(); }
});

test('teacher: connect, issue accounts (shown once), publish; student: first login, password change, sees only own data', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const t = await openApp({ studentApi: A.url });
    const { page } = t;
    await createClass(page, '合成學生系統班', 3);
    await page.waitForSelector('#student-system-btn:not([hidden])');
    await page.click('#student-system-btn');
    await page.waitForSelector('#student-status[data-status="ok"]', { timeout: 10000 });
    await page.click('#stu-create-all');
    await page.waitForSelector('.stu-new');
    const slips = await page.$$eval('.stu-new tbody tr', rows => rows.map(r => [...r.children].map(td => td.textContent)));
    assert.equal(slips.length, 3);
    const [seat1, , username1, password1] = slips[0];
    assert.equal(seat1, '1'); assert.match(username1, /^[a-z]{3}\d{4}$/); assert.match(password1, /^[a-z2-9]{5}-[a-z2-9]{5}$/);
    await shot(page, 'v62-teacher-accounts');
    await page.click('#stu-publish');
    await page.waitForFunction(() => /上次發布：\d/.test(document.querySelector('#stu-published-at')?.textContent || ''));
    // 關閉後初始密碼從畫面與 DOM 消失
    await page.click('#student-modal .modal-actions .btn');
    assert.equal(await page.locator('text=' + password1).count(), 0, 'initial password is gone after closing');
    assert.equal(t.errors.length, 0, t.errors.join('\n'));
    // 教師端沒有把學生系統的 token 寫進任何儲存空間
    const stored = await page.evaluate(() => JSON.stringify({ ls: { ...localStorage }, ss: { ...sessionStorage }, ck: document.cookie }));
    assert.ok(!/token|Bearer/i.test(stored.replace(/fhes_google_client_id/g, '')), stored);

    const S = await openStudent(A);
    await studentLogin(S.page, username1, password1);
    const pwResponse = S.page.waitForResponse(r => r.url().endsWith('/api/student/password'));
    await changePassword(S.page, password1, 'Moon-Garden-77');
    const setCookie = (await (await pwResponse).allHeaders())['set-cookie'] || '';
    await S.page.waitForSelector('.stu-stats');
    assert.equal(await S.page.textContent('h2'), '1號，你好！');
    assert.deepEqual(await S.page.$$eval('.stu-stat-num', n => n.map(x => x.textContent)), ['0', '0', '0']);
    // 瀏覽器裡沒有任何資料：只有 HttpOnly Cookie（JS 讀不到）
    const storage = await S.page.evaluate(async () => ({ ls: localStorage.length, ss: sessionStorage.length, ck: document.cookie, idb: (await indexedDB.databases?.())?.length || 0 }));
    assert.deepEqual(storage, { ls: 0, ss: 0, ck: '', idb: 0 });
    const cookies = await S.context.cookies();
    assert.equal(cookies.length, 1); assert.equal(cookies[0].name, '__Host-fhes_sid');
    assert.ok(cookies[0].httpOnly && cookies[0].secure, JSON.stringify({ ...cookies[0], value: '(hidden)' }));
    // 伺服器送出的 Cookie 一定是 SameSite=Strict（三個瀏覽器都檢查回應標頭）
    assert.match(setCookie, /^__Host-fhes_sid=[^;]+;.*SameSite=Strict/i, 'Set-Cookie has SameSite=Strict');
    assert.match(setCookie, /HttpOnly/i); assert.match(setCookie, /Secure/i); assert.match(setCookie, /Path=\//i); assert.doesNotMatch(setCookie, /Domain=/i);
    // Cookie 儲存區回報的 SameSite：Playwright WebKit（2026-11-27 在 Windows 確認）把收到的 Strict 回報成 "None"；上面已用回應標頭驗證，其他瀏覽器另外再查儲存區
    if (ENGINE !== 'webkit') assert.equal(cookies[0].sameSite, 'Strict');
    await S.snap('v62-student-growth-mobile');
    // 老師停用 → 學生下一次操作就回到登入畫面
    await page.click('#student-system-btn');
    const row = page.locator('.stu-table tbody tr').first();
    await row.locator('button:text("停用")').click();
    await page.waitForSelector('.stu-table tbody tr >> text=已停用');
    await S.page.click('.stu-tab[data-tab="homework"]');
    await S.page.waitForSelector('#stu-user');
    assert.ok(await S.page.isVisible('text=登入已經過期'));
    assert.deepEqual(S.errors.filter(e => !/401|Failed to load resource/.test(e)), []);
    await S.context.close(); await t.close();
});

test('批次 A: a student sees their own homework hearts — how many, which homework and why (未繳交／未訂正)', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const heart = (id, targetId, date) => ({ id, classId: 'cls-a', targetType: 'student', targetId, kind: 'heart', delta: 1, ts: Date.parse(`${date}T09:00:00+08:00`), date, reason: '作業逾期', source: 'hw-auto', undone: false, status: 'confirmed', session: '其他', recordedBy: 'teacher' });
    const seeded = await seedViaApi(A, (fx) => {
        const d = new Intl.DateTimeFormat('sv', { timeZone: 'Asia/Taipei' }).format(new Date());
        fx.hwEvents.push({ id: 'h9', classId: 'cls-a', assignmentId: 'hw-a2', studentId: 'cls-a-s2', field: 'submission', value: 'submitted', prevIds: [], ts: 1, date: '2026-11-20' },
            { id: 'h10', classId: 'cls-a', assignmentId: 'hw-a2', studentId: 'cls-a-s2', field: 'correction', value: 'needs', prevIds: [], ts: 2, date: '2026-11-20' });
        fx.events.push(heart('hwheart|h3|1', 'cls-a-s2', d), heart('hwheart|h3|2', 'cls-a-s2', d), heart('hwheart|h10|1', 'cls-a-s2', d), heart('manual-x', 'cls-a-s1', d));
        fx.events.at(-1).source = undefined;
        return fx;
    }, { name: '合成愛心班', account: TEACHER_C });
    const acc = seeded.accounts.get('cls-a-s2');
    const S = await openStudent(A);
    await studentLogin(S.page, acc.username, acc.initialPassword);
    await changePassword(S.page, acc.initialPassword, 'Heart-River-2026');
    await S.page.waitForSelector('.stu-stats');
    assert.match(await S.page.textContent('[data-hw-hearts]'), /近 60 天作業愛心紀錄：3 筆/);
    await S.page.click('.stu-tab[data-tab="homework"]');
    await S.page.waitForSelector('.stu-hw-hearts');
    assert.equal(await S.page.textContent('.stu-hw-hearts h3'), '❤️ 近 60 天作業愛心紀錄');
    assert.equal(await S.page.textContent('.stu-heart-note'), '老師消除愛心不會從紀錄中移除');
    assert.equal(await S.page.textContent('.stu-heart-count'), '共 3 筆');
    const rows = await S.page.$$eval('.stu-heart', li => li.map(x => [x.dataset.reason, x.textContent]));
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map(r => r[0]).sort(), ['missing', 'missing', 'needs']);
    assert.ok(rows.some(r => /國語隨堂 1/.test(r[1]) && /未繳交/.test(r[1])) && rows.some(r => /國語隨堂 2/.test(r[1]) && /未訂正/.test(r[1])), JSON.stringify(rows));
    assert.deepEqual(await overflow(S.page), [], 'fits on a phone');
    await S.snap('batchA-student-hearts');
    assert.deepEqual(S.errors.filter(e => !/401|Failed to load resource/.test(e)), [], 'only the expected 401 before signing in');
    await S.context.close();
});

test('批次 D: a student sees the two accounts and only their own collection', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const seeded = await seedViaApi(A, (fx) => {
        const g = (sid, itemId, cost) => ({ id: `g|cls-a|student|${sid}|${itemId}`, classId: 'cls-a', ownerType: 'student', ownerId: sid, itemId, special: false, source: 'points', cost, note: '', acquiredAt: Date.now(), revoked: false, revokeNote: '' });
        fx.events.push({ ...fx.events[0], id: 'e-pc', delta: 30, ts: fx.events[0].ts + 1 });
        fx.grants.push(g('cls-a-s1', 'land-01', 10), g('cls-a-s1', 'ocean-06', 20), g('cls-a-s2', 'sky-01', 5));
        return fx;
    }, { name: '合成收藏班', account: { sub: '100000000000000000019', email: 'teacher.pc@example.test', name: '合成收藏老師' } });
    const acc = seeded.accounts.get('cls-a-s1');
    const S = await openStudent(A);
    try {
    await studentLogin(S.page, acc.username, acc.initialPassword);
    await changePassword(S.page, acc.initialPassword, 'Pet-River-2026');
    await S.page.waitForSelector('.stu-mine');
    assert.deepEqual([await S.page.textContent('[data-account="gift"]'), await S.page.textContent('[data-account="collection"]')], ['33', '5'], 'gift −2, collection −30');
    assert.deepEqual(await S.page.$$eval('.stu-mine-item', n => n.map(x => x.dataset.item)), ['land-01', 'ocean-06']);
    assert.ok(await S.page.$$eval('.stu-mine-item strong', n => n.every(x => x.textContent.trim())));
    assert.deepEqual(await overflow(S.page), [], 'fits on a phone');
    // 圖真的載入（嚴格 CSP 之下）
    assert.deepEqual(await S.page.$$eval('.stu-mine-item image', async n => Promise.all(n.map(async el => { const im = new Image(); im.src = el.getAttribute('href'); await im.decode(); return im.naturalWidth > 0; }))), [true, true]);
    await S.snap('batchD-student-collection');
    assert.deepEqual(S.errors.filter(e => !/401|Failed to load resource/.test(e)), []);
    } finally { await S.context.close(); }
    const X = await openStudent(A, { bypassCSP: true });          // axe 要注入腳本，只有這個 context 略過 CSP
    try {
        await studentLogin(X.page, acc.username, 'Pet-River-2026');
        await X.page.waitForSelector('.stu-mine');
        assert.deepEqual(await axe(X.page), []);
    } finally { await X.context.close(); }
});

test('批次 D: with an old server the teacher still publishes, sees the notice, and it disappears after the server is updated', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const t = await openApp({ studentApi: A.url, account: { sub: '100000000000000000029', email: 'teacher.old@example.test', name: '合成舊主機老師' } });
    const { page } = t; let old = true; const puts = [];
    try {
        // 舊後端的回應：學生多了不認得的欄位 → 400，明細只有 students[N]；其他請求交給真的 API
        await t.context.route('**/projection', async (route) => {
            const req = route.request(); if (req.method() !== 'PUT') return route.fallback();
            const has = req.postDataJSON().projection.students.map(s => 'personalCollection' in s); puts.push(has.some(Boolean));
            if (!old || !has.some(Boolean)) return route.fallback();
            return route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': new URL(url).origin }, body: JSON.stringify({ error: 'invalid_projection', message: '發布的資料格式不正確', details: has.map((_, i) => `students[${i}]`) }) });
        });
        await createClass(page, '合成舊主機班', 2);
        await page.click('#student-system-btn');
        await page.waitForSelector('#student-status[data-status="ok"]', { timeout: 10000 });
        await page.click('#stu-publish');
        await page.waitForSelector('#stu-personal-hidden');
        assert.match(await page.textContent('#stu-personal-hidden'), /學生端主機尚未更新，個人收藏暫不顯示/);
        assert.match(await page.textContent('#stu-published-at'), /上次發布：\d/);
        assert.equal(await page.textContent('#student-msg'), '', 'not shown as a failure');
        assert.deepEqual(puts, [true, false]);
        await page.locator('#stu-personal-hidden').scrollIntoViewIfNeeded(); await shot(page, 'batchD-teacher-old-server');
        old = false;
        await page.click('#stu-publish');
        await page.waitForSelector('#stu-personal-hidden', { state: 'detached' });
        assert.deepEqual(puts, [true, false, true]);
        assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
});

test('student zoo: care is decided by the server (3 per day), names with HTML stay text, CSP holds, mobile layout fits', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const evil = '<img src=x onerror="window.__pwned=1">小明';
    const seeded = await seedViaApi(A, (fx) => { fx.students[0].name = evil; fx.hwAssignments[0].title = '<script>window.__pwned=2</script>作業'; return fx; });
    const acc = seeded.accounts.get('cls-a-s1');
    const S = await openStudent(A);
    await studentLogin(S.page, acc.username, acc.initialPassword);
    await changePassword(S.page, acc.initialPassword, 'Star-River-2026');
    await S.page.waitForSelector('.stu-stats');
    assert.equal(await S.page.textContent('h2'), `${evil}，你好！`, 'name rendered as text');
    assert.deepEqual(await S.page.$$eval('.stu-stat-num', n => n.map(x => x.textContent)), ['3', '5', '5']);
    // BUG-031：很長、沒有空白的姓名不能把手機頁面撐寬（CI 的 Linux 字型在 390px 就超出；這裡用 320px 在每個平台都抓得到）
    assert.deepEqual(await overflow(S.page), [], 'growth page fits at 390px');
    await S.page.setViewportSize({ width: 320, height: 700 });
    assert.deepEqual(await overflow(S.page), [], 'growth page fits at 320px');
    await S.page.click('.stu-tab[data-tab="homework"]');
    await S.page.waitForSelector('.stu-hw');
    assert.match(await S.page.textContent('.stu-hw-alert'), /你有 1 項要訂正/, 'v6.4 reminder at the top of 我的作業');
    assert.deepEqual(await overflow(S.page), [], 'homework page fits at 320px');
    await S.page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await S.page.isVisible('.stu-badge[data-state="submitted"]:text("繳交")'));
    assert.ok(await S.page.isVisible('.stu-badge[data-state="needs"]:text("未訂正")'), 'v6.2 four simple states');
    await S.page.click('.stu-chip:text("未訂正")');
    assert.equal(await S.page.locator('.stu-hw').count(), 1);
    await S.page.click('.stu-tab[data-tab="zoo"]');
    await S.page.waitForSelector('.stu-scene svg .scene-actor');
    assert.equal(await S.page.locator('.scene-actor').count(), 2, 'only group 1 animals (revoked one hidden)');
    await S.page.focus('.scene-actor >> nth=0'); await S.page.keyboard.press('Enter');   // 鍵盤也能選動物（動物一直在動，滑鼠點擊等不到「靜止」）
    const results = [];
    for (let i = 0; i < 4; i++) {
        await S.page.evaluate(() => document.querySelector('.stu-care-panel .stu-note')?.remove());
        await S.page.click('.stu-care-actions button[data-action="feed"]');
        await S.page.waitForSelector('.stu-care-panel .stu-note');
        results.push(await S.page.textContent('.stu-care-panel .stu-note'));
    }
    assert.ok(results.slice(0, 3).every(t => t.includes('+1')), results.join(' | '));
    assert.ok(results[3].includes('不計入'));
    assert.ok(await S.page.isVisible('text=今天的照顧次數用完了'));
    assert.ok(await S.page.isVisible('text=小組累計照顧 3 次'));
    assert.equal(await S.page.evaluate(() => window.__pwned), undefined, 'no injected script ran');
    assert.deepEqual(await overflow(S.page), []);
    await S.snap('v62-student-zoo-mobile');
    const cspViolations = S.errors.filter(e => /Content Security Policy|Refused to/.test(e));
    assert.deepEqual(cspViolations, [], 'the page works under the strict CSP');
    // 第一次開頁面時 /api/student/me 回 401（還沒登入）是預期的；瀏覽器會把它印成 console 錯誤。其他錯誤一律不允許。
    assert.deepEqual(S.errors.filter(e => !/status of 401/.test(e)), []);
    // 伺服器確實只記了 3 次
    assert.equal(A.db.prepare('SELECT COUNT(*) n FROM group_care_events WHERE slot IS NOT NULL').get().n, 3);
    await S.context.close();
});

test('小老師: teacher marks a helper, the helper registers a classmate on a phone, the teacher app receives it as homework events', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const t = await openApp({ studentApi: A.url });
    const { page } = t;
    await createClass(page, '合成小老師班', 3);
    await page.click('.nav-tab[data-tab="homework"]');
    await page.click('#hw-view-toggle');
    await page.click('#hw-add');
    await page.selectOption('#hw-f-type', { label: '國習' });
    await page.fill('#hw-f-title', 'L7 小老師測試');
    await page.click('#hw-f-ok');
    await page.waitForSelector('.hw-card:has(.hw-title:text-is("L7 小老師測試"))');
    // 發帳號、指定 2 號為小老師、發布
    await page.click('.nav-tab[data-tab="students"]');
    await page.click('#student-system-btn');
    await page.waitForSelector('#student-status[data-status="ok"]', { timeout: 10000 });
    await page.click('#stu-create-all');
    await page.waitForSelector('.stu-new');
    const slips = await page.$$eval('.stu-new tbody tr', rows => rows.map(r => [...r.children].map(td => td.textContent)));
    const [, , helperUser, helperPass] = slips[1];
    await page.locator('.stu-accounts tbody tr').nth(1).locator('input.stu-helper').check();
    await page.waitForFunction(() => /設為小老師/.test(document.body.textContent));
    await page.click('#stu-publish');
    await page.waitForFunction(() => /上次發布：\d/.test(document.querySelector('#stu-published-at')?.textContent || ''));
    await page.click('#student-modal .modal-actions .btn');

    const S = await openStudent(A);
    await studentLogin(S.page, helperUser, helperPass);
    await changePassword(S.page, helperPass, 'Helper-Tree-58');
    await S.page.click('.stu-tab[data-tab="helper"]');
    await S.page.waitForSelector('.stu-reg-list .stu-reg');
    assert.equal(await S.page.locator('.stu-reg').count(), 3);
    assert.equal(await S.page.locator('.stu-reg').nth(1).locator('button').count(), 0, 'no buttons on the helper\'s own row');
    assert.ok(await S.page.isVisible('text=自己的作業請交給老師登記'));
    await S.page.locator('.stu-reg').nth(0).locator('button[data-state="missing"]').click();
    await S.page.waitForSelector('.stu-reg >> nth=0 >> .stu-badge:text("未繳交")');
    await S.page.locator('.stu-reg').nth(2).locator('button[data-state="needs"]').click();
    await S.page.waitForSelector('.stu-reg >> nth=2 >> .stu-badge:text("未訂正")');
    assert.deepEqual(await overflow(S.page), []);
    await S.snap('v62-helper-register-mobile');
    const text = await S.page.textContent('#stu-body');
    assert.ok(!/分數|愛心|XP/.test(text), 'the helper screen shows no scores or hearts');
    assert.equal(A.db.prepare('SELECT COUNT(*) n FROM hw_registrations').get().n, 2);

    // 教師端收取 → 變成老師的作業紀錄（記錄是小老師登記的）
    await page.click('.nav-tab[data-tab="students"]');
    await page.click('#student-system-btn');
    await page.waitForSelector('#stu-pull');
    await page.click('#stu-pull');
    await page.waitForFunction(() => /收到小老師登記 2 筆/.test(document.body.textContent));
    await page.click('#student-modal .modal-actions .btn');
    await page.click('.nav-tab[data-tab="homework"]');
    await page.click('#hw-view-toggle');
    await page.waitForSelector('.hw-matrix');
    const cells = await page.$$eval('.hw-matrix tbody .hw-cell', b => b.map(x => x.textContent));
    assert.match(cells[0], /未繳交/); assert.match(cells[1], /未登記/); assert.match(cells[2], /未訂正/);
    await page.locator('.hw-matrix tbody .hw-cell').first().click();
    await page.click('#hw-cell-modal .hw-hist summary');
    assert.match(await page.textContent('#hw-cell-modal .hw-hist'), /小老師 2號登記/);
    await page.click('#hw-cell-modal .modal-actions .btn');
    // 再收一次不會重複
    await page.click('.nav-tab[data-tab="students"]');
    await page.click('#student-system-btn');
    await page.click('#stu-pull');
    await page.waitForFunction(() => /沒有新的小老師登記/.test(document.body.textContent));
    await page.click('#student-modal .modal-actions .btn');
    // 老師取消小老師 → 學生下一次操作就沒有權限，分頁消失
    await page.click('#student-system-btn');
    await page.locator('.stu-accounts tbody tr').nth(1).locator('input.stu-helper').uncheck();
    await page.waitForFunction(() => /不再是小老師/.test(document.body.textContent));
    await S.page.locator('.stu-reg').nth(0).locator('button[data-state="submitted"]').click();
    await S.page.waitForSelector('text=老師已經取消你的小老師身分');
    assert.equal(await S.page.locator('.stu-tab[data-tab="helper"]').count(), 0);
    assert.deepEqual(S.errors.filter(e => !/status of (401|403)/.test(e)), []);
    assert.deepEqual(t.errors, []);
    await S.context.close(); await t.close();
});

/** Node 端扮演學生（帶 Cookie、CSRF、Origin）；只信任這次的自簽憑證 */
const studentClient = (A) => {
    let cookie = ''; let csrf = '';
    const call = (method, path, body) => new Promise((ok, bad) => {
        const req = httpsRequest(A.url + path, { method, ca: testTls().cert, headers: { 'content-type': 'application/json', origin: A.url, ...(cookie ? { cookie } : {}), ...(csrf ? { 'x-fhes-csrf': csrf } : {}) } }, (res) => {
            const sc = res.headers['set-cookie']?.find(c => c.startsWith('__Host-fhes_sid=')); if (sc) cookie = sc.split(';')[0];
            let data = ''; res.setEncoding('utf8'); res.on('data', (c) => { data += c; });
            res.on('end', () => { const json = JSON.parse(data || '{}'); if (json.csrf) csrf = json.csrf; ok({ status: res.statusCode, json }); });
        });
        req.on('error', bad); if (body) req.write(JSON.stringify(body)); req.end();
    });
    return { call, async signInAndChange(username, password, next) { await call('POST', '/api/student/login', { username, password }); const r = await call('POST', '/api/student/password', { currentPassword: password, newPassword: next }); assert.equal(r.status, 200, JSON.stringify(r.json)); } };
};

test('P2 teacher: invitation with QR; a join request is approved by choosing the local student; D3 reset buttons; remove from class', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const t = await openApp({ studentApi: A.url });
    const { page } = t;
    await createClass(page, '合成邀請班', 3);
    await page.click('#student-system-btn');
    await page.waitForSelector('#student-status[data-status="ok"]', { timeout: 10000 });
    await page.click('#stu-create-all');
    await page.waitForSelector('.stu-new');
    const slips = await page.$$eval('.stu-new tbody tr', rows => rows.map(r => [...r.children].map(td => td.textContent)));
    // 1 號登入過（D3：老師只能送重設申請）；2 號還沒（老師可以重發）
    const s1 = studentClient(A); await s1.signInAndChange(slips[0][2], slips[0][3], 'Comet-Field-41');
    await page.click('#student-modal .modal-actions .btn');
    await page.click('#student-system-btn');
    const row = (n) => page.locator('.stu-accounts tbody tr').nth(n);
    await row(0).locator('button[data-action="reset-request"]').waitFor();
    assert.equal(await row(0).locator('button[data-action="reset"]').count(), 0, 'no direct reset after the first sign-in');
    assert.equal(await row(1).locator('button[data-action="reset"]').count(), 1);
    await row(0).locator('button[data-action="reset-request"]').click();
    await page.waitForFunction(() => /已送出重設申請/.test(document.body.textContent));
    const m1 = A.db.prepare('SELECT user_id FROM password_credentials WHERE username = ?').get(slips[0][2]).user_id;
    assert.equal(A.db.prepare("SELECT COUNT(*) n FROM password_reset_requests r JOIN student_accounts m ON m.id = r.member_id WHERE m.user_id = ? AND r.status = 'pending'").get(m1).n, 1);
    // 3 號被移出本班；他的帳號還在，但看不到本班
    await row(2).locator('button[data-action="remove"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.stu-accounts tbody tr')[2]?.textContent.includes('未建立'));
    const s3 = studentClient(A); await s3.signInAndChange(slips[2][2], slips[2][3], 'River-Stone-58');
    assert.deepEqual((await s3.call('GET', '/api/student/me')).json.classes, []);
    // 邀請碼＋QR：只顯示一次
    await page.click('#stu-invite-create');
    await page.waitForSelector('#stu-invite-code');
    const code = await page.textContent('#stu-invite-code');
    assert.match(code, /^[a-z2-9]{5}-[a-z2-9]{5}$/);
    assert.ok((await page.getAttribute('svg.stu-qr path', 'd')).length > 200, 'QR code is drawn');
    await shot(page, 'v62-teacher-invite');
    // 學生用邀請碼申請（名字含 HTML：老師畫面只當文字）
    const j = await s3.call('POST', '/api/student/join', { code, displayName: '<b>三號</b>', seatHint: 3 });
    assert.equal(j.status, 200); assert.equal(j.json.status, 'pending');
    assert.deepEqual((await s3.call('GET', '/api/student/me')).json.classes, [], 'a request alone gives no access');
    await page.click('#student-modal .modal-actions .btn');
    assert.equal(await page.locator('#stu-invite-code').count(), 0, 'the code is gone after closing');
    await page.click('#student-system-btn');
    const req = page.locator('.stu-requests tbody tr').first();
    await req.waitFor();
    assert.equal(await req.locator('td').first().textContent(), '<b>三號</b>');
    assert.equal(await page.locator('.stu-requests b').count(), 0, 'no HTML is rendered from the student’s text');
    const options = await req.locator('select option').allTextContents();
    assert.deepEqual(options.length, 2, `only the unbound student is offered: ${options}`);
    await req.locator('select').selectOption({ index: 1 });
    await req.locator('button:text("核准")').click();
    await page.waitForFunction(() => !document.querySelector('.stu-requests') && document.querySelectorAll('.stu-accounts tbody tr')[2]?.textContent.includes('使用中'));
    assert.equal((await s3.call('GET', '/api/student/me')).json.classes.length, 1, 'approved → the student now has this class');
    // 隱私：從學生系統刪除這個班級（收合在最下面；要確認）。伺服器上這班的資料全部刪掉，只在這班的帳號也刪掉；本機班級不動
    const classKey = A.db.prepare("SELECT id FROM classes WHERE name = '合成邀請班'").get().id;
    await page.click('.stu-danger summary');
    await page.click('#stu-delete-class');
    await page.waitForFunction(() => !document.querySelector('#student-modal')?.classList.contains('visible'));
    assert.ok(t.dialogs.some(d => /確定要從學生系統刪除「合成邀請班」/.test(d)), t.dialogs.join(' | '));
    assert.equal(A.db.prepare('SELECT COUNT(*) n FROM classes WHERE id = ?').get(classKey).n, 0);
    assert.equal(A.db.prepare('SELECT COUNT(*) n FROM student_accounts WHERE class_id = ?').get(classKey).n, 0);
    for (const s of slips) assert.equal(A.db.prepare('SELECT COUNT(*) n FROM password_credentials WHERE username = ?').get(s[2]).n, 0, `account ${s[2]} deleted`);
    assert.equal((await s3.call('GET', '/api/student/me')).status, 401, 'the student is signed out');
    assert.ok(await page.evaluate(() => document.body.textContent.includes('合成邀請班')), 'the local class is still there');
    assert.deepEqual(t.errors, []);
    await t.close();
});

test('P2 admin page: only the platform owner gets in; approves a reset request (new password shown once) and suspends a teacher', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const B = await seedViaApi(A);
    const [acc] = [...B.accounts.values()];
    const st = studentClient(A); await st.signInAndChange(acc.username, acc.initialPassword, 'Harbor-Light-36');
    const rq = await B.call('POST', `/api/teacher/classes/${B.classKey}/accounts/${acc.accountId}/reset-request`, {}, B.token);
    assert.equal(rq.status, 200);
    const t = await openApp({ studentApi: A.url, signIn: false, query: 'admin.html', waitFor: '#fake-gsi-btn' });
    const { page } = t;
    // 一般老師（在名單上）不是管理員
    await page.evaluate((a) => { Object.assign(window.__fakeGoogle, { account: a, mode: 'ok' }); }, TEACHER_A);
    await page.click('#fake-gsi-btn');
    await page.waitForFunction(() => /管理權限/.test(document.querySelector('#auth-status')?.textContent || ''));
    assert.equal(await page.isVisible('#adm-app'), false);
    await page.evaluate((a) => { Object.assign(window.__fakeGoogle, { account: a, mode: 'ok' }); }, ADMIN);
    await page.click('#fake-gsi-btn');
    // 其他測試可能留下別的待處理申請：只處理這一筆
    const mine = page.locator(`#adm-pending tbody tr[data-request="${rq.json.requestId}"]`);
    await mine.waitFor();
    assert.equal(await mine.locator('td.mono').textContent(), acc.username);
    await mine.locator('button:text("核准並產生新密碼")').click();
    await page.waitForSelector('#adm-initial-password');
    const pw = await page.textContent('#adm-initial-password');
    assert.match(pw, /^[a-z2-9]{5}-[a-z2-9]{5}$/);
    assert.equal((await st.call('GET', '/api/student/me')).status, 401, 'the student was signed out everywhere');
    const again = studentClient(A);
    assert.equal((await again.call('POST', '/api/student/login', { username: acc.username, password: pw })).json.mustChangePassword, true);
    // 管理頁現在有嚴格 CSP（BUG-036）：WebKit 截圖時 Playwright 注入的 <style> 會被擋下並印出一句「Refused to apply a stylesheet」。
    // 和學生頁一樣，只略過截圖期間、只在 WebKit、只略過這一句（不截圖時這句不會出現，已用探測確認）
    const before = t.errors.length;
    await shot(page, 'v62-admin'); await page.waitForTimeout(100);
    if (ENGINE === 'webkit') t.errors.splice(before, Infinity, ...t.errors.slice(before).filter(e => !/^console: Refused to apply a stylesheet/.test(e)));
    // 停權老師乙：他的工作階段立即失效；恢復
    const tB = A.db.prepare('SELECT teacher_id FROM classes WHERE id = ?').get(B.classKey).teacher_id;
    const tr = page.locator(`#adm-teachers tr[data-teacher="${tB}"]`);
    await tr.locator('button:text("停權")').click();
    await tr.locator('text=已停權').waitFor();
    assert.equal((await B.call('GET', `/api/teacher/classes/${B.classKey}/accounts`, undefined, B.token)).status, 401);
    await tr.locator('button:text("恢復")').click();
    await tr.locator('text=使用中').waitFor();
    // 隱私：依申請完整刪除一位學生（先查詢、看到是誰和在哪個班，確認後才刪）
    const gone = [...B.accounts.values()][1];
    await page.fill('#adm-del-query', gone.username);
    await page.click('#adm-del-lookup');
    await page.waitForSelector('#adm-del-confirm');
    assert.match(await page.textContent('#adm-del-result'), new RegExp(gone.username));
    await page.click('#adm-del-confirm');
    await page.waitForSelector('#adm-del-done');
    assert.equal(A.db.prepare('SELECT COUNT(*) n FROM password_credentials WHERE username = ?').get(gone.username).n, 0);
    assert.equal(A.db.prepare('SELECT COUNT(*) n FROM student_accounts WHERE id = ?').get(gone.accountId).n, 0);
    assert.equal((await studentClient(A).call('POST', '/api/student/login', { username: gone.username, password: gone.initialPassword })).status, 401);
    // v6.5：直接在管理頁加入老師（不用改伺服器設定）；公用網域被擋；設定檔的項目沒有移除按鈕；加入的可以移除
    const newEntry = 'new.teacher@school.example.org';
    await page.fill('#adm-allow-input', '@gmail.com');
    await page.click('#adm-allow-add');
    await page.waitForFunction(() => /公用信箱網域/.test(document.querySelector('#adm-msg')?.textContent || ''));
    await page.fill('#adm-allow-input', ` New.Teacher@School.example.org `);
    await page.click('#adm-allow-add');
    const added = page.locator(`#adm-allow-list tr[data-allow="${newEntry}"]`);
    await added.waitFor();
    assert.equal(A.db.prepare('SELECT COUNT(*) n FROM teacher_allow WHERE entry = ?').get(newEntry).n, 1);
    assert.equal(await page.locator(`#adm-allow-list tr[data-allow="@example.test"] button`).count(), 0, 'config entries cannot be removed here');
    await added.locator('button:text("移除")').click();
    await added.waitFor({ state: 'detached' });
    assert.equal(A.db.prepare('SELECT COUNT(*) n FROM teacher_allow').get().n, 0);
    // 管理工作階段沒有寫進任何儲存空間
    const stored = await page.evaluate(() => JSON.stringify({ ls: { ...localStorage }, ss: { ...sessionStorage }, ck: document.cookie }));
    assert.ok(!/token|Bearer/i.test(stored.replace(/fhes_google_client_id/g, '')), stored);
    assert.deepEqual(t.errors.filter(e => !/40[13]/.test(e)), []);
    await t.close();
});

/** 老師端（Node）：把某位本機學生原本的帳號移出本班，再印一張他的個別綁定碼 */
const claimCodeFor = async (C, localStudentId) => {
    await C.call('POST', `/api/teacher/classes/${C.classKey}/accounts/${C.accounts.get(localStudentId).accountId}/remove`, {}, C.token);
    const r = await C.call('POST', `/api/teacher/classes/${C.classKey}/claim-codes`, { students: [{ localStudentId }] }, C.token);
    assert.equal(r.status, 200); return r.json.codes[0].code;
};
const memberOf = (A, C, localStudentId) => A.db.prepare("SELECT id FROM student_accounts WHERE class_id = ? AND local_student_id = ? AND status = 'active'").get(C.classKey, localStudentId)?.id;

test('P3 student: QR link (#join=) survives sign-in and leaves the address bar; one code box (invitation → pending, claim → joined); switching classes drops a late answer from the old class; leave; removed → back to another class; logout leaves nothing', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const c1 = await seedViaApi(A, undefined, { name: '合成一班-P3' });
    const c2 = await seedViaApi(A, undefined, { name: '合成二班-P3' });
    const c3 = await seedViaApi(A, undefined, { name: '合成三班-P3' });
    const acc = c1.accounts.get('cls-a-s1');
    const claim2 = await claimCodeFor(c2, 'cls-a-s2');
    const inv3 = (await c3.call('POST', `/api/teacher/classes/${c3.classKey}/invitations`, {}, c3.token)).json.code;

    // 1. 還沒登入就打開 QR 連結 → 提示 → 登入、改密碼後，代碼已經填好，網址列沒有代碼
    const S = await openStudent(A, { hash: `#join=${inv3}` });
    await S.page.waitForSelector('text=登入後就會幫你填好班級邀請碼');
    assert.ok(!S.page.url().includes('#join'), `the code left the address bar: ${S.page.url()}`);
    await studentLogin(S.page, acc.username, acc.initialPassword);
    await changePassword(S.page, acc.initialPassword, 'Maple-Cloud-73');
    await S.page.waitForSelector('#stu-join');
    assert.equal(await S.page.inputValue('#stu-code'), inv3);
    assert.equal(await S.page.locator('.stu-class').count(), 1, 'already in class 1');
    assert.deepEqual(await overflow(S.page), [], 'my classes fits at 390px');
    // 邀請碼沒寫名字 → 提示要寫名字（不算錯誤）
    await S.page.click('#stu-join button[type="submit"]');
    await S.page.waitForSelector('#stu-join-msg >> text=請輸入你的名字');
    await S.page.fill('#stu-join-name', '<b>小明</b>');
    await S.page.click('#stu-join button[type="submit"]');
    await S.page.waitForSelector('text=已經送出申請到「合成三班-P3」');
    assert.match(await S.page.textContent('#stu-pending'), /合成三班-P3/);
    await S.snap('v62-p3-my-classes');

    // 2. 同一個欄位輸入個別綁定碼 → 直接進入二班（顯示二班的自己）
    await S.page.fill('#stu-code', claim2.toUpperCase());
    await S.page.click('#stu-join button[type="submit"]');
    await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試李小華，你好！');
    assert.equal(await S.page.locator('#stu-class option').count(), 2);

    // 3. 老師核准三班的申請 → 我的班級出現三個班，待確認消失
    const reqs = (await c3.call('GET', `/api/teacher/classes/${c3.classKey}/join-requests`, undefined, c3.token)).json.requests;
    await c3.call('POST', `/api/teacher/classes/${c3.classKey}/accounts/${c3.accounts.get('cls-a-s3').accountId}/remove`, {}, c3.token);
    assert.equal((await c3.call('POST', `/api/teacher/classes/${c3.classKey}/join-requests/${reqs[0].id}/approve`, { localStudentId: 'cls-a-s3' }, c3.token)).status, 200);
    await S.page.click('#stu-classes-btn');
    await S.page.waitForFunction(() => document.querySelectorAll('.stu-class').length === 3);
    assert.equal(await S.page.locator('#stu-pending').count(), 0);

    // 4. 切換班級：一班的回應故意晚到；學生先切到一班又馬上切回二班 → 晚到的一班回應不能影響二班的畫面。
    //    晚到的是錯誤（例如網路很慢、最後伺服器忙）：沒有 request generation 的話，錯誤畫面會蓋掉已經顯示好的二班
    const m1 = memberOf(A, c1, 'cls-a-s1'); const m2 = memberOf(A, c2, 'cls-a-s2'); const m3 = memberOf(A, c3, 'cls-a-s3');
    await S.page.click(`.stu-class[data-member="${m2}"] button[data-action="open"]`);
    await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試李小華，你好！');
    let release; const held = new Promise(r => { release = r; });
    await S.page.route(new RegExp(`/api/student/classes/${m1}/dashboard$`), async (r) => { await held; await r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"server_error","message":"伺服器忙"}' }); });
    const late = S.page.waitForResponse(r => r.url().endsWith(`/classes/${m1}/dashboard`));
    await S.page.selectOption('#stu-class', m1);
    await S.page.waitForSelector(`#stu-body[data-member="${m1}"] .stu-loading`);
    await S.page.selectOption('#stu-class', m2);
    await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試李小華，你好！');
    release(); await late;
    await S.page.waitForTimeout(300);
    assert.equal(await S.page.textContent('h2'), '測試李小華，你好！');
    assert.ok(!(await S.page.textContent('body')).includes('伺服器忙'), 'the late error from class 1 did not replace the class 2 screen');
    assert.ok(!(await S.page.textContent('body')).includes('王小明'), 'nothing from class 1 on the class 2 screen');
    assert.equal(await S.page.getAttribute('#stu-body', 'data-member'), m2);
    await S.page.unroute(new RegExp(`/api/student/classes/${m1}/dashboard$`));
    await S.page.selectOption('#stu-class', m1);
    await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試王小明，你好！');

    // 5. 退出三班（要按兩次確認）
    await S.page.click('#stu-classes-btn');
    await S.page.click(`.stu-class[data-member="${m3}"] button[data-action="leave"]`);
    await S.page.click(`.stu-class[data-member="${m3}"] button[data-confirm="leave"]`);
    await S.page.waitForSelector('text=已經退出「合成三班-P3」');
    assert.equal(await S.page.locator('.stu-class').count(), 2);

    // 6. 老師把學生移出二班，學生正在看二班 → 下一個操作回到還能用的一班
    await S.page.click(`.stu-class[data-member="${m2}"] button[data-action="open"]`);
    await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試李小華，你好！');
    await c2.call('POST', `/api/teacher/classes/${c2.classKey}/accounts/${m2}/remove`, {}, c2.token);
    await S.page.click('.stu-tab[data-tab="homework"]');
    await S.page.waitForSelector('text=你已經不在這個班級了');
    await S.page.waitForSelector(`#stu-body[data-member="${m1}"] .stu-hw`);              // 同一個分頁（作業），換成還能用的一班
    assert.equal(await S.page.textContent('#stu-class-name'), '合成一班-P3');
    assert.equal(await S.page.locator('#stu-class').count(), 0, 'only one class left → no switcher');

    // 7. 登出（共用裝置）：畫面上沒有任何班級或姓名，瀏覽器沒有任何資料
    await S.page.click('#stu-logout');
    await S.page.waitForSelector('#stu-user');
    const text = await S.page.textContent('body');
    for (const x of ['合成一班-P3', '合成二班-P3', '王小明', '李小華']) assert.ok(!text.includes(x), x);
    const storage = await S.page.evaluate(async () => ({ ls: localStorage.length, ss: sessionStorage.length, ck: document.cookie, idb: (await indexedDB.databases?.())?.length || 0 }));
    assert.deepEqual(storage, { ls: 0, ss: 0, ck: '', idb: 0 });
    assert.deepEqual(await S.context.cookies(), [], 'the session cookie is cleared');
    assert.equal(await S.page.evaluate(() => window.__pwned), undefined);
    assert.deepEqual(S.errors.filter(e => !/status of (400|401|404|500)/.test(e)), [], 'only the expected 400 (name needed), 401 (not signed in yet), 404 (removed from class), 500 (the simulated late error)');
    await S.context.close();
});

test('P4 student: one student in three classes — each class shows its own name, group and animals; care counts per class; the 小老師 tab exists only in the class that granted it', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    // 三個班的同學名字都加上班別，才分得出畫面上的資料是哪一班的
    const tag = (t) => (fx) => { for (const s of fx.students) s.name = `${s.name}${t}`; return fx; };
    const c1 = await seedViaApi(A, tag('甲'), { name: '合成一班-P4' });
    const c2 = await seedViaApi(A, tag('乙'), { name: '合成二班-P4' });
    const c3 = await seedViaApi(A, tag('丙'), { name: '合成三班-P4' });
    const acc = c1.accounts.get('cls-a-s1');                                     // 一班：第 1 組（陸地 2 隻）
    const code2 = await claimCodeFor(c2, 'cls-a-s4');                            // 二班：第 2 組（海洋 2 隻）
    const code3 = await claimCodeFor(c3, 'cls-a-s6');                            // 三班：第 3 組（1 隻）
    await c1.call('POST', `/api/teacher/classes/${c1.classKey}/accounts/${acc.accountId}/helper`, { helper: true }, c1.token);

    const S = await openStudent(A);
    // 斷言失敗時也要關掉瀏覽器：不然開著的連線會讓測試伺服器關不掉，整個測試卡住而不是失敗
    try {
        await studentLogin(S.page, acc.username, acc.initialPassword);
        await changePassword(S.page, acc.initialPassword, 'Three-Rivers-41');
        await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試王小明甲，你好！');
        for (const code of [code2, code3]) {
            await S.page.click('#stu-classes-btn');
            await S.page.fill('#stu-code', code);
            await S.page.click('#stu-join button[type="submit"]');
            await S.page.waitForFunction((n) => document.querySelectorAll('#stu-class option').length === n, code === code2 ? 2 : 3);
        }
        const m = { 1: acc.accountId, 2: memberOf(A, c2, 'cls-a-s4'), 3: memberOf(A, c3, 'cls-a-s6') };
        const want = {
            1: { hello: '測試王小明甲，你好！', animals: 2, helper: 1 },
            2: { hello: '測試林小強乙，你好！', animals: 2, helper: 0 },
            3: { hello: '測試黃小龍丙，你好！', animals: 1, helper: 0 },
        };
        const feed = async () => {
            await S.page.evaluate(() => document.querySelector('.stu-care-panel .stu-note')?.remove());
            await S.page.click('.stu-care-actions button[data-action="feed"]');
            await S.page.waitForSelector('.stu-care-panel .stu-note');
            return S.page.textContent('.stu-care-panel .stu-note');
        };
        for (const k of [1, 2, 3]) {
            await S.page.selectOption('#stu-class', m[k]);
            await S.page.waitForFunction((h) => document.querySelector('h2')?.textContent === h, want[k].hello);
            const page = await S.page.textContent('#stu-body');
            for (const other of [1, 2, 3].filter(x => x !== k)) assert.ok(!page.includes(want[other].hello.replace('，你好！', '')), `class ${k} shows nothing of class ${other}`);
            assert.equal(await S.page.locator('.stu-tab[data-tab="helper"]').count(), want[k].helper, `class ${k}: 小老師 tab`);
            await S.page.click('.stu-tab[data-tab="zoo"]');
            await S.page.waitForSelector(`#stu-body[data-member="${m[k]}"] .stu-scene svg .scene-actor`);
            assert.equal(await S.page.locator('.scene-actor').count(), want[k].animals, `class ${k}: own group's animals`);
            await S.page.focus('.scene-actor >> nth=0'); await S.page.keyboard.press('Enter');
            // 一班用完 3 次（第 4 次不計入）；二班、三班仍然各有自己的 3 次
            const notes = [];
            for (let i = 0; i < (k === 1 ? 4 : 1); i++) notes.push(await feed());
            if (k === 1) { assert.ok(notes.slice(0, 3).every(t => t.includes('+1')), notes.join(' | ')); assert.ok(notes[3].includes('不計入')); }
            else assert.ok(notes[0].includes('+1'), `class ${k} still has its own actions after class 1 used all of its: ${notes[0]}`);
            await S.page.click('.stu-tab[data-tab="growth"]');
        }
        const counted = (mm) => A.db.prepare('SELECT COUNT(*) n FROM group_care_events WHERE account_id = ? AND slot IS NOT NULL').get(mm).n;
        assert.deepEqual([counted(m[1]), counted(m[2]), counted(m[3])], [3, 1, 1]);

        // 小老師：只在一班。登記一位一班同學 → 只進一班的收件匣；停在小老師分頁時切到二班 → 回到一般分頁、沒有小老師分頁
        await S.page.selectOption('#stu-class', m[1]);
        await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試王小明甲，你好！');
        await S.page.click('.stu-tab[data-tab="helper"]');
        await S.page.waitForSelector('.stu-reg-list .stu-reg');
        const helperText = await S.page.textContent('#stu-body');
        assert.ok(helperText.includes('甲') && !/[乙丙]/.test(helperText.replace(/合成[一二三]班-P4/g, '')), 'the helper list is class 1 only');
        await S.page.locator('.stu-reg').nth(1).locator('button[data-state="missing"]').click();
        await S.page.waitForSelector('.stu-reg >> nth=1 >> .stu-badge:text("未繳交")');
        const inbox = async (C) => (await C.call('GET', `/api/teacher/classes/${C.classKey}/homework-registrations`, undefined, C.token)).json.registrations.length;
        assert.deepEqual([await inbox(c1), await inbox(c2), await inbox(c3)], [1, 0, 0]);
        await S.page.selectOption('#stu-class', m[2]);
        await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試林小強乙，你好！');
        assert.equal(await S.page.locator('.stu-tab[data-tab="helper"]').count(), 0);
        assert.equal(await S.page.locator('.stu-reg').count(), 0);
        assert.deepEqual(await overflow(S.page), []);
        await S.snap('v62-p4-three-classes');
        assert.deepEqual(S.errors.filter(e => !/status of 401/.test(e)), []);
    } finally { await S.context.close(); }
});

test('P3 Google (simulated, switch on): new student signs up with Google and joins with a claim code; a password student links Google, signs in with it and sets a forgotten password; only Google\'s sign-in is added to the CSP', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''), { google: true });
    const C = await seedViaApi(A, undefined, { name: '合成谷歌班-P3' });
    const NEW = { sub: '210000000000000000001', email: 'new.kid@example.test', name: '合成新同學' };
    const LINK = { sub: '210000000000000000002', email: 'linked.kid@example.test', name: '合成連結同學' };
    const claim = await claimCodeFor(C, 'cls-a-s5');
    const S = await openStudent(A, { gis: true });
    const pick = (a) => S.page.evaluate((x) => { Object.assign(window.__fakeGoogle, { account: x, mode: 'ok' }); }, a);
    await S.page.waitForSelector('#fake-gsi-btn');
    // 新同學：第一次按 → 說明「還沒有學生帳號」；再按一次（建立）→ 帳號建立好了、沒有班級
    await pick(NEW);
    await S.page.click('#fake-gsi-btn');
    await S.page.waitForSelector('text=這個 Google 帳號還沒有學生帳號');
    assert.equal(A.db.prepare("SELECT COUNT(*) n FROM users WHERE kind = 'student' AND id NOT IN (SELECT user_id FROM password_credentials)").get().n, 0, 'not created on the first click');
    await S.page.click('#fake-gsi-btn');
    await S.page.waitForSelector('text=帳號建立好了');
    await S.page.fill('#stu-code', claim);
    await S.page.click('#stu-join button[type="submit"]');
    await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試張小芳，你好！');
    await S.page.click('#stu-account-btn');
    await S.page.waitForSelector('text=這個帳號是用 Google 建立的');
    assert.equal(await S.page.locator('#stu-unlink').count(), 0, 'Google is the only way in: no unlink');
    await S.page.click('#stu-logout');
    await S.page.waitForSelector('#stu-user');

    // 有帳密的同學：連結 Google（要先輸入目前的密碼）
    const acc = C.accounts.get('cls-a-s1');
    await studentLogin(S.page, acc.username, acc.initialPassword);
    await changePassword(S.page, acc.initialPassword, 'Pine-Harbor-64');
    await S.page.waitForSelector('.stu-stats');
    await S.page.click('#stu-account-btn');
    await S.page.waitForSelector('#stu-link #fake-gsi-btn');
    await pick(LINK);
    await S.page.click('#fake-gsi-btn');
    await S.page.waitForSelector('#stu-account-msg >> text=請先輸入目前的密碼');
    await S.page.fill('#stu-acct-pw', 'Pine-Harbor-64');
    await S.page.click('#fake-gsi-btn');
    await S.page.waitForSelector('text=已經連結 Google。');
    await S.snap('v62-p3-account-google');
    // A reset-password Google button is still present while logout is in flight.
    // Prove the old generic selector is not a login-readiness signal, using an
    // explicitly held synthetic logout request rather than a timing assumption.
    await S.page.waitForSelector('#stu-g-reset #fake-gsi-btn');
    let releaseLogout;
    const logoutGate = new Promise(done => { releaseLogout = done; });
    await S.page.route('**/api/student/logout', async route => { await logoutGate; await route.continue(); }, { times: 1 });
    try {
        await S.page.click('#stu-logout');
        await S.page.waitForSelector('#fake-gsi-btn');
        assert.equal(await S.page.locator('#stu-g-reset #fake-gsi-btn').count(), 1, 'old selector matches the account reset button during logout');
        assert.equal(await S.page.locator('#stu-user').count(), 0, 'login has not rendered while logout is held');
    } finally { releaseLogout(); }
    await S.page.waitForSelector('#stu-user');
    await S.page.waitForSelector('#stu-google #fake-gsi-btn');
    // 用 Google 登入 → 同一個人、同一個班
    await pick(LINK);
    await S.page.click('#fake-gsi-btn');
    await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試王小明，你好！');
    // 忘記密碼：用 Google 設新密碼
    await S.page.click('#stu-account-btn');
    await S.page.waitForSelector('#stu-g-reset #fake-gsi-btn');
    await S.page.fill('#stu-g-new', 'Night-Lantern-85'); await S.page.fill('#stu-g-new2', 'Night-Lantern-85');
    await S.page.click('#fake-gsi-btn');
    await S.page.waitForSelector('text=新密碼設定好了');
    await S.page.click('#stu-logout');
    await studentLogin(S.page, acc.username, 'Night-Lantern-85');
    await S.page.waitForFunction(() => document.querySelector('h2')?.textContent === '測試王小明，你好！');
    // Email、姓名不在資料庫裡；CSP 只多了 Google 登入元件
    const dump = JSON.stringify(A.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(t => A.db.prepare(`SELECT * FROM "${t.name}"`).all()));
    for (const x of [NEW.email, LINK.email, NEW.name, LINK.name]) assert.ok(!dump.includes(x), x);
    assert.deepEqual(S.errors.filter(e => /Content Security Policy|Refused to/.test(e)), [], 'the Google sign-in script loads under the CSP');
    assert.deepEqual(S.errors.filter(e => !/status of (401|404)/.test(e)), []);
    assert.deepEqual(await overflow(S.page), []);
    await S.context.close();
});

test('P5 student: class names containing HTML stay text in the class switcher, my classes and pending list (even with the CSP off); the multi-class screens pass axe at phone size', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const n1 = '<img src=x onerror="window.__pwn=1">一班';
    const n2 = '<svg onload="window.__pwn=2"></svg>二班';
    const n3 = '<script>window.__pwn=3</script>三班';
    const c1 = await seedViaApi(A, undefined, { name: n1, account: TEACHER_C });
    const c2 = await seedViaApi(A, undefined, { name: n2, account: TEACHER_C });
    const c3 = await seedViaApi(A, undefined, { name: n3, account: TEACHER_C });
    const acc = c1.accounts.get('cls-a-s1');
    const claim2 = await claimCodeFor(c2, 'cls-a-s2');
    const inv3 = (await c3.call('POST', `/api/teacher/classes/${c3.classKey}/invitations`, {}, c3.token)).json.code;
    await c1.call('POST', `/api/teacher/classes/${c1.classKey}/accounts/${acc.accountId}/helper`, { helper: true }, c1.token);
    // CSP 關掉：如果名字被當成 HTML，腳本會真的執行（證明是畫面本身安全，不是靠 CSP 擋下）；axe 也需要
    const S = await openStudent(A, { bypassCSP: true });
    try {
        await studentLogin(S.page, acc.username, acc.initialPassword);
        await changePassword(S.page, acc.initialPassword, 'Quiet-Harbor-62');
        await S.page.waitForSelector('.stu-stats');
        assert.deepEqual(await axe(S.page), [], 'growth (phone)');
        await S.page.click('#stu-classes-btn');
        await S.page.fill('#stu-code', claim2);
        await S.page.click('#stu-join button[type="submit"]');
        await S.page.waitForFunction(() => document.querySelectorAll('#stu-class option').length === 2);
        await S.page.click('#stu-classes-btn');
        await S.page.fill('#stu-code', inv3);
        await S.page.fill('#stu-join-name', '合成學生');
        await S.page.click('#stu-join button[type="submit"]');
        await S.page.waitForSelector('#stu-pending');
        assert.deepEqual(await S.page.$$eval('.stu-class strong', xs => xs.map(x => x.textContent)), [n1, n2], 'my classes shows the raw names');
        assert.ok((await S.page.textContent('#stu-pending')).includes(n3));
        assert.deepEqual(await axe(S.page), [], 'my classes with two classes and a pending request (phone)');
        assert.deepEqual(await overflow(S.page), []);
        await S.page.click(`[data-member="${acc.accountId}"] button[data-action="open"]`);
        await S.page.waitForSelector('#stu-class');
        assert.deepEqual(await S.page.$$eval('#stu-class option', os => os.map(o => o.textContent)).then(t => t.map(x => x.includes(n1) || x.includes(n2))), [true, true], 'the switcher shows the raw names');
        await S.page.waitForSelector('.stu-tab[data-tab="helper"]');
        await S.page.click('.stu-tab[data-tab="zoo"]');
        await S.page.waitForSelector('.stu-scene');
        assert.deepEqual(await axe(S.page), [], 'zoo (phone)');
        await S.page.click('.stu-tab[data-tab="helper"]');
        await S.page.waitForSelector('.stu-reg-list .stu-reg');
        assert.deepEqual(await axe(S.page), [], '小老師 (phone)');
        assert.equal(await S.page.evaluate(() => window.__pwn), undefined, 'no injected script ran');
        assert.equal(await S.page.locator('#stu-body img[src="x"], header img[src="x"], #stu-body script, select svg').count(), 0, 'no element was created from a class name');
        await S.snap('v62-p5-html-class-names');
        assert.deepEqual(S.errors.filter(e => !/status of 401/.test(e)), []);
    } finally { await S.context.close(); }
});

test('批次 E2: a student requests accessories, the teacher confirms with one tap, and after publishing the student owns it', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const t = await openApp({ studentApi: A.url, account: { sub: '100000000000000000039', email: 'teacher.acc@example.test', name: '合成配件老師' } });
    const { page } = t;
    const NAME = '合成配件班';
    const now = Date.now();
    const ev = (id, targetId, delta, i) => ({ id, classId: 'ae-1', targetType: 'student', targetId, kind: 'score', delta, reason: '合成', ts: now - 60_000 + i, date: new Intl.DateTimeFormat('sv', { timeZone: 'Asia/Taipei' }).format(now), session: '其他', status: 'confirmed', recordedBy: 'teacher', reviewNote: '', redeem: false, undone: false, undoOf: null, batchId: null, xpv: 1, xpGroup: 1 });
    const file = join(OUT, 'batchE2-backup.json');
    writeFileSync(file, JSON.stringify({ _synthetic: true, format: 'classroom-powerhouse', version: 6, appVersion: 'v6.2.4', exportedAt: now,
        classes: [{ id: 'ae-1', name: NAME, groupCount: 1, createdAt: 1, updatedAt: 1, deleted: false, scoreReasons: [], collection: { mode: 'free', costs: { common: 10, rare: 20, epic: 35, legendary: 60 }, periodStart: 0 } }],
        students: [1, 2].map(i => ({ id: `ae-s${i}`, classId: 'ae-1', seat: i, name: `代號${'甲乙'[i - 1]}`, group: 1, removed: false })),
        events: [ev('ae1', 'ae-s1', 25, 1)], dailySnapshots: [], hwAssignments: [], hwEvents: [], xpEvents: [], specialItems: [], grants: [], meta: { lastSettledDate: {} } }));
    let S;
    try {
        await importFile(page, file);
        await page.click(`.class-card:has(h3:text-is("${NAME}"))`);
        await page.click('#student-system-btn');
        await page.waitForSelector('#student-status[data-status="ok"]', { timeout: 10000 });
        await page.click('#stu-create-all');
        await page.waitForSelector('.stu-new');
        const [, , username, password] = (await page.$$eval('.stu-new tbody tr', rows => rows.map(r => [...r.children].map(td => td.textContent))))[0];
        await page.click('#stu-publish');
        await page.waitForFunction(() => /上次發布：\d/.test(document.querySelector('#stu-published-at')?.textContent || ''));
        await page.waitForSelector('#stu-accessory');
        assert.match(await page.textContent('#stu-accessory'), /目前沒有待確認的配件申請/);

        // 學生（手機）：可用 25 點；申請兩件 10 分的，點數先保留；第三件 20 分的不夠；取消一件
        S = await openStudent(A);
        await studentLogin(S.page, username, password);
        await changePassword(S.page, password, 'Star-Hat-2027');
        await S.page.waitForSelector('.stu-acc');
        const points = () => S.page.textContent('.stu-acc-points');
        assert.equal(await points(), '可用 25 點（0 點申請中）');
        assert.equal(await S.page.locator('.stu-acc-item').count(), 20);
        await S.page.click('.stu-acc-item[data-item="acc-head-01"] button');
        await S.page.waitForSelector('.stu-acc-requests li[data-status="pending"]');
        await S.page.click('.stu-acc-item[data-item="acc-hand-01"] button');
        await S.page.waitForFunction(() => document.querySelectorAll('.stu-acc-requests li[data-status="pending"]').length === 2);
        assert.equal(await points(), '可用 5 點（20 點申請中）');
        assert.ok(await S.page.isDisabled('.stu-acc-item[data-item="acc-face-02"] button'), '20 > 5 available');
        assert.deepEqual(await overflow(S.page), [], 'fits on a phone');
        await S.page.locator('.stu-acc').scrollIntoViewIfNeeded(); await S.snap('batchE2-student-request');
        await S.page.click('.stu-acc-requests li:has-text("自然探索放大鏡") button');
        await S.page.waitForFunction(() => document.querySelectorAll('.stu-acc-requests li[data-status="pending"]').length === 1);
        assert.equal(await points(), '可用 15 點（10 點申請中）');

        // 老師：重新打開學生系統 → 一筆待確認 → 一鍵確認（扣 10 分）
        await page.click('#student-modal .modal-actions .btn');
        await page.click('#student-system-btn');
        await page.waitForSelector('#stu-accessory tr[data-request] button[data-action="approve"]');
        assert.equal(await page.locator('#stu-accessory tr[data-request]').count(), 1);
        await page.locator('#stu-accessory').scrollIntoViewIfNeeded(); await shot(page, 'batchE2-teacher-requests');
        assert.deepEqual(await axe(page, '#stu-accessory'), []);
        await page.click('#stu-accessory tr[data-request] button[data-action="approve"]');
        await page.waitForSelector('#stu-accessory .stu-acc-chip', { state: 'attached' });   // 在收合的「給予或撤回」裡
        assert.match(await page.textContent('#stu-accessory'), /目前沒有待確認的配件申請/);
        assert.match(await page.textContent('#stu-accessory .stu-acc-chip'), /芽芽探險鴨舌帽（10 分）/);
        // 平板寬度：長的配件名稱不能把視窗撐寬（CI 的 Linux 字型較寬）
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.click('#stu-accessory details.stu-acc-manage summary');
        await page.waitForSelector('#acc-give', { state: 'visible' });
        assert.deepEqual(await overflow(page), []);
        if (process.env.E2E_WIDE_FONT) { await page.addStyleTag({ content: 'html { font-size: 125% !important; }' }); assert.deepEqual(await overflow(page), [], 'wide font'); }
        await page.setViewportSize({ width: 1280, height: 800 });
        // 老師已同意、還沒發布：學生端點數仍然保留
        await S.page.reload(); await S.page.waitForSelector('.stu-acc');
        assert.equal(await points(), '可用 15 點（10 點申請中）');
        await page.click('#stu-publish');
        await page.waitForFunction(() => /已發布到學生系統/.test(document.body.textContent));
        await S.page.reload(); await S.page.waitForSelector('.stu-acc');
        assert.equal(await points(), '可用 15 點（0 點申請中）');
        assert.equal(await S.page.textContent('.stu-acc-item[data-item="acc-head-01"] .stu-badge'), '已擁有');
        assert.equal(await S.page.textContent('[data-account="collection"]'), '15', 'shared collection account');
        assert.equal(await S.page.textContent('[data-account="gift"]'), '25', 'gift account untouched');
        assert.deepEqual(S.errors.filter(e => !/401|Failed to load resource/.test(e)), []);
        assert.deepEqual(t.errors, []);
    } finally { await S?.context.close(); await t.close(); }
});

test('批次 E4: 我的角色 — 3D preview under the strict CSP, choose a look, wear an owned accessory, save, reload; no-WebGL fallback; axe', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const seeded = await seedViaApi(A, (fx) => {
        fx.grants.push({ id: 'g|cls-a|student|cls-a-s1|acc-head-01', classId: 'cls-a', ownerType: 'student', ownerId: 'cls-a-s1', itemId: 'acc-head-01', special: false, source: 'teacher', cost: 0, note: '合成', acquiredAt: Date.now(), revoked: false, revokeNote: '' });
        return fx;
    }, { name: '合成角色班', account: { sub: '100000000000000000049', email: 'teacher.avatar@example.test', name: '合成角色老師' } });
    const acc = seeded.accounts.get('cls-a-s1');
    const S = await openStudent(A);
    try {
        await studentLogin(S.page, acc.username, acc.initialPassword);
        await changePassword(S.page, acc.initialPassword, 'Hat-Cloud-2027');
        await S.page.waitForSelector('.stu-stats');
        const gl = await hasWebGL(S.page);
        const shown = gl ? 'ready' : 'fallback';
        await S.page.click('.stu-tab[data-tab="avatar"]');
        await S.page.waitForSelector(`#stu-avatar-stage[data-state="${shown}"]`, { timeout: 30000 });
        if (gl) assert.equal(await S.page.getAttribute('#stu-avatar-stage', 'data-mounts'), 'hair');
        assert.ok(await S.page.isDisabled('#stu-avatar-save'), 'nothing to save yet');
        await S.page.click('.stu-choice[data-key="hair"][data-value="hair-03"]');
        await S.page.click('.stu-choice[data-key="top"][data-value="top-sky"]');
        await S.page.selectOption('#stu-wear-head', 'acc-head-01');
        assert.ok(await S.page.isDisabled('#stu-wear-face'), 'no face accessory owned');
        if (gl) await S.page.waitForFunction(() => document.querySelector('#stu-avatar-stage')?.dataset.state === 'ready' && document.querySelector('#stu-avatar-stage').dataset.mounts === 'hair,head', null, { timeout: 30000 });
        assert.match(await S.page.textContent('#stu-avatar-caption'), /活力短髮.*晴空水藍上衣.*戴著芽芽探險鴨舌帽/);
        await S.page.click('#stu-avatar-save');
        await S.page.waitForSelector('#stu-avatar-msg .stu-note-ok');
        assert.deepEqual(await overflow(S.page), [], 'fits on a phone');
        await S.page.evaluate(() => scrollTo(0, 0)); await S.snap('batchE4-student-avatar');
        await S.page.reload();
        await S.page.click('.stu-tab[data-tab="avatar"]');
        await S.page.waitForSelector(`#stu-avatar-stage[data-state="${shown}"]`, { timeout: 30000 });
        assert.equal(await S.page.getAttribute('.stu-choice[data-key="hair"][data-value="hair-03"]', 'aria-pressed'), 'true');
        assert.equal(await S.page.inputValue('#stu-wear-head'), 'acc-head-01');
        if (gl) assert.equal(await S.page.getAttribute('#stu-avatar-stage', 'data-mounts'), 'hair,head');
        assert.deepEqual(S.errors.filter(e => !/401|Failed to load resource/.test(e)), [], 'no CSP or script errors');
    } finally { await S.context.close(); }
    // 不能用 WebGL 的裝置：2D 卡片，照樣可以存
    const N = await openStudent(A, { bypassCSP: true });
    try {
        await N.context.addInitScript(() => { const orig = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...r) { return /webgl/.test(t) ? null : orig.call(this, t, ...r); }; });
        await N.page.reload();
        await studentLogin(N.page, acc.username, 'Hat-Cloud-2027');
        await N.page.waitForSelector('.stu-stats');
        await N.page.click('.stu-tab[data-tab="avatar"]');
        await N.page.waitForSelector('#stu-avatar-stage[data-state="fallback"] .stu-flat-avatar');
        await N.page.click('.stu-choice[data-key="skin"][data-value="skin-fair"]');
        await N.page.click('#stu-avatar-save');
        await N.page.waitForSelector('#stu-avatar-msg .stu-note-ok');
        assert.deepEqual(await axe(N.page), []);
        await N.page.evaluate(() => scrollTo(0, 0)); await N.snap('batchE4-student-avatar-2d');
    } finally { await N.context.close(); }
});

test('批次 E5: 小組園區 — groupmates as 3D characters with seat numbers only, the pet companion follows, animals stay clickable; no-WebGL list', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const seeded = await seedViaApi(A, (fx) => {
        for (const item of ['acc-head-04', 'acc-feet-02']) fx.grants.push({ id: `g|cls-a|student|cls-a-s1|${item}`, classId: 'cls-a', ownerType: 'student', ownerId: 'cls-a-s1', itemId: item, special: false, source: 'teacher', cost: 0, note: '合成', acquiredAt: Date.now(), revoked: false, revokeNote: '' });
        return fx;
    }, { name: '合成園區班', account: { sub: '100000000000000000050', email: 'teacher.garden@example.test', name: '合成園區老師' } });
    const acc = seeded.accounts.get('cls-a-s1');
    const S = await openStudent(A);
    try {
        await studentLogin(S.page, acc.username, acc.initialPassword);
        await changePassword(S.page, acc.initialPassword, 'Dragon-Crown-2027');
        await S.page.waitForSelector('.stu-stats');
        const gl = await hasWebGL(S.page);
        await S.page.click('.stu-tab[data-tab="avatar"]');
        await S.page.waitForSelector(`#stu-avatar-stage[data-state="${gl ? 'ready' : 'fallback'}"]`, { timeout: 30000 });
        await S.page.selectOption('#stu-wear-head', 'acc-head-04');
        await S.page.selectOption('#stu-wear-feet', 'acc-feet-02');
        await S.page.click('#stu-avatar-save');
        await S.page.waitForSelector('#stu-avatar-msg .stu-note-ok');
        await S.page.click('.stu-tab[data-tab="zoo"]');
        await S.page.waitForSelector(`#stu-zoo-scene[data-state="${gl ? 'ready' : 'fallback'}"]`, { timeout: 30000 });
        assert.equal(await S.page.textContent('#stu-zoo-mates'), '小組同學：1號（你）、2號、3號');
        assert.doesNotMatch(await S.page.textContent('#stu-zoo-scene'), /測試|王|李|陳/, 'no names in the scene');
        if (gl) {
            assert.equal(await S.page.getAttribute('#stu-zoo-scene', 'data-members'), '3');
            assert.equal(await S.page.getAttribute('#stu-zoo-scene', 'data-mounts'), 'feet+hair+head,hair,hair', 'my crown and cloud duck; classmates in the default look');
            assert.deepEqual(await S.page.$$eval('.stu-seat-tag', els => els.map(e => e.textContent)), ['1號', '2號', '3號']);
            assert.equal(await S.page.getAttribute('.stu-scene3d', 'aria-hidden'), 'true');
            await S.page.waitForTimeout(1500);            // 讓角色走一下
        }
        await S.page.locator('.scene-actor').first().click({ force: true });   // 真的滑鼠點在動物上：3D 層不能擋住（動物會動，所以不等「靜止」）
        await S.page.waitForSelector('#stu-care-panel h3');
        assert.deepEqual(await overflow(S.page), [], 'fits on a phone');
        await S.page.evaluate(() => scrollTo(0, 0)); await S.snap('batchE5-student-garden');
        // 換分頁就釋放 WebGL
        await S.page.click('.stu-tab[data-tab="growth"]');
        await S.page.waitForSelector('.stu-stats');
        assert.equal(await S.page.locator('.stu-scene3d').count(), 0);
        assert.deepEqual(S.errors.filter(e => !/401|Failed to load resource/.test(e)), [], 'no CSP or script errors');
    } finally { await S.context.close(); }
    const N = await openStudent(A, { bypassCSP: true });
    try {
        await N.context.addInitScript(() => { const orig = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...r) { return /webgl/.test(t) ? null : orig.call(this, t, ...r); }; });
        await N.page.reload();
        await studentLogin(N.page, acc.username, 'Dragon-Crown-2027');
        await N.page.waitForSelector('.stu-stats');
        await N.page.click('.stu-tab[data-tab="zoo"]');
        await N.page.waitForSelector('#stu-zoo-scene[data-state="fallback"]');
        assert.equal(await N.page.textContent('#stu-zoo-mates'), '小組同學：1號（你）、2號、3號');
        assert.deepEqual(await axe(N.page), []);
    } finally { await N.context.close(); }
});

test('批次 E6: 全班場景 — teacher big screen and student tablet show the whole class (30), four tiers, billboards in lite, tap shows the seat; no names', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const t = await openApp({ studentApi: A.url, viewport: { width: 1280, height: 800 }, account: { sub: '100000000000000000051', email: 'teacher.scene@example.test', name: '合成全班老師' } });
    const { page } = t;
    const NAME = '合成全班場景班';
    const now = Date.now();
    const N = 30;
    const items = ACCESSORIES.map(a => a.id);
    // 前 20 位學生各有 1–5 件配件（合成）；後 10 位沒有
    const owned = (i) => (i <= 20 ? items.filter((_, k) => (k + i) % 4 === 0).slice(0, 1 + (i % 5)) : []);
    const grants = [];
    for (let i = 1; i <= N; i++) for (const itemId of owned(i)) grants.push({ id: `g|e6|student|e6-s${i}|${itemId}`, classId: 'e6-1', ownerType: 'student', ownerId: `e6-s${i}`, itemId, special: false, source: 'teacher', cost: 0, note: '合成', acquiredAt: now, revoked: false, revokeNote: '' });
    const file = join(OUT, 'batchE6-backup.json');
    writeFileSync(file, JSON.stringify({ _synthetic: true, format: 'classroom-powerhouse', version: 6, appVersion: 'v6.2.5', exportedAt: now,
        classes: [{ id: 'e6-1', name: NAME, groupCount: 5, createdAt: 1, updatedAt: 1, deleted: false, scoreReasons: [], collection: { mode: 'free', costs: { common: 10, rare: 20, epic: 35, legendary: 60 }, periodStart: 0 } }],
        students: Array.from({ length: N }, (_, k) => ({ id: `e6-s${k + 1}`, classId: 'e6-1', seat: k + 1, name: `代號${k + 1}`, group: (k % 5) + 1, removed: false })),
        events: [], dailySnapshots: [], hwAssignments: [], hwEvents: [], xpEvents: [], specialItems: [], grants, meta: { lastSettledDate: {} } }));
    let S; let username; let password; let username2;
    try {
        await importFile(page, file);
        await page.click(`.class-card:has(h3:text-is("${NAME}"))`);
        await page.click('#student-system-btn');
        await page.waitForSelector('#student-status[data-status="ok"]', { timeout: 10000 });
        await page.click('#stu-create-all');
        await page.waitForSelector('.stu-new');
        [, , username, password] = (await page.$$eval('.stu-new tbody tr', rows => rows.map(r => [...r.children].map(td => td.textContent))))[0];
        username2 = username;
        await page.click('#stu-publish');
        await page.waitForFunction(() => /上次發布：\d/.test(document.querySelector('#stu-published-at')?.textContent || ''));
        // 合成外觀：直接寫進測試主機（等同每位學生在「我的角色」存過；只穿自己擁有的）
        const rows = A.db.prepare("SELECT id, class_id, local_student_id FROM student_accounts WHERE status = 'active' AND local_student_id LIKE 'e6-s%'").all();
        assert.equal(rows.length, N);
        const ins = A.db.prepare('INSERT INTO student_avatars (member_id, class_id, local_student_id, appearance, equipped, version, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?)');
        for (const r of rows) {
            const i = Number(r.local_student_id.replace('e6-s', ''));
            const eq = { head: null, face: null, hand: null, back: null, feet: null };
            for (const id of owned(i)) eq[accessoryById.get(id).slot] = id;
            const look = { v: 1, hair: HAIRSTYLES[i % 4].id, skin: SKIN_COLORS[i % 4].id, top: TOP_COLORS[i % 8].id, bottom: BOTTOM_COLORS[i % 4].id };
            ins.run(r.id, r.class_id, r.local_student_id, JSON.stringify(look), JSON.stringify(eq), Date.now());
        }

        // 老師大螢幕
        await page.click('#stu-class-scene-open');
        await page.waitForSelector('#class-scene-overlay');
        const gl = await hasWebGL(page);
        await page.waitForSelector(`#class-scene-stage[data-state="${gl ? 'ready' : 'fallback'}"]`, { timeout: 60000 });
        assert.match(await page.textContent('#class-scene-list'), /^全班 30 人：1號、2號、3號/);
        assert.doesNotMatch(await page.textContent('#class-scene-overlay'), /代號/, 'no names on the big screen');
        const perf = {};
        if (gl) {
            assert.equal(await page.getAttribute('#class-scene-stage', 'data-count'), '30');
            assert.equal(await page.getAttribute('#class-scene-stage', 'data-tier'), 'high', 'teacher screen starts at high');
            assert.equal(await page.locator('.class-seat-tag').count(), 30);
            for (const tier of ['high', 'standard', 'smooth', 'lite']) {
                await page.click(`.class-tier-btn[data-tier="${tier}"]`);
                await page.waitForFunction((id) => { const s = document.querySelector('#class-scene-stage'); return s.dataset.tier === id && s.dataset.forced === '1'; }, tier);
                await page.waitForTimeout(2500);                  // 換模型與量 FPS
                perf[tier] = await page.evaluate(() => { const d = document.querySelector('#class-scene-stage').dataset; return { fps: Number(d.fps), triangles: Number(d.triangles), billboards: Number(d.billboards), walking: Number(d.walking) }; });
                await shot(page, `batchE6-class-${tier}`);
            }
            assert.match(await page.textContent('#class-scene-status'), /精簡（手動）/);
            assert.ok(perf.lite.billboards >= 20, `lite: far classmates are billboards (${perf.lite.billboards})`);
            assert.ok(perf.lite.walking <= 6 && perf.smooth.walking <= 12, JSON.stringify(perf));
            assert.ok(perf.high.triangles > perf.standard.triangles && perf.standard.triangles > perf.lite.triangles, JSON.stringify(perf));
            // 點角色 → 座號
            const box = await page.locator('.class-seat-tag:not([style*="display:none"])').first().boundingBox();
            await page.mouse.click(box.x + box.width / 2, box.y + box.height + 30);
            await page.waitForFunction(() => /你點了 \d+號（第 \d 組）/.test(document.querySelector('#class-scene-picked')?.textContent || ''));
            await page.click('.class-tier-btn[data-tier="auto"]');
            await page.waitForFunction(() => document.querySelector('#class-scene-stage').dataset.forced === '0');
            writeFileSync(join(OUT, `batchE6-perf-${ENGINE}.json`), JSON.stringify(perf, null, 2));
        }
        assert.deepEqual(await axe(page, '#class-scene-overlay'), []);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#class-scene-overlay').count(), 0, 'Esc closes and releases WebGL');
        assert.ok(await page.isVisible('#stu-scene-tier'), 'Esc closes only the overlay, the student-system dialog stays open');
        assert.deepEqual(t.errors.filter(e => !/401|Failed to load resource/.test(e)), [], 'no teacher console errors');

        // 學生平板（手機尺寸）：從小組園區進入全班場景
        S = await openStudent(A);
        await studentLogin(S.page, username, password);
        await changePassword(S.page, password, 'Whole-Class-2027');
        await S.page.waitForSelector('.stu-stats');
        await S.page.click('.stu-tab[data-tab="zoo"]');
        await S.page.click('#stu-class-scene-btn');
        await S.page.waitForSelector(`#class-scene-stage[data-state="${gl ? 'ready' : 'fallback'}"]`, { timeout: 60000 });
        assert.match(await S.page.textContent('#class-scene-list'), /^全班 30 人：1號（你）、2號/);
        if (gl) {
            await S.page.click('.class-tier-btn[data-tier="smooth"]');
            await S.page.waitForFunction(() => document.querySelector('#class-scene-stage').dataset.tier === 'smooth');
            assert.match(await S.page.textContent('#class-scene-status'), /流暢（手動）/);
        }
        assert.doesNotMatch(await S.page.textContent('#stu-body'), /代號/, 'no names on the student tablet');
        assert.deepEqual(await overflow(S.page), [], 'fits on a phone');
        await S.page.evaluate(() => scrollTo(0, 0)); await S.snap('batchE6-student-class');
        // 先 2D 後 3D：2D 小卡幾乎立刻出現（不等模型）
        assert.ok(Number(await S.page.getAttribute('#class-scene-stage', 'data-preview-ms')) < 500, '2D preview right away');
        await S.page.click('#stu-class-back');
        await S.page.waitForSelector('#stu-zoo-scene');
        assert.equal(await S.page.locator('#class-scene-stage').count(), 0);

        // 老師替學生平板固定「精簡」→ 學生看不到切換按鈕，畫質是老師設定的
        await Promise.all([page.waitForResponse(r => r.url().includes('/scene-settings') && r.request().method() === 'PUT' && r.status() === 200), page.selectOption('#stu-scene-tier', 'lite')]);
        await S.page.click('#stu-class-scene-btn');
        await S.page.waitForSelector(`#class-scene-stage[data-state="${gl ? 'ready' : 'fallback'}"]`, { timeout: 60000 });
        if (gl) {
            assert.equal(await S.page.getAttribute('#class-scene-stage', 'data-tier'), 'lite');
            assert.equal(await S.page.isVisible('.class-tier-row'), false, 'no tier buttons when the teacher fixed it');
            assert.match(await S.page.textContent('#class-scene-status'), /精簡（老師設定）/);
        }
        // 老師關閉學生的全班場景
        await Promise.all([page.waitForResponse(r => r.url().includes('/scene-settings') && r.request().method() === 'PUT' && r.status() === 200), page.selectOption('#stu-scene-tier', 'off')]);
        await S.page.click('#stu-class-back');
        await S.page.click('#stu-class-scene-btn');
        await S.page.waitForSelector('text=老師目前關閉了全班場景。');
        assert.deepEqual(S.errors.filter(e => !/401|Failed to load resource/.test(e)), [], 'no CSP or script errors');
        await Promise.all([page.waitForResponse(r => r.url().includes('/scene-settings') && r.request().method() === 'PUT' && r.status() === 200), page.selectOption('#stu-scene-tier', 'auto')]);
    } finally { await S?.context.close(); }
    // 沒有 WebGL：停在 2D 小卡（每人一張，顏色取自外觀），過 axe
    const W = await openStudent(A, { bypassCSP: true });
    try {
        await W.context.addInitScript(() => { const orig = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...r) { return /webgl/.test(t) ? null : orig.call(this, t, ...r); }; });
        await W.page.reload();
        await studentLogin(W.page, username2, 'Whole-Class-2027');
        await W.page.waitForSelector('.stu-stats');
        await W.page.click('.stu-tab[data-tab="zoo"]');
        await W.page.click('#stu-class-scene-btn');
        await W.page.waitForSelector('#class-scene-stage[data-state="fallback"] .class-flat-grid');
        assert.equal(await W.page.locator('.class-flat-card').count(), 30);
        assert.equal(await W.page.locator('.class-flat-card.me').count(), 1);
        assert.match(await W.page.textContent('#class-scene-status'), /2D 小卡/);
        assert.deepEqual(await axe(W.page), []);
        assert.deepEqual(await overflow(W.page), []);
        await W.page.evaluate(() => scrollTo(0, 0)); await W.snap('batchE6-student-class-2d');
    } finally { await W.context.close(); await t.context?.close?.(); }
});

test('student page accessibility (axe) on desktop and login screen', async () => {
    const { url } = await setup();
    const A = await startApi(url.replace(/\/$/, ''));
    const seeded = await seedViaApi(A);
    const acc = seeded.accounts.get('cls-a-s4');
    const S = await openStudent(A, { viewport: { width: 1280, height: 800 }, bypassCSP: true });   // axe 用內嵌腳本注入，只在這個檢查用的 context 放寬 CSP
    await S.page.waitForSelector('#stu-user');
    assert.deepEqual(await axe(S.page), [], 'login screen');
    await studentLogin(S.page, acc.username, acc.initialPassword);
    await changePassword(S.page, acc.initialPassword, 'Blue-Whale-Song-9');
    await S.page.waitForSelector('.stu-stats');
    assert.deepEqual(await axe(S.page), [], 'growth');
    // 批次 C 第二段：我的作業（未繳交紅、未訂正琥珀、愛心莓紅）與說明頁也要過 axe
    await S.page.click('.stu-tab[data-tab="homework"]');
    await S.page.waitForSelector('#stu-body h2:text("我的作業")');
    assert.deepEqual(await axe(S.page), [], 'homework');
    await S.page.click('.stu-tab[data-tab="help"]');
    await S.page.waitForSelector('#stu-body h2');
    assert.deepEqual(await axe(S.page), [], 'help');
    await S.page.click('.stu-tab[data-tab="zoo"]');
    await S.page.waitForSelector('.stu-scene');
    assert.deepEqual(await axe(S.page), [], 'zoo');
    await S.snap('v62-student-zoo-desktop');
    await S.page.click('#stu-classes-btn');
    await S.page.waitForSelector('#stu-join');
    assert.deepEqual(await axe(S.page), [], 'my classes');
    await S.page.click('#stu-account-btn');
    await S.page.waitForSelector('#stu-change-pw');
    assert.deepEqual(await axe(S.page), [], 'account');
    await S.context.close();
    assert.ok(OUT && join);
});

test('rollback A: with STUDENT_API_BASE empty the teacher app shows no student system (v6.1 behaviour)', async () => {
    const t = await openApp();                        // 沒給 studentApi：config 的 STUDENT_API_BASE 換成 ''（回滾 A 的設定）
    await createClass(t.page, '合成回滾班', 2);
    assert.equal(await t.page.isVisible('#student-system-btn'), false);
    assert.equal(await t.page.locator('#student-modal').count(), 0);
    assert.deepEqual(t.errors, []);
    await t.close();
});
