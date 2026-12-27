// 自己的主機（老師端）：真實頁面＋真實 API＋真實 SQLite（只在 127.0.0.1，測試金鑰，合成資料）。不是正式主機的驗收。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { openApp, setup, teardown, createClass, cardOf, waitVal, shot, reloadAndSignIn, overflow, axe, strayNullTexts, TEACHER_A, TEACHER_B } from './helpers.mjs';
import { buildTeacherApp } from '../server/teacher/app.mjs';
import { openTeacherDb } from '../server/teacher/db.mjs';
import { createKeyring, newKey } from '../server/teacher/crypto.mjs';
import { createSheetsEmulator } from '../tests/helpers/sheets-emulator.mjs';
import { subOfAccessToken } from '../tests/helpers/fake-google.mjs';
import { GOOGLE_CLIENT_ID } from '../src/config.js';

after(teardown);
const startStore = async () => {
    const { url, keys } = await setup();
    const db = openTeacherDb(); const keyring = createKeyring(db); const key = newKey(); keyring.unlock(key);
    const app = buildTeacherApp({ db, keyring, jwks: async () => keys.jwks, config: { clientId: GOOGLE_CLIENT_ID, origins: [new URL(url).origin], allow: [TEACHER_A.email], ipSalt: 'e2e-salt-0123456789' } });
    const seen = [];
    app.addHook('preHandler', async (req) => { seen.push({ method: req.method, url: req.url, body: JSON.stringify(req.body || '') }); });
    await app.listen({ host: '127.0.0.1', port: 0 });
    return { db, keyring, key, seen, base: `http://127.0.0.1:${app.server.address().port}`, live: (t) => db.prepare('SELECT COUNT(*) n FROM teacher_rows WHERE deleted = 0 AND tbl = ?').get(t).n,
        close: async () => { await app.close(); keyring.lock(); db.close(); } };
};
const openSync = async (page) => { await page.click(await page.evaluate(() => document.getElementById('class-view').classList.contains('active')) ? '#class-sync-badge' : '#db-status-badge'); await page.waitForSelector('#sync-modal.visible'); };
const closeSync = (page) => page.click('#sync-modal .card > .modal-actions:last-child .btn');
const text = (page, sel, re, timeout = 15000) => page.waitForFunction(([s, r]) => new RegExp(r).test(document.querySelector(s)?.textContent || ''), [sel, re.source], { timeout })
    .catch(async (e) => { throw new Error(`${sel} never matched ${re}: ${await page.evaluate(s => document.querySelector(s)?.textContent, sel)} | badge: ${await page.textContent('#db-status-text')}`, { cause: e }); });
const hostLogin = async (page, account = TEACHER_A) => {
    await page.click('#host-login'); await page.waitForSelector('#host-gsi #fake-gsi-btn');
    await page.evaluate(a => { window.__fakeGoogle.account = a; window.__fakeGoogle.mode = 'ok'; }, account); await page.click('#host-gsi #fake-gsi-btn');
};
const useHost = async (page) => { await openSync(page); await hostLogin(page); await text(page, '#host-status', /已登入主機/); await page.click('#host-enable'); };

test('host as the cloud master: two computers, names stay on each computer, restart, sign-in again, revoke, wipe', async () => {
    const H = await startStore();
    // 冒充學生系統，記下它收到什麼
    const student = []; const spy = createServer((q, s) => { let b = ''; q.on('data', d => { b += d; }); q.on('end', () => { if (b) student.push(b); s.writeHead(q.method === 'OPTIONS' ? 204 : 503, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' }); s.end(q.method === 'OPTIONS' ? '' : '{}'); }); });
    await new Promise(ok => spy.listen(0, '127.0.0.1', ok));
    const A = await openApp({ teacherStore: H.base, studentApi: `http://127.0.0.1:${spy.address().port}` }); const B = await openApp({ teacherStore: H.base });
    try {
        await createClass(A.page, '主機測試班', 3); await cardOf(A.page, 1).locator('[data-act="score"]').click(); assert.equal(await waitVal(A.page, 1, 'score', 1), 1); await A.page.click('#back-to-dashboard-btn');
        // 新班級的姓名預設是「N號」：換成合成姓名，「姓名不上傳」的檢查才有意義
        const names = ['合成姓名甲', '合成姓名乙', '合成姓名丙'];
        await A.page.evaluate(async (list) => {
            const d = (await indexedDB.databases()).find(x => /^fhes-acct-/.test(x.name) && !/-host$/.test(x.name)); const db = await new Promise(ok => { const r = indexedDB.open(d.name); r.onsuccess = () => ok(r.result); });
            const store = db.transaction('students', 'readwrite').objectStore('students'); const all = await new Promise(ok => { const r = store.getAll(); r.onsuccess = () => ok(r.result); });
            await new Promise(ok => { all.forEach(s => store.put({ ...s, name: list[s.seat - 1] })); store.transaction.oncomplete = ok; }); db.close();
        }, names);
        await reloadAndSignIn(A.page); const shown = (page, seat) => cardOf(page, seat).textContent();
        await A.page.click('.class-card:has-text("主機測試班")'); await A.page.waitForSelector('#class-view.active'); assert.match(await shown(A.page, 1), /合成姓名甲/); await A.page.click('#back-to-dashboard-btn');
assert.equal(H.seen.length, 0, 'nothing is sent to the host before the teacher starts using it');
        // 登入視窗選到別的帳號：拒絕，什麼都不送
        await openSync(A.page); await hostLogin(A.page, TEACHER_B); await text(A.page, '#host-login-status', /不是目前登入的帳號/); assert.equal(H.seen.length, 0);
        await A.page.click('#host-login-modal .btn-secondary');
        await hostLogin(A.page); await text(A.page, '#host-status', /已登入主機/); assert.equal(H.live('students'), 0, 'signing in alone uploads nothing');
        await A.page.click('#host-enable'); await text(A.page, '#db-status-text', /已同步/); await text(A.page, '#host-mode', /主機是雲端正本/);
        assert.deepEqual([H.live('classes'), H.live('students'), H.live('events')], [1, 3, 1]);
        assert.equal(await A.page.locator('#sync-connect, #sync-create').count(), 0, 'the spreadsheet cannot be linked at the same time');
        assert.deepEqual(await strayNullTexts(A.page), []); assert.deepEqual(await axe(A.page, '#sync-modal'), []);
        await shot(A.page, 'host-settings'); await A.page.setViewportSize({ width: 390, height: 844 }); assert.deepEqual(await overflow(A.page), [], 'no sideways scrolling on a phone'); await A.page.setViewportSize({ width: 1280, height: 800 }); await closeSync(A.page);

        await useHost(B.page); await text(B.page, '#db-status-text', /已同步|同步衝突 1 筆/);
        // 新電腦第一次加入時，「上次結算日」要老師選一次（和試算表相同的既有行為）；只允許這一項
        if (await B.page.locator('.sync-conflict').count()) { assert.match(await B.page.textContent('.sync-conflict strong'), /設定：lastSettledDate/); await B.page.click('.sync-conflict [data-use="remote"]'); }
        await text(B.page, '#db-status-text', /已同步/); await closeSync(B.page);
        await B.page.click('.class-card:has-text("主機測試班")'); await B.page.waitForSelector('#class-view.active'); assert.equal(await waitVal(B.page, 1, 'score', 1), 1);
        assert.match(await shown(B.page, 1), /1號/); assert.doesNotMatch(await shown(B.page, 1), /合成姓名/);
        await cardOf(B.page, 1).locator('[data-act="score"]').click(); assert.equal(await waitVal(B.page, 1, 'score', 2), 2);
        await text(B.page, '#class-sync-text', /已同步/); await assert.doesNotReject(async () => { for (let i = 0; i < 100 && H.live('events') < 2; i++) await new Promise(r => setTimeout(r, 100)); assert.equal(H.live('events'), 2); });
        await openSync(A.page); await A.page.click('#sync-now'); await text(A.page, '#sync-modal', /下載 [1-9]/);
        for (const n of names) assert.ok(!H.seen.some(r => r.body.includes(n)), 'a student name was sent');
        assert.ok(H.seen.some(r => /"table":"students"/.test(r.body)) && !H.seen.some(r => /"name":"[^"]*"/.test(r.body) && /"table":"(students|dailySnapshots)"/.test(r.body)));
        // 新裝置登入：第一台下次登入時提醒
        await closeSync(A.page); await A.page.waitForTimeout(50); await reloadAndSignIn(A.page); await text(A.page, '#db-status-text', /已同步/);
        assert.ok(A.dialogs.some(d => /有新裝置登入/.test(d)));
        // 學生系統收不到 verifier
        assert.ok(student.length >= 1); for (const s of student.filter(x => /credential/.test(x))) assert.deepEqual(Object.keys(JSON.parse(s)).sort(), ['credential', 'nonce']);

        // 主機重新啟動、尚未解鎖：資料留在這台電腦，解鎖後補上
        H.keyring.lock(); await A.page.click('.class-card:has-text("主機測試班")'); await cardOf(A.page, 2).locator('[data-act="score"]').click(); assert.equal(await waitVal(A.page, 2, 'score', 1), 1);
        await text(A.page, '#class-sync-text', /尚未解鎖|待同步/); assert.equal(H.live('events'), 2); H.keyring.unlock(H.key);
        await openSync(A.page); await A.page.click('#sync-now'); await text(A.page, '#class-sync-text', /已同步/); assert.equal(H.live('events'), 3);

        // 撤銷另一台、下載、永久刪除；這台電腦的資料不變
        await A.page.click('#host-details summary'); await A.page.click('#host-load'); await A.page.waitForSelector('#host-devices button'); await A.page.click('#host-devices button'); await text(A.page, '#host-devices', /已撤銷/);
        await openSync(B.page); await B.page.click('#sync-now'); await text(B.page, '#class-sync-text', /需要重新登入主機|登入已過期/);
        const [dl] = await Promise.all([A.page.waitForEvent('download'), A.page.click('#host-export')]); const out = JSON.parse(readFileSync(await dl.path(), 'utf8'));
        assert.deepEqual([out.students.length, out.events.length, out.students.every(s => /^\d+號$/.test(s.name))], [3, 3, true]);
        A.prompts.push('不對'); await A.page.click('#host-wipe'); assert.equal(H.live('events'), 3);
        A.prompts.push('永久刪除'); await A.page.click('#host-wipe'); await text(A.page, '#host-mode', /尚未使用/); assert.equal(H.db.prepare('SELECT COUNT(*) n FROM teacher_rows').get().n, 0);
        await closeSync(A.page); assert.equal(await waitVal(A.page, 1, 'score', 2), 2); assert.match(await shown(A.page, 1), /合成姓名甲/, 'names on this computer survive every sync'); assert.match(await A.page.textContent('#db-status-text'), /僅存本機/);
        // 重新使用：主機先擋下（410），老師明確重新啟用後才上傳
        await openSync(A.page); await A.page.click('#host-enable'); await A.page.waitForSelector('#host-reopen'); assert.equal(H.live('events'), 0);
        await A.page.click('#host-reopen'); await text(A.page, '#class-sync-text', /已同步/); assert.equal(H.live('events'), 3);
        // 還原到較舊的備份：停下來，由老師用這台電腦補回
        H.db.exec('CREATE TEMP TABLE old AS SELECT * FROM teacher_rows'); await closeSync(A.page);
        await cardOf(A.page, 3).locator('[data-act="score"]').click(); assert.equal(await waitVal(A.page, 3, 'score', 1), 1); for (let i = 0; i < 100 && H.live('events') < 4; i++) await A.page.waitForTimeout(100);
        await text(A.page, '#class-sync-text', /已同步/); H.db.exec('DELETE FROM teacher_rows; INSERT INTO teacher_rows SELECT * FROM old');
        await reloadAndSignIn(A.page); await text(A.page, '#db-status-text', /比這台電腦上次同步時還舊/); assert.equal(H.live('events'), 3);
        await openSync(A.page); await A.page.click('#host-refill'); await text(A.page, '#db-status-text', /已同步/); assert.equal(H.live('events'), 4); await closeSync(A.page);
        // 清除本機資料時，主機同步狀態的資料庫也一起刪除
        const dbs = () => A.page.evaluate(async () => (await indexedDB.databases()).map(d => d.name)); assert.ok((await dbs()).some(n => /-host$/.test(n)));
        await A.page.click('#account-btn'); await A.page.click('#account-modal details summary'); await A.page.click('#acct-wipe');
        await A.page.waitForFunction(() => /移除這台電腦上此帳號/.test(document.getElementById('auth-status')?.textContent || '')); assert.deepEqual((await dbs()).filter(n => /^fhes-acct-/.test(n)), []);
        assert.deepEqual([A.errors, B.errors], [[], []]);
    } finally { await A.close(); await B.close(); spy.close(); await H.close(); }
});

test('host beside the spreadsheet: receives a checked copy only; the spreadsheet stays the master; stopping keeps the spreadsheet working', async () => {
    const H = await startStore(); const emu = createSheetsEmulator({ validTokens: [], tokenOwner: subOfAccessToken });
    const A = await openApp({ teacherStore: H.base, emu });
    try {
        await createClass(A.page, '副本測試班', 4); await A.page.click('#back-to-dashboard-btn'); await openSync(A.page);
        await A.page.click('#sync-connect'); await A.page.waitForFunction(() => !document.getElementById('sync-create')?.disabled); await A.page.click('#sync-create'); await A.page.waitForSelector('#sync-sheet-link'); await text(A.page, '#db-status-text', /已同步/);
        const [sheet] = [...emu.books.keys()]; assert.equal(H.seen.length, 0);
        await hostLogin(A.page); await text(A.page, '#host-status', /已登入主機/); await A.page.click('#host-enable'); await text(A.page, '#host-days', /全部一致/);
        assert.match(await A.page.textContent('#host-mode'), /試算表是雲端正本/); assert.equal(H.live('students'), 4); await shot(A.page, 'host-copy');
        await closeSync(A.page); await A.page.click('.class-card:has-text("副本測試班")'); await cardOf(A.page, 1).locator('[data-act="score"]').click(); assert.equal(await waitVal(A.page, 1, 'score', 1), 1);
        for (let i = 0; i < 150 && !H.live('events'); i++) await A.page.waitForTimeout(100);
        assert.deepEqual([H.live('events'), emu.rows(sheet, 'ScoreEvents').length], [1, 1]);
        // 主機當掉不影響試算表同步
        H.keyring.lock(); await cardOf(A.page, 2).locator('[data-act="score"]').click(); assert.equal(await waitVal(A.page, 2, 'score', 1), 1); for (let i = 0; i < 150 && emu.rows(sheet, 'ScoreEvents').length < 2; i++) await A.page.waitForTimeout(100);
        await text(A.page, '#class-sync-text', /已同步/); assert.deepEqual([H.live('events'), emu.rows(sheet, 'ScoreEvents').length], [1, 2]); H.keyring.unlock(H.key);
        await openSync(A.page); await A.page.click('#host-verify'); for (let i = 0; i < 100 && H.live('events') < 2; i++) await A.page.waitForTimeout(100); assert.equal(H.live('events'), 2);
        await A.page.click('#host-disable'); await text(A.page, '#host-mode', /尚未使用/); assert.equal(await A.page.locator('#sync-sheet-link').count(), 1); assert.equal(H.live('events'), 2);
        assert.deepEqual(A.errors, []);
    } finally { await A.close(); await H.close(); }
});

test('without a host address the page shows nothing about the host and creates no extra database', async () => {
    const A = await openApp();
    try {
        await openSync(A.page); assert.equal(await A.page.locator('#sync-host').count(), 0);
        assert.ok(!(await A.page.evaluate(async () => (await indexedDB.databases()).map(d => d.name))).some(n => /-host$/.test(n))); assert.deepEqual(A.errors, []);
    } finally { await A.close(); }
});
