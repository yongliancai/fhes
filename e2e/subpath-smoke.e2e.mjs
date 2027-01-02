// GitHub Pages 子路徑（/fhes/）冒煙測試：驗證老師端與學生端在 /fhes/ 下頁面 200、核准圖 200、零 404。
// 伺服器刻意只接受 /fhes/ 下的靜態檔（根路徑 /assets/*、/src/* 一律回 404），任何絕對路徑回歸都會立即失敗。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { webcrypto } from 'node:crypto';
import { setup, teardown, wireFakeGoogle, signIn, createClass, ROOT, TEST_CLIENT_ID, TEACHER_A, ENGINE, testTls } from './helpers.mjs';
import { buildApp } from '../server/src/app.mjs';
import { openDb } from '../server/src/db.mjs';
import { GOOGLE_CLIENT_ID } from '../src/config.js';
import { signJwt, basePayload, TEACHER_B, ADMIN } from '../tests/helpers/fake-google.mjs';
import { buildClassProjection, projectionHash } from '../src/core/student-projection.js';
import { buildFixture, classData } from '../tests/helpers/v62-fixture.mjs';
import { ART_ASSETS, BACKDROPS } from '../src/data/art-manifest.js';

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.glb': 'model/gltf-binary',
};
const SUBPATH = '/fhes/';
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const servers = [];
after(async () => {
    for (const s of servers) await new Promise((ok) => s.close(ok));
    await teardown();
});

const serveSubpathFile = async (pathname, res, extraHeaders = {}) => {
    if (!pathname.startsWith(SUBPATH)) { res.writeHead(404).end('outside subpath'); return; }
    let rel = pathname.slice(SUBPATH.length);
    if (!rel || rel.endsWith('/')) rel += 'index.html';
    const file = resolve(join(ROOT, rel));
    if (!file.startsWith(ROOT + sep) || /[\\/](?:\.git|node_modules)[\\/]/.test(file)) { res.writeHead(403).end(); return; }
    try {
        if (!(await stat(file)).isFile()) throw new Error('not file');
        const body = await readFile(file);
        res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extraHeaders });
        res.end(body);
    } catch { res.writeHead(404).end('not found'); }
};

test('teacher app under /fhes/ subpath: page 200, approved assets & scenes.js backdrop 200, zero 404', async () => {
    const { browser } = await setup();
    const server = createHttpServer((req, res) => {
        const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        serveSubpathFile(pathname, res);
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    servers.push(server);
    const origin = `http://127.0.0.1:${server.address().port}`;
    const baseUrl = `${origin}${SUBPATH}`;

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-TW', timezoneId: 'Asia/Taipei' });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    await wireFakeGoogle(context);
    const cfg = readFileSync(join(ROOT, 'src', 'config.js'), 'utf8')
        .replace(/export const STUDENT_API_BASE = '[^']*';/, "export const STUDENT_API_BASE = '';");
    await context.route(/\/fhes\/src\/config\.js$/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: cfg }));
    await context.addInitScript((cid) => { try { localStorage.setItem('fhes_google_client_id', cid); } catch { /* ignore */ } }, TEST_CLIENT_ID);

    const page = await context.newPage();
    const errors = [];
    const badResponses = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('response', (r) => {
        if (r.url().startsWith(origin) && r.status() >= 400) badResponses.push(`${r.status()} ${r.url().slice(origin.length)}`);
    });

    try {
        const nav = await page.goto(baseUrl);
        assert.equal(nav.status(), 200, 'teacher /fhes/ page returns 200');
        await signIn(page, TEACHER_A);
        await createClass(page, '子路徑冒煙班', 3);

        // 打開圖鑑（2.5D 園區）驗證 bg-land 與已核准角色縮圖都在 /fhes/ 下載入 200
        await page.click('.nav-tab[data-tab="collection"]');
        await page.waitForSelector('.zoo-back img');
        const zooBack = await page.locator('.zoo-back img').evaluate(async (img) => {
            if (!img.complete) await img.decode();
            return { src: img.getAttribute('src'), resolved: img.currentSrc, size: [img.naturalWidth, img.naturalHeight] };
        });
        assert.equal(zooBack.src, 'assets/creatures/bg-land.webp');
        assert.equal(zooBack.resolved, `${baseUrl}assets/creatures/bg-land.webp`);
        assert.deepEqual(zooBack.size, [1920, 864]);

        // 直接驗證 src/art/scenes.js 的 sceneSVG 在 /fhes/ 子路徑下不會打出根路徑 /assets/...
        const sceneCheck = await page.evaluate(async () => {
            const { sceneSVG } = await import('./src/art/scenes.js');
            const { svg } = sceneSVG('land', { label: 'subpath probe' });
            const href = svg.querySelector('.scene-backdrop')?.getAttribute('href');
            const resolved = new URL(href, document.baseURI).href;
            const res = await fetch(resolved);
            return { href, resolved, status: res.status };
        });
        assert.equal(sceneCheck.href, 'assets/creatures/bg-land.webp');
        assert.equal(sceneCheck.resolved, `${baseUrl}assets/creatures/bg-land.webp`);
        assert.equal(sceneCheck.status, 200);

        // 確認 manifest 列出的全部核准圖在 /fhes/ 下皆回 200，且 assets/candidates 不存在（404）
        for (const [id, stages] of Object.entries(ART_ASSETS)) {
            for (const st of stages) {
                const r = await context.request.get(`${baseUrl}assets/creatures/${id}_${st}.webp`);
                assert.equal(r.status(), 200, `/fhes/assets/creatures/${id}_${st}.webp should be 200`);
            }
        }
        for (const w of BACKDROPS) {
            const r = await context.request.get(`${baseUrl}assets/creatures/bg-${w}.webp`);
            assert.equal(r.status(), 200, `/fhes/assets/creatures/bg-${w}.webp should be 200`);
        }
        const candRes = await context.request.get(`${baseUrl}assets/candidates/round3-capybara-controls.webp`);
        assert.equal(candRes.status(), 404, 'rejected/diagnostic candidate file must not be published');

        assert.deepEqual(badResponses, [], `unexpected 4xx/5xx under /fhes/: ${badResponses.join(', ')}`);
        assert.deepEqual(errors, [], `unexpected page errors: ${errors.join(', ')}`);
    } finally {
        await context.close();
    }
});

test('student page under /fhes/ subpath: page 200, approved art & backdrop 200, zero 404', async () => {
    const { browser, keys } = await setup();
    const db = openDb(':memory:');
    const config = {
        clientId: GOOGLE_CLIENT_ID, teacherOrigins: [], teacherAllow: ['@example.test'],
        studentOrigins: [], ipSalt: 'subpath-smoke-salt-0123456789', cookieSecure: true,
        adminEmails: [ADMIN.email], studentGoogle: false,
    };
    const app = buildApp({ db, config, jwks: async () => keys.jwks });
    await app.ready();

    // HTTPS 伺服器：靜態檔只開 /fhes/*（/assets/* 與 /src/* 均回 404），/api/* 轉給真實學生系統 API
    const proxy = createHttpsServer(testTls(), (req, res) => {
        const url = new URL(req.url, 'https://127.0.0.1');
        const pathname = decodeURIComponent(url.pathname);
        if (pathname.startsWith('/api/')) {
            const chunks = [];
            req.on('data', (c) => chunks.push(c));
            req.on('end', async () => {
                const payload = chunks.length ? Buffer.concat(chunks) : undefined;
                const r = await app.inject({ method: req.method, url: req.url, headers: req.headers, payload });
                const hdrs = { ...r.headers };
                delete hdrs['content-length'];
                res.writeHead(r.statusCode, hdrs);
                res.end(r.rawPayload);
            });
            return;
        }
        const extra = pathname === `${SUBPATH}student.html` ? { 'Content-Security-Policy': CSP } : {};
        serveSubpathFile(pathname, res, extra);
    });
    await new Promise((ok) => proxy.listen(0, '127.0.0.1', ok));
    servers.push(proxy);
    const origin = `https://127.0.0.1:${proxy.address().port}`;
    config.studentOrigins.push(origin);
    config.teacherOrigins.push(origin);

    // 建立合成老師工作階段並發布含已核准角色與 bg-land 的班級（含第 1 批新核准角色）
    const priv = await webcrypto.subtle.importKey('jwk', keys.goodPrivateJwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const nonce = `subpath-nonce-${Date.now()}`;
    const credential = await signJwt(priv, basePayload({ account: TEACHER_B, clientId: GOOGLE_CLIENT_ID, nonce }));
    const { token } = (await app.inject({ method: 'POST', url: '/api/teacher/session', payload: { credential, nonce } })).json();
    const { classKey } = (await app.inject({ method: 'POST', url: '/api/teacher/classes', headers: { authorization: `Bearer ${token}` }, payload: { localClassId: 'cls-subpath', name: '子路徑學生班' } })).json();
    const fx = buildFixture();
    fx.events = [];
    const fixtureAt = Date.now();
    fx.xpEvents = [{ id: 'subpath-xp', classId: 'cls-a', scope: 'group', scopeId: 1, delta: 45, ts: fixtureAt + 1, voided: false }];
    fx.grants.find((g) => g.classId === 'cls-a' && g.itemId === 'land-03').revoked = false;
    for (const id of ['land-04', 'land-05', 'land-06', 'land-07', 'land-08', 'land-09', 'land-10', 'land-11', 'land-12', 'fantasy-12']) {
        fx.grants.push({ id: `g|cls-a|group|1|${id}`, classId: 'cls-a', ownerType: 'group', ownerId: 1, itemId: id, special: false, source: 'xp', cost: 20, note: '', acquiredAt: fixtureAt, revoked: false, revokeNote: '' });
    }
    const projection = buildClassProjection(classData(fx, 'cls-a'), { today: new Intl.DateTimeFormat('sv', { timeZone: 'Asia/Taipei' }).format(new Date()) });
    const created = (await app.inject({ method: 'POST', url: `/api/teacher/classes/${classKey}/accounts`, headers: { authorization: `Bearer ${token}` }, payload: { students: projection.students.map((s) => ({ localStudentId: s.studentId })) } })).json().created;
    const pub = await app.inject({ method: 'PUT', url: `/api/teacher/classes/${classKey}/projection`, headers: { authorization: `Bearer ${token}` }, payload: { version: Date.now(), hash: await projectionHash(projection), projection } });
    assert.equal(pub.statusCode, 200);
    const acc = created.find((a) => a.localStudentId === 'cls-a-s1');

    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 }, locale: 'zh-TW', timezoneId: 'Asia/Taipei', ...(ENGINE === 'firefox' ? {} : { isMobile: false }) });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    const page = await context.newPage();
    const errors = [];
    const badStatic = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/status of 401/.test(m.text())) errors.push(`console: ${m.text()}`); });
    page.on('response', (r) => {
        if (!r.url().startsWith(origin)) return;
        const p = r.url().slice(origin.length);
        if (p === '/api/student/me' && r.status() === 401) return;
        if (r.status() >= 400) badStatic.push(`${r.status()} ${p}`);
    });

    try {
        const nav = await page.goto(`${origin}${SUBPATH}student.html`);
        assert.equal(nav.status(), 200, 'student /fhes/student.html returns 200');
        await page.fill('#stu-user', acc.username);
        await page.fill('#stu-pass', acc.initialPassword);
        await page.click('.stu-login button[type="submit"]');
        await page.waitForSelector('#stu-new');
        await page.fill('#stu-cur', acc.initialPassword);
        await page.fill('#stu-new', 'Subpath-Smoke-2026');
        await page.fill('#stu-new2', 'Subpath-Smoke-2026');
        await page.click('.stu-login button[type="submit"]');
        await page.waitForSelector('.stu-stats');

        await page.click('.stu-tab[data-tab="zoo"]');
        await page.waitForSelector('.stu-scene .scene-backdrop');
        await page.waitForSelector('.stu-scene .scene-actor image');

        const loaded = await page.evaluate(async () => {
            const bg = document.querySelector('.stu-scene .scene-backdrop');
            const imgs = [...document.querySelectorAll('.stu-scene .scene-actor image')];
            const svgs = document.querySelectorAll('.stu-scene .scene-actor .creature:not(.creature-img)').length;
            const check = async (el) => {
                const href = el.getAttribute('href');
                const resolved = new URL(href, document.baseURI).href;
                const im = new Image();
                im.src = resolved;
                await im.decode();
                return { href, resolved, w: im.naturalWidth, h: im.naturalHeight };
            };
            return { bg: await check(bg), actors: await Promise.all(imgs.map(check)), fallbackCount: svgs };
        });

        assert.equal(loaded.bg.href, 'assets/creatures/bg-land.webp');
        assert.equal(loaded.bg.resolved, `${origin}${SUBPATH}assets/creatures/bg-land.webp`);
        assert.deepEqual([loaded.bg.w, loaded.bg.h], [1920, 864]);
        assert.equal(loaded.actors.length, 13, 'all 12 approved land animals (land-01..land-12) and fantasy-12 render as images');
        for (const a of loaded.actors) {
            assert.match(a.resolved, new RegExp(`^${origin}${SUBPATH}assets/creatures/(?:land-(?:0[1-9]|1[0-2])|fantasy-12)_adult\\.webp$`));
            assert.deepEqual([a.w, a.h], [512, 512]);
        }
        assert.equal(loaded.fallbackCount, 0, 'every granted animal now has approved art');
        assert.deepEqual(badStatic, [], `unexpected 4xx/5xx under /fhes/: ${badStatic.join(', ')}`);
        assert.deepEqual(errors, [], `unexpected student page errors: ${errors.join(', ')}`);
    } finally {
        await context.close();
        await app.close();
    }
});
