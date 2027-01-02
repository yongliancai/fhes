// 來源檢查看解析後的路由，不看原始網址（2027-01-02，和老師端主機 PR #20 第 1 輪審查同類問題）。
// 以前用 req.url.startsWith('/api/admin/') 判斷：/api/%61dmin/audit 會比對到同一個路由，卻跳過來源檢查。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { makeHarness, TEACHER_ORIGIN, STUDENT_ORIGIN } from './helpers/server-harness.mjs';

const EVIL = 'https://evil.example.test';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
// 20 種寫法：編碼、重複編碼、大小寫、重複斜線、點路徑、結尾斜線、分號、找不到的網址
const PATHS = ['/api/admin/audit', '/api/%61dmin/audit', '/%61pi/admin/audit', '/api/%61%64%6d%69%6e/%61udit', '/api/admin/%61udit?', '/api%2Fadmin%2Faudit', '/api/admin%2faudit', '/api/%2561dmin/audit',
    '/API/ADMIN/audit', '/api/Admin/Audit', '/api/%41dmin/audit', '//api/admin/audit', '/api//admin/audit', '/api/admin//audit', '/api/admin/audit/', '/api/./admin/audit', '/api/student/../admin/audit',
    '/api/%74eacher/classes/cls-x/accounts', '/api/teacher/../%74eacher/classes/cls-x/accounts', '/nothing'];

for (const staticRoot of [undefined, ROOT]) {
    test(`origin check follows the matched route: encoded, upper-case and doubled-slash addresses do not get past it (${staticRoot ? 'with' : 'without'} student pages)`, async () => {
        const H = await makeHarness({ config: staticRoot ? { staticRoot } : {} });
        const admin = await H.adminSession(); const teacher = await H.teacherSession();
        const go = (url, origin, method = 'GET', token = admin) => H.app.inject({ method, url, headers: { authorization: `Bearer ${token}`, ...(origin ? { origin } : {}) } });
        assert.equal(PATHS.length, 20);
        for (const method of ['GET', 'HEAD', 'OPTIONS']) for (const url of PATHS) {
            const r = await go(url, EVIL, method);
            assert.equal(r.statusCode, 403, `${method} ${url}`);
            assert.equal(r.headers['access-control-allow-origin'], undefined, `${method} ${url}`);
        }
        // 編碼過的網址真的是同一個路由：允許的來源照常通過
        assert.equal((await go('/api/%61dmin/audit', TEACHER_ORIGIN)).statusCode, 200);
        const own = await go('/api/%74eacher/classes/cls-x/accounts', TEACHER_ORIGIN, 'GET', teacher);
        assert.deepEqual([own.statusCode, own.json().message], [404, '找不到這個班級'], 'reached the teacher route itself');
        // 學生端：允許的來源與沒有 Origin 的請求不受影響
        assert.equal((await H.app.inject({ method: 'GET', url: '/api/student/config', headers: { origin: STUDENT_ORIGIN } })).statusCode, 200);
        assert.equal((await H.app.inject({ method: 'GET', url: '/nothing' })).statusCode, 404);
        assert.equal((await H.app.inject({ method: 'GET', url: '/nothing', headers: { origin: STUDENT_ORIGIN } })).statusCode, 404);
        if (staticRoot) {
            for (const headers of [{}, { origin: STUDENT_ORIGIN }]) {
                const page = await H.app.inject({ method: 'GET', url: '/student.html', headers });
                assert.equal(page.statusCode, 200); assert.match(page.headers['content-type'], /html/);
                assert.equal((await H.app.inject({ method: 'GET', url: '/src/core/student-projection.js', headers })).statusCode, 200);
            }
            assert.equal((await H.app.inject({ method: 'GET', url: '/student.html', headers: { origin: EVIL } })).statusCode, 403);
        }
        await H.app.close();
    });
}
