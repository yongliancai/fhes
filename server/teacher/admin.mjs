// 老師端主機指令（只能在主機上執行）。刻意沒有任何讀取班級內容的功能。
//   node server/teacher/admin.mjs keygen                產生金鑰，只顯示一次，不存檔
//   node server/teacher/admin.mjs unlock                每次重新啟動後輸入金鑰（輸入時不顯示）
//   node server/teacher/admin.mjs list                  老師代號、狀態、筆數
//   node server/teacher/admin.mjs suspend|activate <老師代號>
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTeacherDb } from './db.mjs';
import { newKey } from './crypto.mjs';
import { checkUnlockSocket, sendUnlock } from './unlock-channel.mjs';

export const listTeachers = (db) => db.prepare(`SELECT t.id, t.status, t.wiped_at AS wipedAt,
    (SELECT COUNT(*) FROM teacher_rows r WHERE r.teacher_id = t.id) AS rows,
    (SELECT COUNT(*) FROM teacher_devices d WHERE d.teacher_id = t.id AND d.revoked_at IS NULL) AS devices FROM teachers t ORDER BY t.created_at`).all();
/** 立即生效：API 每次請求都會重新確認狀態 */
export const setTeacherStatus = (db, id, status, now = Date.now()) => db.transaction(() => {
    if (!db.prepare('UPDATE teachers SET status = ? WHERE id = ?').run(status, id).changes) throw new Error('找不到這位老師');
    db.prepare('INSERT INTO access_log (ts, teacher_id, action) VALUES (?,?,?)').run(now, id, `admin.${status}`);
}).immediate();

const askHidden = () => new Promise((ok, no) => {
    const { stdin, stderr } = process;
    if (!stdin.isTTY) return no(new Error('請在終端機直接輸入金鑰，不要用檔案或管線帶入'));
    stderr.write('請輸入資料金鑰（不會顯示）：'); stdin.setRawMode(true); stdin.setEncoding('utf8');
    let text = '';
    const end = (f, v) => { stdin.setRawMode(false); stdin.pause(); stdin.off('data', read); stderr.write('\n'); f(v); };
    const read = (chunk) => { for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return end(ok, text.trim());
        if (ch === '\u0003') return end(no, new Error('已取消'));
        if (ch === '\u007f' || ch === '\b') text = text.slice(0, -1); else text += ch;
    } };
    stdin.on('data', read);
});

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [cmd, id] = process.argv.slice(2);
    const need = (k) => { if (!process.env[k]) throw new Error(`缺少環境變數 ${k}`); return process.env[k]; };
    try {
        if (cmd === 'keygen') {
            process.stdout.write(`${newKey()}\n`);
            process.stderr.write('請立刻離線保存兩份（例如密碼管理工具和紙本），不要存在這台主機。遺失後主機資料與備份都無法還原。\n');
        } else if (cmd === 'unlock') {
            const path = need('FHES_TEACHER_UNLOCK_PATH');
            checkUnlockSocket(path);                            // 通道不對勁就不要請人輸入金鑰
            const r = await sendUnlock(path, await askHidden());
            if (!r.ok) throw new Error(r.message);
            console.log(r.first ? '已解鎖。這是第一次使用，之後都要用同一把金鑰。' : '已解鎖。');
        } else if (['list', 'suspend', 'activate'].includes(cmd)) {
            const db = openTeacherDb(need('FHES_TEACHER_DB_PATH'));
            try {
                if (cmd !== 'list') setTeacherStatus(db, id, cmd === 'suspend' ? 'suspended' : 'active');
                console.table(listTeachers(db));
            } finally { db.close(); }
        } else { console.log('用法：node server/teacher/admin.mjs keygen | unlock | list | suspend <老師代號> | activate <老師代號>'); process.exitCode = 2; }
    } catch (e) { console.error(`失敗：${e.message}`); process.exitCode = 1; }
}
