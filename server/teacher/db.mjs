// 老師端資料庫（和學生系統是不同檔案、不同程式、不同系統帳號）。
// 不存：Email、Google sub 原文、登入憑證、學生姓名、加密金鑰。內容與雜湊都是密文（crypto.mjs）。
import Database from 'better-sqlite3';

export const TEACHER_SCHEMA_VERSION = 2;
const MIGRATIONS = [
    `
    CREATE TABLE meta (key TEXT PRIMARY KEY, value BLOB NOT NULL);
    CREATE TABLE teachers (
        id TEXT PRIMARY KEY,
        account_hash TEXT NOT NULL UNIQUE,              -- SHA-256(iss|sub)
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
        wiped_at INTEGER,                               -- 永久刪除後停止收資料，直到老師重新啟用
        created_at INTEGER NOT NULL
    );
    CREATE TABLE teacher_devices (
        teacher_id TEXT NOT NULL REFERENCES teachers(id),
        device_id TEXT NOT NULL,
        first_seen INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        revoked_at INTEGER,
        PRIMARY KEY (teacher_id, device_id)
    );
    CREATE TABLE teacher_rows (
        teacher_id TEXT NOT NULL REFERENCES teachers(id),
        tbl TEXT NOT NULL,
        id TEXT NOT NULL,
        rev INTEGER NOT NULL CHECK (rev >= 1),
        hash BLOB NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
        updated_at INTEGER NOT NULL,                    -- 老師電腦的時間（同步引擎用）
        device TEXT NOT NULL,
        written_at INTEGER NOT NULL,                    -- 伺服器時間
        content BLOB,                                   -- 刪除後為 NULL；舊內容在 row_history 保留 30 天
        PRIMARY KEY (teacher_id, tbl, id),
        CHECK ((deleted = 1) = (content IS NULL))
    );
    CREATE TABLE row_history (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        teacher_id TEXT NOT NULL REFERENCES teachers(id),
        tbl TEXT NOT NULL,
        id TEXT NOT NULL,
        rev INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        device TEXT NOT NULL,
        content BLOB NOT NULL,
        replaced_at INTEGER NOT NULL
    );
    CREATE INDEX row_history_row ON row_history (teacher_id, tbl, id, rev);
    CREATE INDEX row_history_age ON row_history (replaced_at);
    CREATE TABLE access_log (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        teacher_id TEXT,                                -- 登入失敗時沒有
        device_id TEXT,
        action TEXT NOT NULL,
        count INTEGER,
        ip_hash TEXT
    );
    CREATE INDEX access_log_teacher ON access_log (teacher_id, seq);
    CREATE INDEX access_log_ts ON access_log (ts);
    CREATE TABLE used_id_tokens (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
    CREATE TABLE login_failures (key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL);
    `,
    // v2：每次寫入的流水號，讓清單可以只傳有變動的列
    `
    ALTER TABLE teacher_rows ADD COLUMN seq INTEGER NOT NULL DEFAULT 0;
    CREATE INDEX teacher_rows_seq ON teacher_rows (teacher_id, seq);
    `,
];

export const openTeacherDb = (file = ':memory:') => {
    const db = new Database(file);
    try {
        db.pragma('journal_mode = WAL');
        db.pragma('foreign_keys = ON');
        db.pragma('busy_timeout = 5000');
        db.pragma('secure_delete = ON');                // 刪除的內容在檔案裡覆寫掉
        const from = db.pragma('user_version', { simple: true });
        if (from > MIGRATIONS.length) throw new Error(`老師端資料庫版本 v${from} 比程式支援的 v${MIGRATIONS.length} 新，請用較新的程式`);
        db.transaction(() => { for (let v = from; v < MIGRATIONS.length; v++) { db.exec(MIGRATIONS[v]); db.pragma(`user_version = ${v + 1}`); } }).immediate();
    } catch (e) { db.close(); throw e; }
    return db;
};
