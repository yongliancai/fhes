// P3 作業：建立作業、批次登記、未登記≠未交、訂正、追蹤清單、投影隱私、復原、持久化、備份往返、類別設定、正向獎勵
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dueHomeworkHearts } from '../src/core/hw-hearts.js';
import { localDate } from '../src/core/dates.js';
import { openApp, teardown, importFile, fixturePath, fixture, shot, OUT, cardVal, axe, overflow, settleScreenTransitions } from './helpers.mjs';
import { reloadAndSignIn } from './helpers.mjs';
import { strayNullTexts } from './helpers.mjs';

after(teardown);
const NAMES = ['代號甲', '代號乙', '代號丙'];

const openHomework = async (page) => {
    await importFile(page, fixturePath('backup-v5.1.json'));
    await page.click('.class-card:has(h3:text-is("測試五一班"))');
    await page.click('.nav-tab[data-tab="homework"]');
    await page.waitForSelector('#homework-tab .hw-banner');
};
const teacher = async (page) => { if ((await page.getAttribute('#hw-view-toggle', 'aria-pressed')) !== 'true') await page.click('#hw-view-toggle'); };
const addAssignment = async (page, typeName, title) => {
    await page.click('#hw-add');
    await page.selectOption('#hw-f-type', { label: typeName });
    await page.fill('#hw-f-title', title);
    await page.click('#hw-f-ok');
    await page.waitForSelector(`.hw-card:has(.hw-title:text-is("${title}"))`);
};
const rowCheckbox = (page, name) => page.locator(`.hw-matrix tbody tr:has(button.linkish:text-is("${name}")) input[type=checkbox]`);
const cell = (page, name) => page.locator(`.hw-matrix tbody tr:has(button.linkish:text-is("${name}")) .hw-cell`).first();
const bigStat = async (page, title) => (await page.locator(`.hw-card:has(.hw-title:text-is("${title}")) .hw-stat.big .hw-stat-v`).textContent()).trim();

test('homework flow: batch, unchecked≠missing, correction, follow-up, privacy, undo, persistence', async () => {
    const app = await openApp();
    const { page } = app;
    try {
        await openHomework(page);
        // 預設投影模式：沒有新增按鈕、沒有姓名
        assert.equal(await page.locator('#hw-add').count(), 0);
        await teacher(page);
        await addAssignment(page, '國習', 'L6 P18-21');
        assert.equal(await bigStat(page, 'L6 P18-21'), '0 / 3');
        // 未登記：不算未交
        assert.match(await cell(page, '代號丙').textContent(), /未登記/);
        assert.match(await page.textContent('.hw-follow'), /未繳交（0）/);
        // 批次：甲、乙 → 已交
        await rowCheckbox(page, '代號甲').check();
        await rowCheckbox(page, '代號乙').check();
        await page.click('.hw-batch [data-batch="submitted"]');
        await page.waitForFunction(() => /2 \/ 3/.test(document.querySelector('.hw-card .hw-stat.big .hw-stat-v')?.textContent || ''));
        // 其餘未登記 → 未交
        await page.click('.hw-matrix th.hw-col .btn');
        await page.waitForFunction(() => /未繳交（1）/.test(document.querySelector('.hw-follow')?.textContent || ''));
        assert.match(await cell(page, '代號丙').textContent(), /未繳交/);
        // v6.2 四個按鈕：繳交 → 未訂正
        assert.match(await cell(page, '代號甲').textContent(), /✓ 繳交/);
        await cell(page, '代號甲').click();
        assert.deepEqual(await page.locator('#hw-cell-modal [data-simple]').allTextContents(), ['✓ 繳交', '✗ 未繳交', '✎ 未訂正', '★ 已訂正']);
        await page.click('#hw-cell-modal [data-simple="needs"]');
        await page.waitForFunction(() => /未訂正（1）/.test(document.querySelector('.hw-follow')?.textContent || ''));
        assert.match(await cell(page, '代號甲').textContent(), /未訂正/);
        // 免交、清除登記收在「更多」裡；未繳交的人不能設「不需訂正」
        await cell(page, '代號丙').click();
        assert.equal(await page.locator('#hw-cell-modal [data-sub="exempt"]').isVisible(), false, 'teacher-only states are folded away');
        await page.click('#hw-cell-modal .hw-more summary');
        assert.equal(await page.locator('#hw-cell-modal [data-sub="exempt"]').isVisible(), true);
        assert.equal(await page.locator('#hw-cell-modal [data-cor="none"]').isDisabled(), true);
        await page.click('#hw-cell-modal .modal-actions .btn');
        assert.deepEqual(await strayNullTexts(page), [], 'no stray "null" text in the cell editor (BUG-007)');
        await shot(page, 'p3-homework-teacher');
        // 投影模式：只有匿名統計，任何姓名都不出現
        await page.click('#hw-view-toggle');
        const publicText = await page.textContent('#homework-tab');
        for (const n of NAMES) assert.ok(!publicText.includes(n), `projection view must not show ${n}`);
        assert.match(publicText, /2 \/ 3/);
        assert.match(publicText, /67%/);
        await shot(page, 'p3-homework-projection');
        // 離開分頁再回來 → 仍是投影模式
        await teacher(page);
        await page.click('.nav-tab[data-tab="students"]');
        await page.click('.nav-tab[data-tab="homework"]');
        assert.equal(await page.getAttribute('#hw-view-toggle', 'aria-pressed'), 'false');
        // 復原上一批（甲乙已交）
        await teacher(page);
        await page.click('#hw-undo-batch');
        await page.waitForFunction(() => /0 \/ 3/.test(document.querySelector('.hw-card .hw-stat.big .hw-stat-v')?.textContent || ''));
        // 持久化：重新整理
        await reloadAndSignIn(page);
        await page.click('.class-card:has(h3:text-is("測試五一班"))');
        await page.click('.nav-tab[data-tab="homework"]');
        await teacher(page);
        assert.match(await cell(page, '代號丙').textContent(), /未繳交/);
        assert.match(await cell(page, '代號甲').textContent(), /未登記/, 'undoing the batch clears 繳交, so the later 未訂正 goes with it');
        // 個人歷程
        await page.click('.hw-matrix button.linkish:text-is("代號甲")');
        await page.waitForSelector('#hw-student-modal.visible');
        assert.ok((await page.locator('#hw-student-modal tbody tr').count()) >= 3, 'history keeps original + undo events');
        await page.click('#hw-student-modal .modal-actions .btn');
        assert.deepEqual(await strayNullTexts(page), [], 'no stray "null" text (BUG-007)');
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});

test('homework settings, reward rule (off by default), backup round trip', async () => {
    const app = await openApp();
    const { page } = app;
    try {
        await openHomework(page);
        await teacher(page);
        // 類別設定：新增「週記」、停用「國隨」
        await page.click('#hw-settings');
        await page.fill('#hwt-new', '週記');
        await page.click('#hw-settings-modal .label-row:has(#hwt-new) .btn');
        await page.locator('#hw-settings-modal .hw-type-row:has(input.hwt-name[value="國隨"]) .hwt-active').uncheck();
        assert.equal(await page.isChecked('#hw-reward-on'), false, 'reward rule is off by default');
        assert.equal(await page.isChecked('#hw-auto-on'), true, 'v6.2 overdue hearts are on by default');
        assert.equal(await page.inputValue('#hw-auto-hours'), '24');
        await page.fill('#hw-auto-holidays', '2027-01-01\n2027-13-40');
        await page.click('#hw-settings-ok');                                    // 日期格式錯誤 → 提示，不儲存
        assert.equal(await page.isVisible('#hw-settings-modal.visible'), true);
        await page.fill('#hw-auto-holidays', '2027-01-01');
        await page.check('#hw-reward-on');
        await page.click('#hw-settings-ok');
        await page.click('#hw-add');
        const opts = await page.locator('#hw-f-type option').allTextContents();
        assert.ok(opts.includes('週記'));
        assert.ok(!opts.includes('國隨'));
        await page.click('#hw-edit-modal .modal-actions .btn-secondary');
        await addAssignment(page, '週記', '第 12 週');
        // 封存與還原
        await addAssignment(page, '考卷', '暫時的');
        await page.locator('.hw-card:has(.hw-title:text-is("暫時的")) .btn', { hasText: '封存' }).click();
        await page.locator('.hw-card:has(.hw-title:text-is("暫時的"))').waitFor({ state: 'detached' });
        await page.check('.hw-archived-toggle input');
        await page.locator('.hw-card.archived:has(.hw-title:text-is("暫時的")) .btn', { hasText: '還原' }).click();
        await page.locator('.hw-card:not(.archived):has(.hw-title:text-is("暫時的"))').waitFor();   // 等還原後重繪完成
        await page.click('.hw-archived-toggle input');
        await page.locator('.hw-archived-toggle').waitFor({ state: 'detached' });                  // 沒有封存的作業 → 切換鈕消失
        // 全部交齊 → 出現全班獎勵按鈕
        await page.locator('.hw-matrix thead input[type=checkbox]').check();
        await page.click('.hw-batch [data-batch="submitted"]');
        const bonus = page.locator('.hw-card .btn-success', { hasText: '全班交齊' });
        await bonus.waitFor();
        await bonus.click();
        await page.waitForSelector('.hw-tag.good');
        // 備份往返
        await page.click('#back-to-dashboard-btn');
        const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export-data-btn')]);
        const json = JSON.parse(readFileSync(await dl.path(), 'utf8'));
        assert.equal(json.version, 6);
        assert.equal(json.hwAssignments.length, 2);
        assert.equal(json.hwAssignments.filter(a => a.archived).length, 0, 'restored assignment is active again');
        assert.equal(json.hwEvents.length, 3);
        assert.equal(json.xpEvents.length, 1);
        assert.equal(json.xpEvents[0].source, 'hw-bonus');
        assert.ok(json.classes[0].hwTypes.some(t => t.name === '週記'));
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});

test('v6.2 overdue homework adds a heart per school day automatically, once, and the teacher can see why', async () => {
    const now = Date.now(); const day = 86400_000;
    const b = fixture('backup-v5.1.json');
    b.version = 6;
    b.classes[0].hwAutoHeart = { enabled: true, hours: 24, holidays: [], since: now - 30 * day };
    b.hwAssignments = [{ id: 'hw-x', classId: b.classes[0].id, typeId: 'hwt-02', title: 'L9 逾期測試', note: '', assignedDate: localDate(now - 9 * day), dueDate: localDate(now - 9 * day), archived: false, createdAt: now - 9 * day, updatedAt: now - 9 * day }];
    b.hwEvents = [{ id: 'hx-1', classId: b.classes[0].id, assignmentId: 'hw-x', studentId: 's3', field: 'submission', value: 'missing', prev: 'unchecked', prevIds: [], ts: now - 8 * day, date: localDate(now - 8 * day), batchId: null, deviceId: 'dev-e2e', reason: '' }];
    const want = dueHomeworkHearts({ cls: b.classes[0], hwEvents: b.hwEvents, assignments: b.hwAssignments, studentIds: ['s3'], existingIds: new Set(), now: now + 60_000 }).length;
    assert.ok(want >= 4, `expected several school days in 8 calendar days, got ${want}`);
    const file = join(OUT, 'v62-overdue-backup.json');
    writeFileSync(file, JSON.stringify(b));
    const app = await openApp();
    const { page } = app;
    try {
        await importFile(page, file);
        await page.click('.class-card:has(h3:text-is("測試五一班"))');
        await page.waitForSelector('#student-grid .student-card');
        // 匯出備份確認：自動愛心的筆數、固定 id、原因
        const exportEvents = async () => {
            await page.click('#back-to-dashboard-btn');
            const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export-data-btn')]);
            const json = JSON.parse(readFileSync(await dl.path(), 'utf8'));
            await page.click('.class-card:has(h3:text-is("測試五一班"))');
            return json.events.filter(e => e.source === 'hw-auto');
        };
        let hearts = await exportEvents();
        assert.ok(hearts.length === want || hearts.length === want + 1, `got ${hearts.length}, want ${want}`);
        assert.ok(hearts.every(e => e.kind === 'heart' && e.delta === 1 && e.targetId === 's3' && e.id.startsWith('hwheart|hx-1|')));
        assert.match(hearts[0].reason, /作業逾期：國習 L9 逾期測試（未繳交）/);
        // 重新整理：不會重複加
        await reloadAndSignIn(page);
        await page.click('.class-card:has(h3:text-is("測試五一班"))');
        await page.waitForSelector('#student-grid .student-card');
        const again = await exportEvents();
        assert.equal(again.length, hearts.length, 'running again adds nothing');
        hearts = again;
        assert.ok(await cardVal(page, 3, 'heart') >= hearts.length);
        // 批次 A：作業統計多一欄「作業愛心」（這段期間加上、仍然有效的自動愛心）
        await page.click('.nav-tab[data-tab="homework"]');
        await page.waitForSelector('#homework-tab .hw-banner');
        await teacher(page);
        await page.click('#hw-stats');
        await page.waitForSelector('#hw-stats-modal .data-table');
        const heads = await page.$$eval('#hw-stats-modal table:last-of-type thead th', ths => ths.map(t => t.textContent));
        assert.equal(heads.at(-1), '作業愛心');
        const s3 = await page.$$eval('#hw-stats-modal .hw-stat-hearts', tds => tds.map(t => t.textContent));
        assert.ok(s3.includes(String(hearts.length)), `stats column shows ${hearts.length}: ${s3}`);
        await shot(page, 'batchA-teacher-stats-hearts');
        await page.click('#hw-stats-modal .modal-actions .btn');
        // 歷程顯示記錄人＝自動
        await page.click('.nav-tab[data-tab="history"]');
        await page.waitForFunction(() => /自動（作業逾期）/.test(document.body.textContent));
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});

// ---------------------------------------------------------------- v6.4：投影列出座號、延長時間（暫停自動愛心）
const seatsOf = (page, kind) => page.locator(`.hw-card:has(.hw-title:text-is("L9 延長")) .hw-todo.${kind} .hw-seat`).allTextContents();
const pausedSeats = (page) => page.locator('.hw-card:has(.hw-title:text-is("L9 延長")) .hw-seat.paused').allTextContents();
test('v6.4 projection lists seat numbers to correct / hand in; the teacher can extend time for one, several or the whole class', async () => {
    const app = await openApp();
    const { page } = app;
    try {
        await openHomework(page);
        await teacher(page);
        await addAssignment(page, '國習', 'L9 延長');
        await cell(page, '代號甲').click(); await page.click('#hw-cell-modal [data-simple="needs"]');
        await page.waitForFunction(() => !document.querySelector('#hw-cell-modal.visible'));
        await cell(page, '代號丙').click(); await page.click('#hw-cell-modal [data-simple="missing"]');
        await page.waitForFunction(() => !document.querySelector('#hw-cell-modal.visible'));
        // 投影模式：只有座號，沒有姓名
        await page.click('#hw-view-toggle');
        assert.deepEqual(await seatsOf(page, 'needs'), ['1']);
        assert.deepEqual(await seatsOf(page, 'missing'), ['3']);
        assert.match(await page.textContent('.hw-card:has(.hw-title:text-is("L9 延長")) .hw-todo.needs'), /還沒訂正 1 人/);
        const publicText = await page.textContent('#homework-tab');
        for (const nm of NAMES) assert.ok(!publicText.includes(nm), `projection view must not show ${nm}`);
        assert.deepEqual(await axe(page, '.hw-card'), []);
        await shot(page, 'v64-homework-seats');
        // 單一學生延長：丙（未繳交）生病 +2 天
        await teacher(page);
        await cell(page, '代號丙').click();
        assert.match(await page.textContent('#hw-cell-modal .hw-extend'), /延長時間/);
        assert.equal(await page.locator('#hw-cell-modal [data-ext-cancel]').count(), 0, 'nothing to cancel yet');
        await page.click('#hw-cell-modal .hw-pill[data-reason="生病"]');
        assert.equal(await page.getAttribute('#hw-cell-modal .hw-pill[data-reason="生病"]', 'aria-pressed'), 'true');
        await page.click('#hw-cell-modal [data-ext-days="2"]');
        await page.waitForFunction(() => !document.querySelector('#hw-cell-modal.visible'));
        assert.match(await cell(page, '代號丙').textContent(), /⏸ 到/);
        assert.match(await cell(page, '代號丙').textContent(), /未繳交/, 'the state itself does not change');
        await page.click('#hw-view-toggle');
        assert.deepEqual(await pausedSeats(page), ['3']);
        assert.match(await page.textContent('.hw-card:has(.hw-title:text-is("L9 延長"))'), /暫時不會加愛心/);
        // 再打開：顯示目前延長到什麼時候；取消延長
        await teacher(page);
        await cell(page, '代號丙').click();
        assert.match(await page.textContent('#hw-cell-modal .hw-ext-now'), /目前延長到 .*（生病）/);
        await shot(page, 'v64-homework-extend-cell');
        await page.click('#hw-cell-modal [data-ext-cancel]');
        await page.waitForFunction(() => !document.querySelector('#hw-cell-modal.visible'));
        assert.doesNotMatch(await cell(page, '代號丙').textContent(), /⏸/);
        // 歷程看得到延長與取消
        await page.click('.hw-matrix button.linkish:text-is("代號丙")');
        await page.waitForSelector('#hw-student-modal.visible');
        const hist = await page.textContent('#hw-student-modal tbody');
        assert.match(hist, /延長/); assert.match(hist, /取消延長/);
        await page.click('#hw-student-modal .modal-actions .btn');
        // 批次：甲、乙一起 +1 天
        await rowCheckbox(page, '代號甲').check();
        await rowCheckbox(page, '代號乙').check();
        await page.click('.hw-batch [data-batch="extend"]');
        await page.waitForSelector('#hw-extend-modal.visible');
        assert.match(await page.textContent('#hw-extend-modal h2'), /已勾選 2 人/);
        await page.click('#hw-extend-modal [data-ext-days="1"]');
        await page.waitForFunction(() => !document.querySelector('#hw-extend-modal.visible'));
        assert.match(await cell(page, '代號甲').textContent(), /⏸/);
        assert.match(await cell(page, '代號乙').textContent(), /⏸/);
        assert.doesNotMatch(await cell(page, '代號丙').textContent(), /⏸/);
        assert.equal(await page.locator('#hw-undo-batch').isDisabled(), true, 'an extension is not offered as "undo last batch"');
        // 整份作業全班延長到指定日期
        const day = localDate(Date.now() + 6 * 86400_000);
        await page.click('.hw-card:has(.hw-title:text-is("L9 延長")) [data-extend-all]');
        await page.waitForSelector('#hw-extend-modal.visible');
        assert.match(await page.textContent('#hw-extend-modal h2'), /全班（3 人）/);
        assert.match(await page.textContent('#hw-extend-modal .hw-ext-now'), /2 位已經在延長中/);
        await page.fill('#hw-extend-modal .hw-ext-date', day);
        await page.click('#hw-extend-modal [data-ext-date]');
        await page.waitForFunction(() => !document.querySelector('#hw-extend-modal.visible'));
        for (const nm of NAMES) assert.match(await cell(page, nm).textContent(), new RegExp(`⏸ 到 ${Number(day.slice(5, 7))}/${Number(day.slice(8))}$`));
        // 設定：關掉座號名單 → 投影只剩匿名統計；重新整理後仍關閉
        await page.click('#hw-settings');
        assert.equal(await page.isChecked('#hw-show-seats'), true, 'on by default');
        await page.uncheck('#hw-show-seats');
        await page.click('#hw-settings-ok');
        await page.click('#hw-view-toggle');
        assert.equal(await page.locator('.hw-todo').count(), 0);
        assert.match(await page.textContent('.hw-banner.public'), /只顯示匿名統計/);
        await reloadAndSignIn(page);
        await page.click('.class-card:has(h3:text-is("測試五一班"))');
        await page.click('.nav-tab[data-tab="homework"]');
        await page.waitForSelector('#homework-tab .hw-banner');
        assert.equal(await page.locator('.hw-todo').count(), 0, 'setting persisted');
        await teacher(page);
        assert.match(await cell(page, '代號丙').textContent(), /⏸/, 'extension persisted');
        assert.deepEqual(await strayNullTexts(page), [], 'no stray "null" text (BUG-007)');
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});

// ---------------------------------------------------------------- 批次 B：跨日期未完成總表（依學生／依作業）與繳交率（分母＝應交人數，標示未登記／免交）
test('batch B: cross-date incomplete summary (by student / by assignment), submitRate uses expected denominator and marks unchecked/exempt', async () => {
    const now = Date.now(); const day = 86400_000;
    const today = localDate(now);
    const pastAssigned = localDate(now - 9 * day);
    const pastDue = localDate(now - 7 * day);
    const futureDue = localDate(now + 3 * day);
    const b = fixture('backup-v5.1.json');
    b.version = 6;
    const cid = b.classes[0].id;
    // 擴充到 6 位合成學生以便同時覆蓋：已交、未繳交、未訂正、未登記、免交、全部完成
    b.students.push(
        { id: 's4', classId: cid, seat: 4, name: '代號丁', group: 1 },
        { id: 's5', classId: cid, seat: 5, name: '代號戊', group: 2 },
        { id: 's6', classId: cid, seat: 6, name: '代號己', group: 2 },
    );
    b.classes[0].hwAutoHeart = { enabled: true, hours: 24, holidays: [], since: now - 30 * day, skipBefore: now - 30 * day };
    b.hwAssignments = [
        // 過去已逾期作業（跨日期，不在今天頁面上）
        { id: 'hw-past', classId: cid, typeId: 'hwt-02', title: 'L5 逾期', note: '', assignedDate: pastAssigned, dueDate: pastDue, archived: false, createdAt: now - 9 * day, updatedAt: now - 9 * day },
        // 今天作業 A（期限在未來 → 未逾期）：6 人中 2 已交、1 免交、1 未繳交、2 未登記 → 應交 5 人，繳交率 2/5 = 40%，未登記 2 人，免交 1 人
        { id: 'hw-today-a', classId: cid, typeId: 'hwt-09', title: 'P20 檢核', note: '', assignedDate: today, dueDate: futureDue, archived: false, createdAt: now - 2000, updatedAt: now - 2000 },
        // 今天作業 B（只登記 2 人已交、4 人未登記）：應交 6 人，繳交率 2/6 = 33%（絕不誤顯示 100%），未登記 4 人
        { id: 'hw-today-b', classId: cid, typeId: 'hwt-01', title: 'L7 隨堂', note: '', assignedDate: today, dueDate: futureDue, archived: false, createdAt: now - 1000, updatedAt: now - 1000 },
        // 已封存作業（不應出現在未完成總表）
        { id: 'hw-arch', classId: cid, typeId: 'hwt-11', title: '已封存考卷', note: '', assignedDate: pastAssigned, dueDate: pastDue, archived: true, createdAt: now - 10 * day, updatedAt: now - 10 * day },
    ];
    const mkEv = (id, assignmentId, studentId, field, value, ts) => ({
        id, classId: cid, assignmentId, studentId, field, value, prev: field === 'submission' ? 'unchecked' : 'ungraded',
        prevIds: [], ts, date: localDate(ts), batchId: null, deviceId: 'dev-e2e', reason: '',
    });
    b.hwEvents = [
        // hw-past (已逾期): s3 未繳交（累積愛心）、s1 已交+未訂正（累積愛心）、s6 已交+已訂正
        mkEv('e-p1', 'hw-past', 's3', 'submission', 'missing', now - 8 * day),
        mkEv('e-p2', 'hw-past', 's1', 'submission', 'submitted', now - 8 * day),
        mkEv('e-p3', 'hw-past', 's1', 'correction', 'needs', now - 8 * day + 1000),
        mkEv('e-p4', 'hw-past', 's6', 'submission', 'submitted', now - 8 * day),
        mkEv('e-p5', 'hw-past', 's6', 'correction', 'done', now - 8 * day + 1000),
        // hw-today-a (未逾期): s1, s2 已交（s2 未訂正）, s3 未繳交, s4 免交, s5/s6 未登記
        mkEv('e-a1', 'hw-today-a', 's1', 'submission', 'submitted', now - 1000),
        mkEv('e-a2', 'hw-today-a', 's2', 'submission', 'submitted', now - 1000),
        mkEv('e-a3', 'hw-today-a', 's2', 'correction', 'needs', now - 900),
        mkEv('e-a4', 'hw-today-a', 's3', 'submission', 'missing', now - 1000),
        mkEv('e-a5', 'hw-today-a', 's4', 'submission', 'exempt', now - 1000),
        // hw-today-b (未逾期): 只有 s1, s2 已交，其餘 4 人未登記
        mkEv('e-b1', 'hw-today-b', 's1', 'submission', 'submitted', now - 500),
        mkEv('e-b2', 'hw-today-b', 's2', 'submission', 'submitted', now - 500),
        // hw-arch (已封存): s5 未繳交 → 絕不列入未完成總表
        mkEv('e-x1', 'hw-arch', 's5', 'submission', 'missing', now - 8 * day),
    ];
    const file = join(OUT, 'batchB-overview-backup.json');
    writeFileSync(file, JSON.stringify(b));
    const app = await openApp();
    const { page } = app;
    try {
        await importFile(page, file);
        await page.click('#backup-reminder-later').catch(() => {});
        await page.click('.class-card:has(h3:text-is("測試五一班"))');
        await page.click('.nav-tab[data-tab="homework"]');
        await page.waitForSelector('#homework-tab .hw-card');
        await settleScreenTransitions(page);
        await page.locator('#notice.show').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});

        // 1. 投影模式：作業卡片繳交率以應交人數為分母，並標出「未登記 N 人」與「免交 N 人」；總表不可出現，姓名不可洩漏
        assert.equal(await page.locator('#hw-mode-summary').count(), 0, 'summary switcher hidden in projection mode');
        const cardA = page.locator('.hw-card:has(.hw-title:text-is("P20 檢核"))');
        assert.match(await cardA.textContent(), /2 \/ 5/);
        assert.match(await cardA.textContent(), /40%繳交率|40%\s*繳交率/);
        assert.match(await cardA.locator('.hw-unchecked').textContent(), /未登記 2 人/);
        assert.match(await cardA.locator('.hw-exempt').textContent(), /免交 1 人/);
        const cardB = page.locator('.hw-card:has(.hw-title:text-is("L7 隨堂"))');
        assert.match(await cardB.textContent(), /2 \/ 6/);
        assert.match(await cardB.textContent(), /33%繳交率|33%\s*繳交率/);
        assert.doesNotMatch(await cardB.textContent(), /100%/, 'partial check must not show misleading 100%');
        assert.match(await cardB.locator('.hw-unchecked').textContent(), /未登記 4 人/);
        const pubText = await page.textContent('#homework-tab');
        for (const nm of [...NAMES, '代號丁', '代號戊', '代號己']) assert.ok(!pubText.includes(nm), `projection view must not leak ${nm}`);
        await page.screenshot({ path: join(OUT, 'batchB-card-submit-rate.png'), fullPage: true });

        // 2. 教師檢視：保留一天一頁與追蹤清單；統計視窗「依類別」繳交率同步用應交人數為分母
        await teacher(page);
        await page.waitForSelector('#hw-mode-summary');
        assert.equal(await page.locator('.hw-matrix').count(), 1, 'daily matrix preserved');
        assert.equal(await page.locator('.hw-follow').count(), 1, 'follow-up lists preserved');
        assert.match(await page.textContent('#hw-mode-summary'), /所有未完成總表（4）/);
        await page.click('#hw-stats');
        await page.waitForSelector('#hw-stats-modal .data-table');
        // 「國隨」只有 hw-today-b（2/6 = 33%），不是 100%；「數習」只有 hw-today-a（2/5 = 40%）
        const typeRows = await page.$$eval('#hw-stats-modal table:first-of-type tbody tr', trs => trs.map(tr => [...tr.cells].map(td => td.textContent.trim())));
        const rowG = typeRows.find(r => r[0] === '國隨');
        const rowS = typeRows.find(r => r[0] === '數習');
        assert.equal(rowG?.[2], '33%', 'stats by-type submitRate uses expected denominator');
        assert.equal(rowS?.[2], '40%', 'stats by-type submitRate excludes exempt and includes unchecked');
        await page.click('#hw-stats-modal .modal-actions .btn');

        // 3. 切換到「所有未完成總表」→ 預設「依學生」檢視
        await page.click('#hw-mode-summary');
        await page.waitForSelector('#hw-summary [data-view="student"]');
        const studentGroups = await page.locator('#hw-summary .hw-sum-group').all();
        assert.equal(studentGroups.length, 3, 'only s1, s2, s3 have incomplete items (s4/s5/s6 excluded, archived excluded)');
        const sumStudentText = await page.textContent('#hw-summary');
        assert.doesNotMatch(sumStudentText, /已封存考卷/, 'archived assignment never appears');
        assert.doesNotMatch(sumStudentText, /代號己/, 'completed student never appears');
        // s3 同時有跨日期的逾期未繳交（L5 逾期，有作業愛心）與今日未逾期未繳交（P20 檢核，0 顆愛心）
        const s3Group = page.locator('#hw-summary .hw-sum-group[data-sid="s3"]');
        assert.match(await s3Group.textContent(), /L5 逾期/);
        assert.match(await s3Group.textContent(), /P20 檢核/);
        assert.equal(await s3Group.locator('[data-overdue="true"]').count(), 1);
        assert.equal(await s3Group.locator('[data-overdue="false"]').count(), 1);
        const s3PastHearts = Number(await s3Group.locator('[data-aid="hw-past"] [data-hearts]').getAttribute('data-hearts'));
        assert.ok(s3PastHearts >= 3, `overdue missing item shows accrued hearts (${s3PastHearts})`);
        assert.equal(await s3Group.locator('[data-aid="hw-today-a"] [data-hearts]').getAttribute('data-hearts'), '0');
        // s1 有逾期未訂正（有作業愛心）
        const s1Group = page.locator('#hw-summary .hw-sum-group[data-sid="s1"]');
        assert.match(await s1Group.textContent(), /未訂正/);
        assert.ok(Number(await s1Group.locator('[data-aid="hw-past"] [data-hearts]').getAttribute('data-hearts')) >= 3);
        assert.deepEqual(await overflow(page), [], 'no horizontal overflow on summary by-student');
        assert.deepEqual(await axe(page, '#homework-tab'), [], 'axe clean on summary by-student');
        await page.screenshot({ path: join(OUT, 'batchB-summary-by-student.png'), fullPage: true });

        // 4. 切換到「依作業」檢視
        await page.click('#hw-summary-by-assignment');
        await page.waitForSelector('#hw-summary [data-view="assignment"]');
        const assignIds = await page.locator('#hw-summary .hw-sum-group').evaluateAll(els => els.map(e => e.dataset.aid));
        assert.deepEqual(assignIds, ['hw-past', 'hw-today-a'], 'overdue assignment first, then active incomplete assignment; archived excluded');
        const pastGroup = page.locator('#hw-summary .hw-sum-group[data-aid="hw-past"]');
        assert.match(await pastGroup.textContent(), /已逾期/);
        assert.match(await pastGroup.textContent(), /代號甲/);
        assert.match(await pastGroup.textContent(), /代號丙/);
        assert.deepEqual(await overflow(page), [], 'no horizontal overflow on summary by-assignment');
        assert.deepEqual(await axe(page, '#homework-tab'), [], 'axe clean on summary by-assignment');
        await page.screenshot({ path: join(OUT, 'batchB-summary-by-assignment.png'), fullPage: true });

        // 5. 延長中不標成逾期：在總表開詳情幫 s3 的逾期作業延長 +2 天 → 只顯示 ⏸ 延長，不出現紅標「已逾期」
        await page.locator('#hw-summary .hw-sum-item[data-aid="hw-past"][data-sid="s3"] button', { hasText: '詳情' }).click();
        await page.waitForSelector('#hw-cell-modal.visible');
        await page.click('#hw-cell-modal [data-ext-days="2"]');
        await page.waitForFunction(() => !document.querySelector('#hw-cell-modal.visible'));
        const s3PastItem = page.locator('#hw-summary .hw-sum-item[data-aid="hw-past"][data-sid="s3"]');
        assert.match(await s3PastItem.textContent(), /⏸ 到/);
        assert.doesNotMatch(await s3PastItem.textContent(), /已逾期/, 'extended cell must not show overdue badge');
        assert.equal(await s3PastItem.locator('[data-overdue="true"]').count(), 0);
        // 切回依學生檢視：s3 頂部標籤也不再顯示「已逾期」
        await page.click('#hw-summary-by-student');
        await page.waitForSelector('#hw-summary [data-view="student"]');
        assert.equal(await page.locator('#hw-summary .hw-sum-group[data-sid="s3"] [data-overdue="true"]').count(), 0);
        assert.doesNotMatch(await page.locator('#hw-summary .hw-sum-group[data-sid="s3"] .hw-sum-group-head').textContent(), /已逾期/);

        // 6. 在總表直接按「已訂正」快捷鍵 → 該項即時消失、總數從 4 降成 3
        await page.locator('#hw-summary .hw-sum-item[data-aid="hw-today-a"][data-sid="s2"] .btn-success').click();
        await page.waitForFunction(() => /所有未完成總表（3）/.test(document.querySelector('#hw-mode-summary')?.textContent || ''));

        // 7. 切回投影模式 → 總表立即收起、無任何姓名殘留
        await page.click('#hw-view-toggle');
        assert.equal(await page.locator('#hw-summary').count(), 0);
        const pubAfter = await page.textContent('#homework-tab');
        for (const nm of [...NAMES, '代號丁', '代號戊', '代號己']) assert.ok(!pubAfter.includes(nm), `projection view must stay anonymous after returning from summary (${nm})`);
        assert.deepEqual(await strayNullTexts(page), [], 'no stray "null" text');
        assert.deepEqual(app.errors, []);
    } finally { await app.close(); }
});
