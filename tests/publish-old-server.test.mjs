// 批次 D 上線順序：教師端（GitHub Pages）可能比學生系統後端早更新。
// 舊後端會拒收 personalCollection → 教師端拿掉這個欄位自動重送一次；新後端照常。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudentApi, rejectedByOldServer, StudentApiError } from '../src/sync/student-api.js';
import { makeHarness, TEACHER_ORIGIN } from './helpers/server-harness.mjs';
import { buildFixture, classData } from './helpers/v62-fixture.mjs';

/** 真的後端 API；old：前面加上舊後端的欄位檢查（批次 D 之前的 onlyKeys：學生多一個欄位 → 只回 students[N]，最多 20 筆） */
const setup = async ({ old = false, reply = null, guard } = {}) => {
    const H = await makeHarness(); const puts = []; const server = { old, reply };
    const fetchFn = async (url, o) => {
        const body = o.body ? JSON.parse(o.body) : undefined;
        if (o.method === 'PUT') {
            puts.push(body);
            const canned = server.reply?.(body, puts.length); if (canned) return new Response(JSON.stringify(canned.body), { status: canned.status });
            const details = body.projection.students.flatMap((s, i) => 'personalCollection' in s ? [`students[${i}]`] : []);
            if (server.old && details.length) return new Response(JSON.stringify({ error: 'invalid_projection', message: '發布的資料格式不正確', details: details.slice(0, 20) }), { status: 400 });
        }
        const r = await H.app.inject({ method: o.method, url: url.replace('https://synthetic.invalid', ''), headers: { ...o.headers, origin: TEACHER_ORIGIN }, ...(body ? { payload: body } : {}) });
        return new Response(r.body, { status: r.statusCode });
    };
    const api = createStudentApi({ base: 'https://synthetic.invalid', fetchFn, now: () => H.clock.t, ...(guard ? { publicationGuard: guard } : {}) });
    await api.connect(await H.idToken());
    const data = classData(buildFixture(), 'cls-a');
    const acc = (await api.createAccounts(data.cls, ['cls-a-s2'])).created[0];
    const student = await H.activate(acc);
    return { H, api, puts, server, data, me: async () => (await H.s(student, 'GET', '/api/student/dashboard')).json().me, publish: (o = {}) => api.publish(data, { today: '2026-11-25', ...o }) };
};

test('new server: published once, with the personal collection', async () => {
    const x = await setup(); const r = await x.publish();
    assert.equal(r.personalHidden, false); assert.equal(x.puts.length, 1);
    assert.deepEqual((await x.me()).personalCollection, { balance: 10, items: [] });
});

test('old server: refused once, resent once without the new field; everything else is unchanged', async () => {
    const x = await setup({ old: true }); const r = await x.publish({ inboxSeq: 3 });
    assert.equal(r.personalHidden, true); assert.equal(x.puts.length, 2);
    const [a, b] = x.puts;
    assert.equal(a.version, b.version); assert.equal(b.inboxSeq, 3); assert.notEqual(a.hash, b.hash);
    const expected = structuredClone(a.projection); expected.students.forEach(s => { delete s.personalCollection; delete s.accessories; });   // 批次 E2 的配件欄位一起拿掉
    assert.deepEqual(b.projection, expected);
    const me = await x.me(); assert.deepEqual([me.score, me.personalCollection], [{ score: 10, earned: 10 }, null]);
    // 後端更新之後再發布：不必重新整理教師端，個人收藏就會出現
    x.server.old = false; x.H.advance(1000);
    assert.equal((await x.publish()).personalHidden, false); assert.equal(x.puts.length, 3);
    assert.equal((await x.me()).personalCollection.balance, 10);
});

test('never resent for other failures, and never more than once', async () => {
    const bad = (details, status = 400, error = 'invalid_projection') => () => ({ status, body: { error, message: '合成錯誤', ...(details ? { details } : {}) } });
    for (const reply of [bad(['students[0].score']), bad(['students[0]', 'groups[0]']), bad(['schema 版本不符']), bad([]), bad(null), bad(null, 400, 'hash_mismatch'), bad(null, 409, 'stale'), bad(['students[0]'], 500)]) {
        const x = await setup({ reply }); await assert.rejects(x.publish(), /合成錯誤/); assert.equal(x.puts.length, 1);
    }
    const always = await setup({ reply: bad(['students[0]']) });
    await assert.rejects(always.publish(), /合成錯誤/); assert.equal(always.puts.length, 2);
    // 重送時才發生的錯誤（另一台剛發布）照樣讓老師看到
    const stale = await setup({ reply: (_b, n) => n === 1 ? bad(['students[0]'])() : bad(null, 409, 'stale')() });
    await assert.rejects(stale.publish(), e => e.status === 409);
    assert.equal(rejectedByOldServer(new Error('x')), false); assert.equal(rejectedByOldServer(new StudentApiError(400, 'invalid_projection', 'x')), false);
});

test('the device-version gate is checked again before resending', async () => {
    let checks = 0;
    const x = await setup({ old: true, guard: () => { if (++checks === 3) throw new Error('合成晚到舊版收據'); } });
    await assert.rejects(x.publish(), /晚到舊版收據/); assert.equal(x.puts.length, 1);
});
