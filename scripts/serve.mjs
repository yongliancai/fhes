// 無相依的靜態伺服器（測試與本機預覽用）。只提供專案目錄內的檔案。
// 用法：node scripts/serve.mjs [port] [--teacher-store=https://老師端主機網址]
//   --teacher-store：只在這台電腦試用老師端主機（合成資料），不必改 src/config.js，也不影響正式網頁。
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname, extname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary' };

// transform（只給 E2E 用）：(路徑, 查詢參數, 內容) → 新內容。用真的 HTTP 回應而不是 Playwright 攔截，
//   瀏覽器才知道頁面來自本機（Edge 的 Local Network Access 會擋「來源不明」的頁面連本機 API）。
export const startServer = (port = 0, { transform } = {}) => new Promise((ok) => {
    const server = createServer(async (req, res) => {
        try {
            const url = new URL(req.url, 'http://x');
            let p = decodeURIComponent(url.pathname);
            if (p.endsWith('/')) p += 'index.html';
            const file = resolve(join(root, p));
            if (!file.startsWith(root + sep) || /[\\/](?:\.git|node_modules)[\\/]/.test(file)) { res.writeHead(403).end(); return; }
            if (!(await stat(file)).isFile()) throw new Error('not file');
            res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
            const body = await readFile(file);
            res.end(transform ? transform(p, url.searchParams, body) : body);
        } catch { res.writeHead(404).end('not found'); }
    });
    server.listen(port, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}/` }));
});

/** 本機試用：只換掉這次送出的 src/config.js：填入主機網址，並關閉學生系統（試用不可以連到正式的學生系統）。只接受 https，或本機的 http */
export const withTeacherStore = (address) => {
    const u = new URL(address);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) throw new Error('--teacher-store 只接受 https 網址，或本機的 http 網址');
    return (path, _query, body) => path !== '/src/config.js' ? body
        : Buffer.from(body.toString('utf8').replace(/export const TEACHER_STORE_BASE = '[^']*';/, `export const TEACHER_STORE_BASE = '${u.origin}';`)
            .replace(/export const STUDENT_API_BASE = '[^']*';/, "export const STUDENT_API_BASE = '';"), 'utf8');
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const args = process.argv.slice(2);
    const store = args.find(a => a.startsWith('--teacher-store='))?.slice('--teacher-store='.length);
    const { server } = await startServer(Number(args.find(a => /^\d+$/.test(a))) || 8765, { transform: store ? withTeacherStore(store) : undefined });
    if (store) console.log(`老師端主機（只有這個本機網頁使用）：${new URL(store).origin}`);
    // 印出 localhost（不是 127.0.0.1）：Google OAuth 的「已授權 JavaScript 來源」比對的是完整來源字串，
    // 本專案設定的是 http://localhost:8765；用 127.0.0.1 開啟會得到 origin_mismatch。
    console.log(`Serving ${root} at http://localhost:${server.address().port}/`);
}
