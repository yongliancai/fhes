// 效能優化的不變量：快取／分組後的結果必須與「每次全量計算」逐筆一致（合成資料）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHashCache, entityHash } from '../src/core/ids.js';
import { xpLedger, xpOf } from '../src/core/xp.js';
import { scoreRevisionView } from '../src/core/score-revisions.js';
import { scoreRevisionView as referenceView } from './helpers/score-revision-reference.mjs';
import { reviseScoreEvent } from '../src/core/score-operations.js';
import { createSyncEngine } from '../src/sync/engine.js';
import { createSheetsAdapter, createSpreadsheet } from '../src/sync/sheets-adapter.js';
import { SYNC_TABLES } from '../src/sync/schema.js';
import { createSheetsEmulator, createMemoryLocal } from './helpers/sheets-emulator.mjs';

const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const mkEvent = (i, over = {}) => ({ id: `e${i}`, classId: 'c1', ts: 1000 + i, date: '2026-12-01', targetType: 'student', targetId: `s${i % 7}`, kind: 'score', delta: 1 + i % 3,
    reason: '合成', undone: false, undoOf: null, status: 'confirmed', redeem: i % 11 === 0, xpv: 1, xpGroup: 1 + i % 4, ...over });

test('hash cache equals entityHash after every kind of in-place mutation, including nested values', () => {
    const cache = createHashCache();
    const e = { id: 'x', a: 1, s: '文', n: null, u: undefined, list: [1, { z: 1 }], deep: { p: { q: 1 } } };
    const same = (label) => { assert.equal(cache.hash('events|x', e), entityHash(e), label); assert.equal(cache.hash('events|x', e), entityHash(e), `${label}（第二次，命中快取）`); };
    same('initial');
    const before = entityHash(e);
    e.a = 2; same('primitive'); assert.notEqual(entityHash(e), before);
    e.a = '2'; same('type change'); e.a = NaN; same('NaN'); e.a = -0; same('-0'); e.a = 0; same('0');
    e.deep.p.q = 9; same('nested object mutated in place');
    e.list[1].z = 5; same('nested array element mutated in place'); e.list.push('x'); same('array push');
    e.u = 1; same('undefined → value'); e.u = undefined; same('value → undefined'); delete e.u; same('key removed');
    e.extra = true; same('key added'); e.n = {}; same('null → object'); e.n = '{}'; same('object → its own JSON text'); e.n = null; same('back to null');
    // 重新讀取產生的新物件、鍵順序不同，仍與全量計算一致
    assert.equal(cache.hash('events|x', structuredClone(e)), entityHash(e));
    assert.equal(cache.hash('events|x', Object.fromEntries(Object.entries(e).reverse())), entityHash(e));
    for (const v of [null, undefined, 'text', [1]]) assert.equal(cache.hash('events|x', v), entityHash(v));
});

/** 優化前 pending() 的原始演算法 */
const referencePending = async (local) => {
    const state = await local.getState(); let n = 0;
    for (const { table } of SYNC_TABLES) {
        const ids = new Set();
        for (const e of await local.list(table)) { ids.add(String(e.id)); const st = state.get(`${table}|${e.id}`); if (!st || st.hash !== entityHash(e)) n++; }
        for (const [k, st] of state) if (k.startsWith(table + '|') && st.hash !== null && !ids.has(k.slice(table.length + 1))) n++;
    }
    return n;
};
const seedTables = () => {
    const events = Array.from({ length: 300 }, (_, i) => mkEvent(i));
    for (let i = 0; i < 20; i++) {
        const r = reviseScoreEvent(events[i * 3 + 1], { delta: 5, reason: '更正', now: 9000 + i, date: '2026-12-01', session: '其他' }, [events[i * 3 + 1]]);
        events[i * 3 + 1] = r.originals[0]; events.push(r.added[0]);
    }
    return { events, classes: [{ id: 'c1', name: '合成班', groupCount: 4, updatedAt: 1, hwTypes: [{ id: 't', name: '國語', active: true }] }],
        students: Array.from({ length: 7 }, (_, i) => ({ id: `s${i}`, classId: 'c1', seat: i, name: `合成${i}`, group: 1 + i % 4, removed: false })),
        grants: [{ id: 'g|c1|group|1|land-01', classId: 'c1', ownerType: 'group', ownerId: '1', itemId: 'land-01', acquiredAt: 1, revoked: false }],
        hwEvents: Array.from({ length: 40 }, (_, i) => ({ id: `h${i}`, classId: 'c1', studentId: `s${i % 7}`, prevIds: i ? [`h${i - 1}`] : [], value: 'submitted' })) };
};

test('pending() with one long-lived cache equals the original full computation at every step', async () => {
    const local = createMemoryLocal(seedTables()); local.list = async (t) => local.all(t);   // 和正式程式一樣回傳同一批物件
    const engine = createSyncEngine({ local, remote: null, deviceId: 'd' });
    const check = async (label) => { const want = await referencePending(local); assert.equal(await engine.pending(), want, label); return want; };
    assert.ok(await check('nothing synced') > 300);
    const settle = async () => local.setState((await Promise.all(SYNC_TABLES.map(async ({ table }) => (await local.list(table)).map(e => [`${table}|${e.id}`, { hash: entityHash(e), rev: 1, row: 2 }])))).flat());
    await settle(); assert.equal(await check('all synced'), 0);
    await local.setState([['events|gone', { hash: 'x', rev: 1 }], ['events|tombstone', { hash: null, rev: 2 }], ['unknown|z', { hash: 'x' }], ['eventsX|z', { hash: 'x' }]]);
    assert.equal(await check('deleted locally / tombstone / unknown tables'), 1);
    const rand = rng(7);
    for (let step = 0; step < 150; step++) {
        const list = local.all('events'); const e = list[Math.floor(rand() * list.length)];
        [() => { e.undone = !e.undone; }, () => { e.delta += 1; }, () => { if (e.correction) e.correction.to += 1; else e.correction = { from: 1, to: 2 }; }, () => local.del('events', e.id),
            () => local.put('events', mkEvent(1000 + step)), () => { local.all('hwEvents')[step % 40].prevIds.push(`n${step}`); }, () => local.setState([[`events|${e.id}`, { hash: entityHash(e), rev: 2 }]]),
            () => { local.all('classes')[0].hwTypes[0].active = step % 2 === 0; }][Math.floor(rand() * 8)]();
        await check(`step ${step}`);
    }
});

test('sync() with a shared cache produces the same sheet, local data and statistics as uncached hashing', async () => {
    const run = async (hashCacheOf) => {
        const emu = createSheetsEmulator(); const getToken = async () => 'test-token';
        const id = await createSpreadsheet({ title: '合成', getToken, fetchFn: emu.fetch });
        let clock = 10_000;
        const device = (name, seed) => {
            const local = createMemoryLocal(seed); const hashCache = hashCacheOf();
            // 正式程式每次同步都重建引擎、只沿用快取
            return { local, sync: (o) => createSyncEngine({ local, remote: createSheetsAdapter({ spreadsheetId: id, getToken, fetchFn: emu.fetch }), deviceId: name, now: () => ++clock, hashCache }).sync(o) };
        };
        const A = device('A', seedTables()), B = device('B', {}); const log = []; const rand = rng(42);
        const sync = async (d, o) => { log.push(await d.sync(o)); };
        await sync(A); await sync(B);
        for (let round = 0; round < 12; round++) {
            for (const d of [A, B]) for (let i = 0; i < 4; i++) {
                const list = d.local.all('events'); const e = list[Math.floor(rand() * Math.min(12, list.length))];   // 範圍小，刻意製造衝突
                [() => { e.undone = !e.undone; }, () => { e.delta = 1 + Math.floor(rand() * 5); }, () => d.local.del('events', e.id), () => d.local.put('events', mkEvent(2000 + round * 10 + i, { targetId: d === A ? 's1' : 's2' }))][Math.floor(rand() * 4)]();
            }
            await sync(A); await sync(B);
            const conflicts = await B.local.getConflicts();
            if (conflicts.length) await sync(B, { resolutions: conflicts.map((c, i) => ({ key: c.key, use: i % 2 ? 'local' : 'remote' })) });
        }
        return { log, sheets: SYNC_TABLES.map(t => emu.rows(id, t.sheet)), local: [A, B].map(d => Object.fromEntries(SYNC_TABLES.map(t => [t.table, d.local.all(t.table)]))), state: [[...await A.local.getState()], [...await B.local.getState()]] };
    };
    const plain = await run(() => ({ hash: (_k, e) => entityHash(e), clear() {} }));
    const cached = await run(createHashCache);
    assert.ok(plain.log.some(s => s.conflicts) && plain.log.some(s => s.pulled) && plain.log.some(s => s.updated) && plain.log.some(s => s.decisions.length), '情境必須真的涵蓋衝突、下載、更新與老師決定');
    assert.deepEqual(cached, plain);
});

test('xpOf by owner index equals a full ledger scan for every owner and period start', () => {
    const events = [...seedTables().events, mkEvent(900, { targetType: 'group', targetId: '2', delta: 4 }), mkEvent(901, { classId: 'c2', xpGroup: 1 })];
    const ledger = xpLedger(events, [{ id: 'x1', classId: 'c1', scope: 'class', scopeId: 'c1', delta: 5, ts: 1100 }, { id: 'x2', classId: 'c1', scope: 'group', scopeId: '3', delta: -2, ts: 1200 }]);
    const scan = (scope, key, since) => ledger.reduce((n, x) => n + (x.scope === scope && x.key === key && x.ts >= since ? x.delta : 0), 0);
    for (const [scope, key] of [['class', 'c1'], ['class', 'c2'], ['class', 'none'], ...[1, 2, 3, 4, 9].map(g => ['group', `c1|${g}`]), ['group', 'c2|1'], ['group', 'c1']])
        for (const since of [0, 1050, 1100, 1200, 9005, 1e9]) assert.equal(xpOf(ledger, scope, key, since), scan(scope, key, since), `${scope} ${key} ${since}`);
    assert.ok(xpOf(ledger, 'class', 'c1') > 0);
});

test('scoreRevisionView equals the original implementation on random valid, broken, duplicated, cyclic and resolved chains', () => {
    const rand = rng(99); const pick = (a) => a[Math.floor(rand() * a.length)]; let withIssues = 0, clean = 0, resolved = 0;
    for (let round = 0; round < 200; round++) {
        const events = Array.from({ length: 12 }, (_, i) => mkEvent(i));
        for (let i = 0; i < 6; i++) {
            const src = pick(events.filter(e => !e.undone && !e.redeem));
            const { originals, added } = reviseScoreEvent(src, { delta: 1 + Math.floor(rand() * 6), reason: '更正', now: 5000 + i, date: '2026-12-01', session: '其他' }, events);
            events[events.indexOf(src)] = originals[0]; events.push(...added);
        }
        if (round % 4) for (let i = 0; i < 1 + round % 3; i++) {
            const e = pick(events.filter(x => x.correction));
            [() => { e.correction.from += 1; }, () => { events.splice(events.findIndex(x => x.id === e.undoOf), 1); }, () => { events.push({ ...structuredClone(e), id: `dup${i}` }); }, () => { e.undoOf = e.id; },
                () => { e.status = pick(['pending', 'rejected']); }, () => { e.targetId = 'other'; }, () => { events.push(mkEvent(500 + i, { undoOf: e.undoOf, delta: -1 })); }][Math.floor(rand() * 7)]?.();
        }
        assert.deepEqual(scoreRevisionView(events), referenceView(events), `round ${round}`);
        const { issues } = referenceView(events);
        if (!issues.length) { clean++; continue; }
        withIssues++;
        for (const i of issues) { const e = events.find(x => x.id === i.id); e.revisionResolution = { fingerprint: i.fingerprint }; }
        assert.deepEqual(scoreRevisionView(events), referenceView(events), `resolved ${round}`); resolved++;
    }
    assert.ok(withIssues > 40 && clean > 40 && resolved > 40, `${withIssues}/${clean}`);
});
