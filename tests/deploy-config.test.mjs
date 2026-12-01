// 部署設定一致性：教師端的學生系統網址和管理頁 CSP 必須指向同一個來源，而且不能放寬成任何 HTTPS。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STUDENT_API_BASE } from '../src/config.js';

const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
const csp = (admin.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/) || [])[1] || '';
const dir = (name) => (csp.split(';').map(d => d.trim().split(/\s+/)).find(([k]) => k === name) || []).slice(1);

test('STUDENT_API_BASE is empty or an https origin without a path', () => {
    if (!STUDENT_API_BASE) return;
    const u = new URL(STUDENT_API_BASE);
    assert.equal(u.protocol, 'https:');
    assert.equal(STUDENT_API_BASE.replace(/\/+$/, ''), u.origin, 'no path, query or trailing parts');
});

test('admin.html connect-src allows exactly the student API origin (no bare https:)', () => {
    const c = dir('connect-src');
    assert.ok(c.length, 'admin.html has a connect-src');
    assert.ok(!c.includes('https:'), 'no scheme-wide https: source');
    assert.ok(!c.some(s => s.includes('*')), 'no wildcards');
    // Google 登入元件，以及用來驗證 ID token 簽章的公開金鑰（src/auth/google-signin.js）
    const google = ["'self'", 'https://accounts.google.com/gsi/', 'https://www.googleapis.com/oauth2/v3/certs'];
    for (const g of google) assert.ok(c.includes(g), `connect-src has ${g}`);
    const extra = c.filter(s => !google.includes(s));
    assert.deepEqual(extra, STUDENT_API_BASE ? [new URL(STUDENT_API_BASE).origin] : []);
});
