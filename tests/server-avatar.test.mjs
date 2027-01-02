// 批次 E4 後端：我的角色（外觀與穿著）、撤銷自動脫下、版本衝突、限流、隔離；學生頁面的 3D CSP 與靜態白名單（合成資料）
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHarness, seedClass, publish, TEACHER_B } from './helpers/server-harness.mjs';
import { buildApp } from '../server/src/app.mjs';

const EMPTY = { head: null, face: null, hand: null, back: null, feet: null };
const LOOK = { v: 1, hair: 'hair-03', skin: 'skin-cocoa', top: 'top-sky', bottom: 'bottom-denim' };
const setup = async () => {
    const H = await makeHarness(); const A = await seedClass(H);
    const s2 = await H.activate(A.accounts.get('cls-a-s2'));
    const s1 = await H.activate(A.accounts.get('cls-a-s1'));
    let version = 1;
    const republish = async (mut) => { const p = structuredClone(A.projection); mut(p); A.projection = p; H.advance(1000); const r = await publish(H, A.token, A.classKey, p, ++version); assert.equal(r.statusCode, 200, r.body); };
    const own = (ids, sid = 'cls-a-s2') => republish(p => { p.students.find(s => s.studentId === sid).accessories.owned = ids; });
    return { H, A, s1, s2, republish, own };
};
const get = async (H, s) => (await H.s(s, 'GET', '/api/student/avatar')).json();
const put = (H, s, body) => H.s(s, 'PUT', '/api/student/avatar', body);

test('v8 migration adds an empty student_avatars table; a new student gets the default look and nothing equipped', async () => {
    const { H, s2 } = await setup();
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM student_avatars').get().n, 0);
    const v = await get(H, s2);
    assert.deepEqual([v.published, v.version, v.equipped, v.owned], [true, 0, EMPTY, []]);
    assert.deepEqual(v.appearance, { v: 1, hair: 'hair-01', skin: 'skin-warm', top: 'top-mustard', bottom: 'bottom-charcoal' });
});

test('save: catalog ids only, owned accessories only, right slot; version guards two tabs; audit', async () => {
    const { H, s2, own } = await setup();
    await own(['acc-head-01', 'acc-feet-02']);
    const ok = await put(H, s2, { appearance: LOOK, equipped: { ...EMPTY, head: 'acc-head-01', feet: 'acc-feet-02' }, version: 0 });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.deepEqual([ok.json().version, ok.json().appearance, ok.json().equipped.head], [1, LOOK, 'acc-head-01']);
    const stale = await put(H, s2, { appearance: LOOK, equipped: EMPTY, version: 0 });
    assert.deepEqual([stale.statusCode, stale.json().error, stale.json().currentVersion], [409, 'stale', 1]);
    const bad = async (body, code = 400) => assert.equal((await put(H, s2, { appearance: LOOK, equipped: EMPTY, version: 1, ...body })).statusCode, code, JSON.stringify(body));
    await bad({ equipped: { ...EMPTY, face: 'acc-face-01' } });                      // 沒有擁有
    await bad({ equipped: { ...EMPTY, face: 'acc-head-01' } });                      // 部位不對
    await bad({ equipped: { ...EMPTY, head: 'land-01' } });                          // 動物不是配件
    await bad({ equipped: { head: null } });                                         // 少部位
    await bad({ equipped: { ...EMPTY, tail: null } });                               // 多部位
    await bad({ appearance: { ...LOOK, hair: 'hair-99' } });
    await bad({ appearance: { ...LOOK, top: '#ff0000' } });                          // 只收目錄 id，不收任意色碼
    await bad({ appearance: { ...LOOK, v: 2 } });
    await bad({ appearance: { ...LOOK, extra: 1 } });
    await bad({ studentId: 'cls-a-s1' });
    assert.equal((await H.s({ ...s2, csrf: 'wrong-csrf-token-value' }, 'PUT', '/api/student/avatar', { appearance: LOOK, equipped: EMPTY, version: 1 })).statusCode, 403);
    assert.equal((await H.s(s2, 'PUT', '/api/student/avatar', { appearance: LOOK, equipped: EMPTY, version: 1 }, { origin: 'https://evil.invalid' })).statusCode, 403);
    assert.equal(H.db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action = 'avatar.save'").get().n, 1);
});

test('revoked accessories come off at once (read time), and the next save cannot put them back', async () => {
    const { H, s2, own } = await setup();
    await own(['acc-head-01', 'acc-hand-02']);
    await put(H, s2, { appearance: LOOK, equipped: { ...EMPTY, head: 'acc-head-01', hand: 'acc-hand-02' }, version: 0 });
    await own(['acc-hand-02']);                       // 老師撤回帽子後重新發布
    const v = await get(H, s2);
    assert.deepEqual([v.equipped.head, v.equipped.hand, v.owned], [null, 'acc-hand-02', ['acc-hand-02']]);
    assert.equal((await put(H, s2, { appearance: LOOK, equipped: { ...EMPTY, head: 'acc-head-01' }, version: 1 })).statusCode, 400);
    // 舊投影沒有配件欄位：全部脫下，外觀照舊
    await own([]);
    assert.deepEqual((await get(H, s2)).equipped, EMPTY);
    assert.deepEqual((await get(H, s2)).appearance, LOOK);
});

test('isolation and limits: own avatar only, 20 saves a minute, removal and class delete erase it', async () => {
    const { H, A, s1, s2 } = await setup();
    await put(H, s2, { appearance: LOOK, equipped: EMPTY, version: 0 });
    assert.equal((await get(H, s1)).version, 0, 'a classmate does not see or share it');
    for (let i = 1; i < 20; i++) assert.equal((await put(H, s2, { appearance: LOOK, equipped: EMPTY, version: i })).statusCode, 200, `save ${i}`);
    const r = await put(H, s2, { appearance: LOOK, equipped: EMPTY, version: 20 });
    assert.deepEqual([r.statusCode, r.headers['retry-after']], [429, '60']);
    H.advance(61_000);
    assert.equal((await put(H, s2, { appearance: LOOK, equipped: EMPTY, version: 20 })).statusCode, 200);
    // 不是老師 API：老師端沒有路由可以改學生外觀
    assert.equal((await H.t(A.token, 'PUT', `/api/teacher/classes/${A.classKey}/avatars`, {})).statusCode, 404);   // 批次 E6 起老師只能讀（GET），不能改
    assert.equal((await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/accounts/${A.accounts.get('cls-a-s2').accountId}/remove`, {})).statusCode, 200);
    assert.equal((await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/delete`, {})).statusCode, 200);
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM student_avatars').get().n, 0);
});

test('student page CSP allows only what the 3D viewer needs; API answers stay strict; 3D files are on the allow-list', async () => {
    const H = await makeHarness();
    const app = buildApp({ db: H.db, jwks: async () => H.keys.jwks, config: { clientId: 'x-test', teacherOrigins: [], studentOrigins: [], ipSalt: 'test-salt-0123456789', staticRoot: process.cwd() } });
    await app.ready();
    const page = await app.inject({ method: 'GET', url: '/student.html' });
    const dirs = Object.fromEntries(page.headers['content-security-policy'].split(';').map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
    assert.deepEqual(dirs['script-src'], ["'self'", "'wasm-unsafe-eval'"]);
    assert.deepEqual(dirs['img-src'], ["'self'", 'data:', 'blob:']);
    assert.deepEqual(dirs['connect-src'], ["'self'", 'blob:']);
    assert.deepEqual(dirs['style-src'], ["'self'"]);
    assert.ok(!page.headers['content-security-policy'].includes("'unsafe-eval'") && !page.headers['content-security-policy'].includes("'unsafe-inline'"));
    const api = await app.inject({ method: 'GET', url: '/api/student/config' });
    assert.match(api.headers['content-security-policy'], /script-src 'self';/);
    assert.doesNotMatch(api.headers['content-security-policy'], /wasm|blob/);
    for (const [p, type] of [['/assets/3d/manifest.json', /application\/json/], ['/assets/3d/char/char-b-lod1.glb', /model\/gltf-binary/], ['/assets/3d/char/char-b-color-mask.png', /image\/png/],
        ['/src/vendor/three/build/three.module.js', /javascript/], ['/src/vendor/three/build/three.core.js', /javascript/], ['/src/vendor/meshoptimizer/meshopt_decoder.module.js', /javascript/],
        ['/src/vendor/three/examples/jsm/loaders/GLTFLoader.js', /javascript/], ['/src/art/avatar3d.js', /javascript/]]) {
        const r = await app.inject({ method: 'GET', url: p });
        assert.equal(r.statusCode, 200, p); assert.match(r.headers['content-type'], type, p);
    }
    for (const p of ['/src/vendor/qr.js', '/src/vendor/three/LICENSE', '/assets/3d/README.md', '/src/vendor/three/../../../package.json', '/assets/3d/../../package.json', '/src/vendor/meshoptimizer/LICENSE', '/avatar-lab.html'])
        assert.equal((await app.inject({ method: 'GET', url: p })).statusCode, 404, p);
});

test('batch E5: the group garden lists groupmates by seat with their look, never names or ids; revoked items come off', async () => {
    const { H, A, s1, s2, own } = await setup();
    await own(['acc-head-01', 'acc-feet-02']);
    await put(H, s2, { appearance: LOOK, equipped: { ...EMPTY, head: 'acc-head-01', feet: 'acc-feet-02' }, version: 0 });
    const z = (await H.s(s1, 'GET', '/api/student/zoo')).json();
    assert.deepEqual(z.members.map(m => [m.seat, m.me]), [[1, true], [2, false], [3, false]], 'group 1 only, by seat');
    const mate = z.members.find(m => m.seat === 2);
    assert.deepEqual([mate.appearance, mate.equipped.head, mate.equipped.feet], [LOOK, 'acc-head-01', 'acc-feet-02']);
    assert.deepEqual(z.members.find(m => m.seat === 3).appearance.hair, 'hair-01', 'no account or no save → default look');
    const raw = JSON.stringify(z.members);
    for (const leak of ['測試', 'cls-a-s', 'studentId', 'memberId', 'name']) assert.ok(!raw.includes(leak), `members must not contain ${leak}`);
    assert.deepEqual(Object.keys(mate).sort(), ['appearance', 'equipped', 'me', 'seat']);
    await own(['acc-feet-02']);                        // 老師撤回帽子
    const after = (await H.s(s1, 'GET', '/api/student/zoo')).json().members.find(m => m.seat === 2);
    assert.deepEqual([after.equipped.head, after.equipped.feet], [null, 'acc-feet-02']);
    // 別組的同學看不到第 1 組
    const s4 = await H.activate(A.accounts.get('cls-a-s4'));
    assert.deepEqual((await H.s(s4, 'GET', '/api/student/zoo')).json().members.map(m => m.seat), [4, 5]);
});

test('batch E6: class scene — students see every classmate by seat and group, the teacher reads the same list; no names or ids; own class only', async () => {
    const { H, A, s1, s2, own } = await setup();
    await own(['acc-back-02']);
    await put(H, s2, { appearance: LOOK, equipped: { ...EMPTY, back: 'acc-back-02' }, version: 0 });
    const v = (await H.s(s1, 'GET', '/api/student/class-avatars')).json();
    assert.equal(v.published, true);
    assert.equal(v.myGroup, 1);
    assert.deepEqual(v.members.map(m => [m.seat, m.group, m.me]), [[1, 1, true], [2, 1, false], [3, 1, false], [4, 2, false], [5, 2, false], [6, 3, false], [7, null, false]]);
    assert.deepEqual(v.members[1].equipped.back, 'acc-back-02');
    const raw = JSON.stringify(v);
    for (const leak of ['測試', 'cls-a-s', 'studentId', 'memberId', 'name']) assert.ok(!raw.includes(leak), `class-avatars must not contain ${leak}`);
    assert.deepEqual(Object.keys(v.members[0]).sort(), ['appearance', 'equipped', 'group', 'me', 'seat']);
    // 老師大螢幕：同一份資料，沒有 me
    const t = await H.t(A.token, 'GET', `/api/teacher/classes/${A.classKey}/avatars`);
    assert.equal(t.statusCode, 200, t.body);
    assert.deepEqual(t.json().members.map(m => [m.seat, m.group]), v.members.map(m => [m.seat, m.group]));
    assert.deepEqual(Object.keys(t.json().members[0]).sort(), ['appearance', 'equipped', 'group', 'seat']);
    assert.ok(!JSON.stringify(t.json()).includes('測試'));
    // 撤銷後全班場景也脫下
    await own([]);
    assert.equal((await H.s(s1, 'GET', '/api/student/class-avatars')).json().members[1].equipped.back, null);
    // 別的老師讀不到這班；沒登入讀不到
    const tB = await H.teacherSession(TEACHER_B);
    assert.notEqual((await H.t(tB, 'GET', `/api/teacher/classes/${A.classKey}/avatars`)).statusCode, 200);
    assert.equal((await H.t(null, 'GET', `/api/teacher/classes/${A.classKey}/avatars`)).statusCode, 401);
});

test('long cache: a 3D file with the right ?v= content hash is immutable for a year; a wrong or missing hash is revalidated; ETag gives 304', async () => {
    const H = await makeHarness();
    const app = buildApp({ db: H.db, jwks: async () => H.keys.jwks, config: { clientId: 'x-test', teacherOrigins: [], studentOrigins: [], ipSalt: 'test-salt-0123456789', staticRoot: process.cwd() } });
    await app.ready();
    const versions = JSON.parse((await app.inject({ method: 'GET', url: '/assets/3d/versions.json' })).body).files;
    const f = 'char/char-b-lod1.glb';
    assert.match(versions[f], /^[0-9a-f]{12}$/);
    const good = await app.inject({ method: 'GET', url: `/assets/3d/${f}?v=${versions[f]}` });
    assert.deepEqual([good.statusCode, good.headers['cache-control'], good.headers.etag], [200, 'public, max-age=31536000, immutable', `"${versions[f]}"`]);
    for (const url of [`/assets/3d/${f}?v=000000000000`, `/assets/3d/${f}`, '/assets/3d/manifest.json', `/assets/3d/manifest.json?v=${versions[f]}`, '/student.html', '/src/art/avatar3d.js'])
        assert.equal((await app.inject({ method: 'GET', url })).headers['cache-control'], 'no-cache', url);
    const again = await app.inject({ method: 'GET', url: '/student.html', headers: { 'if-none-match': (await app.inject({ method: 'GET', url: '/student.html' })).headers.etag } });
    assert.deepEqual([again.statusCode, again.body], [304, '']);
});

test('v9: the teacher fixes the class-scene quality for student tablets or turns it off; only own class; audit; class delete removes it', async () => {
    const { H, A, s1 } = await setup();
    const url = `/api/teacher/classes/${A.classKey}/scene-settings`;
    assert.deepEqual((await H.t(A.token, 'GET', url)).json(), { studentTier: 'auto', choices: ['auto', 'standard', 'smooth', 'lite', 'off'] });
    assert.equal((await H.s(s1, 'GET', '/api/student/class-avatars')).json().studentTier, 'auto');
    assert.equal((await H.t(A.token, 'PUT', url, { studentTier: 'lite' })).statusCode, 200);
    const v = (await H.s(s1, 'GET', '/api/student/class-avatars')).json();
    assert.deepEqual([v.enabled, v.studentTier, v.members.length], [true, 'lite', 7]);
    for (const bad of [{ studentTier: 'high' }, { studentTier: 'ultra' }, { studentTier: 'lite', extra: 1 }, {}]) assert.equal((await H.t(A.token, 'PUT', url, bad)).statusCode, 400, JSON.stringify(bad));
    assert.equal((await H.t(A.token, 'PUT', url, { studentTier: 'off' })).statusCode, 200);
    assert.deepEqual((await H.s(s1, 'GET', '/api/student/class-avatars')).json(), { published: true, enabled: false, studentTier: 'off', myGroup: null, members: [] });
    const tB = await H.teacherSession(TEACHER_B);
    assert.notEqual((await H.t(tB, 'PUT', url, { studentTier: 'auto' })).statusCode, 200);
    assert.equal(H.db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action = 'scene.settings'").get().n, 2);
    assert.equal((await H.t(A.token, 'POST', `/api/teacher/classes/${A.classKey}/delete`, {})).statusCode, 200);
    assert.equal(H.db.prepare('SELECT COUNT(*) n FROM class_scene_settings').get().n, 0);
});
