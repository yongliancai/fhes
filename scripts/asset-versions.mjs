// 批次 E6 後續：assets/3d 的內容版本表（長快取用）。
// 每個 .glb／.png 的 SHA-256 前 12 碼寫進 assets/3d/versions.json；載入時網址加 ?v=<碼>，
// 學生端主機只在碼和檔案內容相符時回 1 年 immutable 快取，所以換了模型一定拿到新檔。
// 用法：node scripts/asset-versions.mjs（重寫）／node scripts/asset-versions.mjs --check（不一致就失敗；測試也會檢查）
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', '3d');
export const VERSIONS_FILE = join(ROOT, 'versions.json');

const walk = (dir) => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(glb|png)$/.test(n) ? [p] : [];
});

export const computeVersions = () => {
    const files = {};
    for (const p of walk(ROOT).sort()) files[relative(ROOT, p).split(sep).join('/')] = createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 12);
    return { v: 1, files };
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const next = `${JSON.stringify(computeVersions(), null, 1)}\n`;
    if (process.argv.includes('--check')) {
        const cur = readFileSync(VERSIONS_FILE, 'utf8').replace(/\r\n/g, '\n');
        if (cur !== next) { console.error('assets/3d/versions.json is out of date: run node scripts/asset-versions.mjs'); process.exit(1); }
        console.log('assets/3d/versions.json is up to date');
    } else { writeFileSync(VERSIONS_FILE, next); console.log(`wrote ${Object.keys(JSON.parse(next).files).length} versions`); }
}
