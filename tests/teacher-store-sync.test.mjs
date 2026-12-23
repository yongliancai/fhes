// 老師端主機同步：真的同步引擎＋真的 API。10,000 筆前後逐筆比對、姓名不上傳、衝突、斷線重送（全部合成資料）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildFixture } from './helpers/v62-fixture.mjs';
import { makeStore, TEACHER_A, TEACHER_B } from './helpers/teacher-store-harness.mjs';
import { createMemoryLocal } from './helpers/sheets-emulator.mjs';
import { createSyncEngine } from '../src/sync/engine.js';
import { createHostAdapter, withoutLocalNames } from '../src/sync/host-adapter.js';
import { SYNC_TABLES } from '../src/sync/schema.js';
import { STORE_TABLES, withoutNames, blockedField, withLocalNames } from '../src/core/teacher-store.js';
import { stableStringify } from '../src/core/ids.js';
import { WIPE_CONFIRM } from '../server/teacher/app.mjs';

const TOTAL = 10_000; const NAME = (i) => `合成學生姓名${i}`;
const buildData = (total = TOTAL) => {
    const students = Array.from({ length: 30 }, (_, i) => ({ id: `s${i + 1}`, classId: 'c1', seat: i + 1, name: NAME(i + 1), group: i % 5 + 1, removed: false }));
    const dailySnapshots = Array.from({ length: 90 }, (_, d) => ({ id: `c1|d${d}`, classId: 'c1', date: `d${d}`, settledAt: d, v: 5.1, groups: { 1: { score: d } }, sessionTotals: {},
        students: Object.fromEntries(students.map(s => [s.id, { name: s.name, seat: s.seat, scoreTotal: d, earnedTotal: d, scoreByReason: { 回答問題: d } }])) }));
    const base = {
        classes: [{ id: 'c1', name: '合成班', groupCount: 5, scoreReasons: ['回答問題'], updatedAt: 1, deleted: false }], students, dailySnapshots,
        hwAssignments: Array.from({ length: 100 }, (_, i) => ({ id: `a${i}`, classId: 'c1', title: `作業 ${i}`, note: null, archived: false })),
        hwEvents: Array.from({ length: 2000 }, (_, i) => ({ id: `h${i}`, classId: 'c1', assignmentId: `a${i % 100}`, studentId: `s${i % 30 + 1}`, field: 'submission', value: 'submitted', prevIds: [], ts: i })),
        xpEvents: Array.from({ length: 50 }, (_, i) => ({ id: `x${i}`, classId: 'c1', scope: 'group', scopeId: i % 5 + 1, delta: i, voided: false })),
        grants: Array.from({ length: 20 }, (_, i) => ({ id: `g|c1|group|1|land-${i}`, classId: 'c1', itemId: `land-${i}`, revoked: false })),
        specialItems: [{ id: 'sp-1', classId: 'c1', name: '合成海豚', tagIds: [] }],
        settings: [{ id: 'lastSettledDate', value: { c1: '2026-12-22' } }],
    };
    const n = Object.values(base).reduce((x, l) => x + l.length, 0);
    base.events = Array.from({ length: total - n }, (_, i) => ({ id: `e${i}`, classId: 'c1', targetType: 'student', targetId: `s${i % 30 + 1}`, kind: i % 7 ? 'score' : 'heart', delta: i % 5 + 1, reason: '回答問題 "A" \\ 😀', status: 'confirmed', redeem: false, ts: 1e12 + i, undoOf: null, ratio: i / 3 }));
    return base;
};
const device = async (H, id, data = {}, account = TEACHER_A) => {
    const raw = createMemoryLocal(data); const local = withoutLocalNames(raw); const api = await H.client(account, id);
    const engine = createSyncEngine({ local, remote: createHostAdapter({ api, local }), deviceId: id, now: () => H.clock.t });
    return { raw, local, api, ...engine };
};
const dump = (raw, map = (t, e) => e) => new Map(STORE_TABLES.flatMap(t => raw.all(t).map(e => [`${t}|${e.id}`, stableStringify(map(t, e))])));
const sameRows = (got, want) => { assert.equal(got.size, want.size); for (const [k, v] of want) assert.equal(got.get(k), v, k); };

test('10,000 rows: teacher\'s data unchanged, host copy identical row by row, a second computer gets the same rows; no name leaves the computer', async () => {
    const H = await makeStore();
    try {
        const data = buildData(); const before = dump(createMemoryLocal(data)); assert.equal(before.size, TOTAL);
        const a = await device(H, 'dev-aaaa', data); const s1 = await a.sync();
        assert.deepEqual([s1.appended, s1.pulled, s1.conflicts, s1.badRows, s1.raced], [TOTAL, 0, 0, 0, 0]);
        sameRows(dump(a.raw), before);                                                              // 這台電腦：含姓名，一筆都沒變
        // 主機：不經過引擎，逐筆讀回來比對
        const host = new Map(); const man = (await a.api.manifest()).tables;
        for (const [t, rows] of Object.entries(man)) for (let i = 0; i < rows.length; i += 500)
            for (const r of (await a.api.readRows(t, rows.slice(i, i + 500).map(x => x[0]), true)).rows) host.set(`${t}|${r.id}`, stableStringify(r.entity));
        const nameless = dump(createMemoryLocal(data), withoutNames);
        sameRows(host, nameless);
        assert.ok(!H.requests.some(r => r.body.includes('合成學生姓名')), 'a student name was sent');
        // 第二台、完全空白的電腦
        const b = await device(H, 'dev-bbbb'); const s2 = await b.sync();
        assert.deepEqual([s2.pulled, s2.pushed, s2.conflicts], [TOTAL, 0, 0]);
        sameRows(dump(b.raw, withoutNames), nameless);
        assert.equal(b.raw.get('students', 's7').name, '7號'); assert.equal(b.raw.get('dailySnapshots', 'c1|d3').students.s7.name, '7號');
        // 再同步一次：兩邊都沒有事要做，也不下載任何內容
        for (const d of [a, b]) { H.requests.length = 0; const s = await d.sync(); assert.deepEqual([s.pulled, s.pushed, await d.pending()], [0, 0, 0]); assert.deepEqual(H.requests.map(r => r.path), ['/api/store/manifest']); }
        // 改一筆只送一筆、另一台只下載一筆
        a.raw.put('events', { ...a.raw.get('events', 'e5'), delta: 99 }); H.requests.length = 0;
        assert.equal((await a.sync()).updated, 1); assert.equal(JSON.parse(H.requests.at(-1).body).rows.length, 1);
        assert.equal((await b.sync()).pulled, 1); assert.equal(b.raw.get('events', 'e5').delta, 99);
        const c = await device(H, 'dev-cccc', {}, TEACHER_B); assert.equal((await c.sync()).pulled, 0); assert.equal(dump(c.raw).size, 0);
    } finally { await H.close(); }
});

test('names: entered on each computer, kept through downloads, never counted as a change to send', async () => {
    const H = await makeStore();
    try {
        const a = await device(H, 'dev-aaaa', buildData(2400)); await a.sync();
        const b = await device(H, 'dev-bbbb'); await b.sync();
        b.raw.put('students', { ...b.raw.get('students', 's1'), name: '乙機姓名' });
        assert.equal(await b.pending(), 0);
        a.raw.put('students', { ...a.raw.get('students', 's1'), group: 4 }); a.raw.put('students', { ...a.raw.get('students', 's2'), seat: 40 }); await a.sync();
        a.raw.put('dailySnapshots', { ...a.raw.get('dailySnapshots', 'c1|d1'), settledAt: 777 }); await a.sync(); await b.sync();
        assert.deepEqual([b.raw.get('students', 's1').name, b.raw.get('students', 's1').group], ['乙機姓名', 4]);
        assert.equal(b.raw.get('students', 's2').name, '40號', 'placeholder follows the seat number');
        assert.equal(b.raw.get('dailySnapshots', 'c1|d1').settledAt, 777);
        assert.equal(a.raw.get('students', 's1').name, NAME(1)); assert.equal(await b.pending(), 0);
        // 忘了包「移除姓名」那一層：送出前就停下
        const api = await H.client(TEACHER_B, 'dev-dddd'); const raw = createMemoryLocal({ students: [{ id: 's1', seat: 1, name: '合成學生姓名X' }] });
        await assert.rejects(createSyncEngine({ local: raw, remote: createHostAdapter({ api, local: raw }), deviceId: 'dev-dddd' }).sync(), /含有學生姓名或主機不認得的欄位（name）/);
        assert.ok(!H.requests.some(r => /合成學生姓名|乙機姓名/.test(r.body)));
    } finally { await H.close(); }
});

test('both computers changed the same row: conflict for the teacher to choose; deletes travel and can be undone', async () => {
    const H = await makeStore();
    try {
        const a = await device(H, 'dev-aaaa', { events: [{ id: 'e1', delta: 1 }, { id: 'e2', delta: 1 }] }); await a.sync();
        const b = await device(H, 'dev-bbbb'); await b.sync();
        a.raw.put('events', { id: 'e1', delta: 2 }); b.raw.put('events', { id: 'e1', delta: 3 }); await a.sync();
        assert.equal((await b.sync()).conflicts, 1); assert.equal(b.raw.get('events', 'e1').delta, 3, 'nothing overwritten');
        await b.sync({ resolutions: [{ key: 'events|e1', use: 'local' }] }); await a.sync(); assert.equal(a.raw.get('events', 'e1').delta, 3);
        a.raw.del('events', 'e2'); await a.sync(); await b.sync(); assert.equal(b.raw.get('events', 'e2'), undefined);
        b.raw.put('events', { id: 'e2', delta: 5 }); assert.equal((await b.sync()).conflicts, 0); await a.sync(); assert.equal(a.raw.get('events', 'e2').delta, 5);
    } finally { await H.close(); }
});

test('lost connection: a write that succeeded without an answer is not duplicated; a race inside the write is refused by the host', async () => {
    const H = await makeStore();
    try {
        const a = await device(H, 'dev-aaaa', { events: Array.from({ length: 1200 }, (_, i) => ({ id: `e${i}`, delta: 1 })) });
        H.faults.push({ match: /PUT .*rows/, afterApply: true });
        await assert.rejects(a.sync(), (e) => e.kind === 'network' && e.retryable);
        assert.equal(await a.pending(), 1200, 'not reported as synced');
        const s = await a.sync(); assert.equal(s.appended, 700); assert.equal(await a.pending(), 0);
        assert.equal(H.db.prepare('SELECT COUNT(*) n, MAX(rev) r FROM teacher_rows').get().r, 1);
        // 在「讀版本」和「寫入」之間被另一台改掉
        const b = await device(H, 'dev-bbbb'); await b.sync(); a.raw.put('events', { id: 'e1', delta: 2 }); b.raw.put('events', { id: 'e1', delta: 3 });
        const write = a.api.writeRows; const api = { ...a.api, deviceId: 'dev-aaaa', writeRows: async (...x) => { await b.sync(); return write(...x); } };
        const racing = createSyncEngine({ local: a.local, remote: createHostAdapter({ api, local: a.local }), deviceId: 'dev-aaaa' });
        await assert.rejects(racing.sync(), (e) => e.kind === 'raced' && e.retryable);
        assert.equal((await a.sync()).conflicts, 1); assert.equal(a.raw.get('events', 'e1').delta, 2);
    } finally { await H.close(); }
});

test('the computer keeps its data when the host is wiped, restored from an old backup, damaged, locked or signed out', async () => {
    const H = await makeStore();
    try {
        const a = await device(H, 'dev-aaaa', { events: [{ id: 'e1', delta: 1 }, { id: 'e2', delta: 1 }] }); await a.sync();
        const old = H.db.prepare("SELECT * FROM teacher_rows WHERE id = 'e1'").get();
        const putBack = (r) => H.db.prepare("UPDATE teacher_rows SET rev = ?, hash = ?, content = ? WHERE id = 'e1'").run(r.rev, r.hash, r.content);
        a.raw.put('events', { id: 'e1', delta: 2 }); await a.sync(); const cur = H.db.prepare("SELECT * FROM teacher_rows WHERE id = 'e1'").get();
        const intact = async (kind) => { await assert.rejects(a.sync(), (e) => e.kind === kind); assert.deepEqual(a.raw.all('events').map(e => e.delta), [2, 1]); };
        putBack(old); await intact('rolled-back');
        putBack({ ...cur, content: old.content }); const b = await device(H, 'dev-bbbb'); const s = await b.sync(); assert.deepEqual([s.badRows, s.pulled], [1, 1]);
        putBack(cur);
        H.keyring.lock(); await intact('server'); H.keyring.unlock(H.key);
        await b.api.wipe(WIPE_CONFIRM); await intact('deleted');
        assert.equal(H.db.prepare('SELECT COUNT(*) n FROM teacher_rows').get().n, 0, 'the other computer did not upload it again');
        H.clock.t += 9 * 3600_000; await intact('auth');
    } finally { await H.close(); }
});

test('content that does not match its fingerprint is reported, not saved', async () => {
    const H = await makeStore();
    try {
        const a = await device(H, 'dev-aaaa', { events: [{ id: 'e1', delta: 1 }, { id: 'e2', delta: 1 }] }); await a.sync();
        const raw = createMemoryLocal(); const real = await H.client(TEACHER_A, 'dev-bbbb');
        const api = { ...real, deviceId: 'dev-bbbb', readRows: async (...x) => { const r = await real.readRows(...x); r.rows[0].entity.delta = 999; return r; } };
        const s = await createSyncEngine({ local: raw, remote: createHostAdapter({ api, local: raw }), deviceId: 'dev-bbbb' }).sync();
        assert.deepEqual([s.badRows, s.pulled, raw.all('events').map(e => e.delta)], [1, 1, [1]]);
    } finally { await H.close(); }
});

test('shared rules match the sync schema and find names only where they are', () => {
    assert.deepEqual([...STORE_TABLES], SYNC_TABLES.map(t => t.table));
    const cls = { id: 'c', name: '合成班' }; assert.equal(withoutNames('classes', cls), cls); assert.equal(blockedField('classes', cls), null);
    const snap = { id: 'x', students: { s1: { name: '甲', seat: 1 }, s2: null } }; const copy = structuredClone(snap);
    assert.deepEqual(withoutNames('dailySnapshots', snap), { id: 'x', students: { s1: { seat: 1 }, s2: null } }); assert.deepEqual(snap, copy);
    assert.equal(blockedField('dailySnapshots', withoutNames('dailySnapshots', snap)), null);
    // 真實形狀的資料（舊版備份、v6.2 合成資料）去掉姓名後都要能通過，不會誤擋
    const v51 = JSON.parse(readFileSync(new URL('./fixtures/backup-v5.1.json', import.meta.url), 'utf8')); const v62 = buildFixture();
    let checked = 0;
    for (const src of [v51, v62]) for (const t of STORE_TABLES) for (const e of src[t] || []) { assert.equal(blockedField(t, withoutNames(t, e)), null, `${t} ${e.id}`); checked++; }
    assert.ok(checked > 40);
    // 白名單要跟得上 index.html 實際寫出的欄位：那邊加了新欄位而這裡沒加，這個測試就會失敗
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const literal = (re) => { const m = re.exec(html); assert.ok(m, String(re)); return runInNewContext(`(${m[1]})`, { uid: () => 'u', SESSIONS: ['午休'], classId: 'c', seat: 1, name: '甲' }); };
    const student = literal(/const newStudentObj = \([^)]*\) => \((\{[^}]*\})\)/); const settled = literal(/students\[id\] = (\{[\s\S]*?heartTotal: 0 \})\)/);
    assert.ok(student.seat === 1 && '午休' in settled.heartBySession);
    const plain = (o) => JSON.parse(JSON.stringify(o));
    assert.equal(blockedField('students', withoutNames('students', plain(student))), null);
    assert.equal(blockedField('dailySnapshots', withoutNames('dailySnapshots', { id: 'x', students: { s1: { ...plain(settled), name: '甲', seat: 1 } } })), null);
    assert.equal(blockedField('students', { id: 's', classId: 'c', seat: 1, group: null, removed: true, removedAt: 5 }), null);
    assert.equal(withLocalNames('dailySnapshots', { students: { s1: { seat: 1 } } }, null, new Map([['s1', { name: '乙' }]])).students.s1.name, '乙');
});
