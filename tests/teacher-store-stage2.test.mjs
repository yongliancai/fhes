// 老師端主機階段 2：差異清單、主機只收副本、正本切換、資料庫升級、本機試用設定（全部合成資料）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { makeStore, TEACHER_A, TEACHER_B } from './helpers/teacher-store-harness.mjs';
import { createMemoryLocal } from './helpers/sheets-emulator.mjs';
import { copyToHost, verifyHost, withoutLocalNames, createHostApi } from '../src/sync/host-adapter.js';
import { createLoginProof } from '../src/auth/login-proof.js';
import { SYNC_TABLES } from '../src/sync/schema.js';
import { hostMode, syncTarget, textsWithNames, HOST_TARGET } from '../src/core/sync-target.js';
import { openTeacherDb, TEACHER_SCHEMA_VERSION } from '../server/teacher/db.mjs';
import { nonceOf, WIPE_CONFIRM, REOPEN_CONFIRM } from '../server/teacher/app.mjs';
import { withTeacherStore } from '../scripts/serve.mjs';
import { TEACHER_STORE_BASE } from '../src/config.js';

const copy = (api, raw, extra = {}) => copyToHost({ api, local: withoutLocalNames(raw), tables: SYNC_TABLES, ...extra });
const ids = (m, t = 'events') => (m.tables[t] || []).filter(r => !r[4]).map(r => r[0]).sort();
const events = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `e${i + from}`, delta: 1 }));

test('manifest: only changed rows travel after the first time, and the merged list always equals a fresh full list', async () => {
    const H = await makeStore();
    try {
        const a = await H.client(TEACHER_A, 'dev-aaaa'); const b = await H.client(TEACHER_A, 'dev-bbbb'); const other = await H.client(TEACHER_B, 'dev-cccc');
        const raw = createMemoryLocal({ events: events(5) }); await copy(a, raw); await copy(other, createMemoryLocal({ events: events(3, 100) }));
        assert.equal(ids(await b.manifest()).length, 5);
        raw.put('events', { id: 'e1', delta: 9 }); raw.del('events', 'e2'); raw.put('events', { id: 'new', delta: 1 }); await copy(a, raw);
        let bytes = null; const watched = createHostApi({ base: 'https://store.example.test', now: () => H.clock.t, fetchFn: async (...x) => { const r = await H.fetch(...x); return { ...r, json: async () => { const d = await r.json(); if (/manifest/.test(x[0])) bytes = d; return d; } }; } });
        await watched.connect({ ...(await H.proof()), deviceId: 'dev-dddd' }); await watched.manifest(); assert.equal(bytes.full, true);
        raw.put('events', { id: 'e3', delta: 7 }); await copy(a, raw); const merged = await watched.manifest();
        assert.deepEqual([bytes.full, bytes.tables.events.map(r => r[0])], [false, ['e3']]);
        const fresh = await H.client(TEACHER_A, 'dev-eeee'); const sort = (m) => Object.fromEntries(Object.entries(m.tables).map(([t, r]) => [t, [...r].sort((x, y) => x[0] < y[0] ? -1 : 1)]));
        assert.deepEqual(sort(merged), sort(await fresh.manifest())); assert.deepEqual(ids(await b.manifest()), ['e0', 'e1', 'e3', 'e4', 'new']);
        // 別的老師拿到這個 cursor 也只看得到自己的資料
        const cursor = H.requests.filter(r => /since=/.test(r.search)).at(-1).search;
        const s = (await H.login(await H.proof({ account: TEACHER_B }), 'dev-ffff')).json().token;
        const r = (await H.app.inject({ method: 'GET', url: `/api/store/manifest${cursor}`, headers: { authorization: `Bearer ${s}` } })).json();
        assert.deepEqual([r.full, ids(r)], [true, ['e100', 'e101', 'e102']]);
        for (const bad of ['?since=x', '?since=1', `${cursor}&teacherId=t`]) assert.equal((await H.app.inject({ method: 'GET', url: `/api/store/manifest${bad}`, headers: { authorization: `Bearer ${s}` } })).statusCode, 400);
    } finally { await H.close(); }
});

test('manifest: rows missing from the merged list, or a wiped store, force a full reload', async () => {
    const H = await makeStore();
    try {
        const a = await H.client(TEACHER_A, 'dev-aaaa'); await copy(a, createMemoryLocal({ events: events(4) })); await a.manifest();
        // 不經過 API 少了一筆（例如資料庫被動過）：筆數對不上 → 重新拿全部，不會沿用舊清單
        H.db.prepare("DELETE FROM teacher_rows WHERE id = 'e1'").run(); H.requests.length = 0;
        assert.deepEqual(ids(await a.manifest()), ['e0', 'e2', 'e3']); assert.deepEqual(H.requests.map(r => !!r.search), [true, false]);
        const b = await H.client(TEACHER_A, 'dev-bbbb'); await b.wipe(WIPE_CONFIRM); await assert.rejects(a.manifest(), e => e.kind === 'deleted');
        await b.reopen(REOPEN_CONFIRM); await copy(b, createMemoryLocal({ events: events(3, 50) }));
        assert.deepEqual(ids(await a.manifest()), ['e50', 'e51', 'e52']);
    } finally { await H.close(); }
});

test('copy: host equals this computer, this computer is never written, names stay here, nothing is resent', async () => {
    const H = await makeStore();
    try {
        const api = await H.client(); const data = { students: [{ id: 's1', classId: 'c1', seat: 1, name: '合成學生姓名甲' }], events: events(1200) };
        const inner = createMemoryLocal(data); const frozen = JSON.stringify(inner.all('events')) + JSON.stringify(inner.all('students'));
        const raw = { ...inner, apply: () => assert.fail('the copy must not write to this computer'), setState: () => assert.fail('the copy must not touch sync state') };
        const r = await copy(api, raw); assert.deepEqual([r.uploaded, r.removed, r.expected.size], [1201, 0, 1201]);
        assert.deepEqual(await verifyHost({ api, expected: r.expected }), { checked: 1201, different: 0, wrong: [] });
        assert.ok(!H.requests.some(x => x.body.includes('合成學生姓名')));
        const again = await copy(api, raw); assert.deepEqual([again.uploaded, again.removed], [0, 0]);
        assert.equal(JSON.stringify(inner.all('events')) + JSON.stringify(inner.all('students')), frozen);
        // 核對抓得到：內容不同、少一筆、損壞
        const wrong = new Map(r.expected); wrong.set('events|e1', '0'.repeat(16)); wrong.set('events|ghost', '1'.repeat(16)); H.db.prepare("UPDATE teacher_rows SET content = x'00' WHERE id = 'e2'").run();
        const v = await verifyHost({ api, expected: wrong }); assert.deepEqual([v.different, v.wrong.sort()], [3, ['events|e1', 'events|e2', 'events|ghost']]);
    } finally { await H.close(); }
});

test('copy: a computer that lost most of its data does not empty the host unless the teacher confirms', async () => {
    const H = await makeStore();
    try {
        const api = await H.client(); await copy(api, createMemoryLocal({ events: events(300) })); const live = () => H.db.prepare('SELECT COUNT(*) n FROM teacher_rows WHERE deleted = 0').get().n;
        const few = createMemoryLocal({ events: events(100) });
        await assert.rejects(copy(api, few), e => e.kind === 'confirm' && /少了 200 筆/.test(e.message)); assert.equal(live(), 300);
        assert.equal((await copy(api, createMemoryLocal({ events: events(280) }))).removed, 20); assert.equal(live(), 280);
        assert.equal((await copy(api, few, { allowDeletes: true })).removed, 180); assert.equal(live(), 100);
    } finally { await H.close(); }
});

test('only one cloud master: the spreadsheet or the host, and no host address means no host at all', () => {
    const sheet = { spreadsheetId: 'S1' };
    assert.deepEqual([null, {}, sheet, { ...sheet, host: 'copy' }, { ...sheet, host: 'main' }, { host: 'main' }, { host: 'copy' }].map(s => [hostMode(s, true), syncTarget(s, true)]),
        [[null, null], [null, null], [null, 'S1'], ['copy', 'S1'], ['copy', 'S1'], ['main', HOST_TARGET], [null, null]]);
    assert.deepEqual([hostMode({ host: 'main' }, false), syncTarget({ host: 'main' }, false), hostMode({ ...sheet, host: 'copy' }, false)], [null, null, null]);
    const S = { students: [{ name: '王小明' }, { name: '12號' }, { name: '甲' }], events: [{ reason: '王小明幫忙' }, { reason: '12號 甲 回答' }, { reviewNote: '問王小明' }], hwAssignments: [{ title: '作業', note: '王小明補交' }] };
    assert.equal(textsWithNames(S), 3); assert.equal(textsWithNames({ ...S, students: [] }), 0);
});

test('teacher database: version 1 is upgraded in place and keeps every row', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fhes-t2-')); const file = join(dir, 't.db');
    try {
        let db = openTeacherDb(file);
        db.exec("DROP INDEX teacher_rows_seq; ALTER TABLE teacher_rows DROP COLUMN seq; INSERT INTO teachers VALUES ('t1','h','active',NULL,1); INSERT INTO teacher_rows VALUES ('t1','events','e1',3,x'01',0,1,'dev-a',1,x'02');");
        db.pragma('user_version = 1'); db.close();
        db = openTeacherDb(file); assert.equal(db.pragma('user_version', { simple: true }), TEACHER_SCHEMA_VERSION);
        const r = db.prepare('SELECT * FROM teacher_rows').get(); assert.deepEqual([r.id, r.rev, r.seq, r.content.toString('hex')], ['e1', 3, 0, '02']); db.close();
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('login proof matches the server, and the page gives the student system only the credential and nonce', async () => {
    const p = await createLoginProof(); assert.equal(p.nonce, nonceOf(p.verifier)); assert.notEqual((await createLoginProof()).verifier, p.verifier);
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(html, /studentHandoff = hostHandoff && \{ credential: hostHandoff\.credential, nonce: hostHandoff\.nonce \};/);
    assert.match(html, /initStudentAdminUI\(\{ app, base: STUDENT_API_BASE, handoff: studentHandoff \}\)/);
});

test('host address: empty or a bare https origin in config; the local trial server changes only its own config file', () => {
    if (TEACHER_STORE_BASE) assert.equal(new URL(TEACHER_STORE_BASE).origin, TEACHER_STORE_BASE);
    if (TEACHER_STORE_BASE) assert.match(TEACHER_STORE_BASE, /^https:/);
    const config = readFileSync(new URL('../src/config.js', import.meta.url)); const t = withTeacherStore('https://store.example.test/x');
    assert.match(t('/src/config.js', null, config).toString(), /TEACHER_STORE_BASE = 'https:\/\/store\.example\.test';/);
    assert.match(t('/src/config.js', null, config).toString(), /STUDENT_API_BASE = '';/, 'a trial never talks to the live student system');
    assert.equal(t('/index.html', null, config), config);
    withTeacherStore('http://localhost:8791'); for (const bad of ['http://store.example.test', 'ftp://localhost', 'x']) assert.throws(() => withTeacherStore(bad));
});

test('deploy examples: the settings are accepted, nothing is shared with the student system, no key in any file', async () => {
    const { teacherConfigFromEnv } = await import('../server/teacher/main.mjs'); const { backupRe } = await import('../server/backup.mjs');
    const file = (n) => readFileSync(new URL(`../deploy/${n}`, import.meta.url), 'utf8');
    const env = (n) => Object.fromEntries(file(n).split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    const main = env('fhes-teacher.env.example'); const back = env('fhes-teacher-backup.env.example'); const student = env('fhes-student.env.example'); const unit = file('fhes-teacher.service.example');
    assert.throws(() => teacherConfigFromEnv(main), /FHES_IP_SALT/, 'placeholder salt is rejected');
    const c = teacherConfigFromEnv({ ...main, FHES_IP_SALT: 'f'.repeat(64) }); assert.deepEqual([c.host, c.port, c.trustProxy, c.logger], ['127.0.0.1', 8791, 1, false]);
    assert.equal(back.FHES_DB_PATH, c.dbPath); assert.ok(backupRe(back.FHES_BACKUP_PREFIX));
    for (const k of ['FHES_DB_PATH', 'FHES_BACKUP_DIR', 'FHES_BACKUP_KEY_FILE', 'FHES_PORT']) assert.notEqual({ ...main, ...back }[k], student[k], k);
    assert.ok(c.unlockPath.startsWith(`/run/${/^RuntimeDirectory=(.+)$/m.exec(unit)[1].trim()}/`)); assert.match(unit, /^RuntimeDirectoryMode=0700\r?$/m); assert.match(unit, /^LimitCORE=0\r?$/m); assert.match(unit, /^MemorySwapMax=0\r?$/m);
    for (const n of ['fhes-teacher.service.example', 'fhes-teacher-backup.service.example', 'fhes-teacher.env.example', 'fhes-teacher-backup.env.example']) assert.doesNotMatch(file(n), /[0-9a-f]{64}/i);
    const nginx = file('nginx-fhes-teacher.conf.example'); assert.ok(nginx.includes(`proxy_pass http://127.0.0.1:${c.port};`)); assert.doesNotMatch(nginx, /proxy_add_x_forwarded_for/);
});

test('drill script: upload, simultaneous student logins, backup, restore and wrong keys all pass on a small data set', async () => {
    const { execFile } = await import('node:child_process'); const { fileURLToPath } = await import('node:url');
    const r = await new Promise(ok => execFile(process.execPath, [fileURLToPath(new URL('../scripts/teacher-store-drill.mjs', import.meta.url)), '--rows=300', '--rounds=1'], { timeout: 110_000 }, (e, out, err) => ok({ code: e ? e.code : 0, out, err })));
    assert.equal(r.code, 0, r.out + r.err); assert.equal((r.out.match(/^PASS/gm) || []).length, 4); assert.doesNotMatch(r.out, /[0-9a-f]{64}/i);
});
