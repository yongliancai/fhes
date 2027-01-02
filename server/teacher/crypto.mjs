// 老師端資料的內容加密（AES-256-GCM，每列各自加密）。
//
// 金鑰不寫進資料庫、程式碼、環境變數或硬碟：程式啟動後是「上鎖」狀態，由主人在主機上執行
// server/teacher/unlock.mjs 輸入，只留在這個程序的記憶體裡（規劃書 §10.4 第 2 點：主機商的每週備份會包到整顆硬碟）。
//   - 每位老師用 HKDF 推導不同的子金鑰
//   - AAD 綁定「老師|資料表|編號|版本|用途」：密文不能搬到別列、別的老師或舊版本
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const VERSION = 1; const IV = 12; const TAG = 16;
const KEY_RE = /^[0-9a-f]{64}$/i;
const CHECK_TEXT = 'fhes-teacher-key-check-v1';

const seal = (key, aad, text) => {
    const iv = randomBytes(IV);
    const c = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG });
    c.setAAD(Buffer.from(aad, 'utf8'));
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return Buffer.concat([Buffer.from([VERSION]), iv, body, c.getAuthTag()]);
};
const open = (key, aad, blob) => {
    if (!Buffer.isBuffer(blob) || blob.length < 1 + IV + TAG || blob[0] !== VERSION) throw new Error('加密內容格式錯誤');
    const d = createDecipheriv('aes-256-gcm', key, blob.subarray(1, 1 + IV), { authTagLength: TAG });
    d.setAAD(Buffer.from(aad, 'utf8')); d.setAuthTag(blob.subarray(blob.length - TAG));
    return Buffer.concat([d.update(blob.subarray(1 + IV, blob.length - TAG)), d.final()]).toString('utf8');
};
const aadOf = (use, r) => JSON.stringify([use, r.teacher, r.table, r.id, r.rev]);

export class KeyError extends Error {}

/** 金鑰圈：上鎖時任何加解密都會丟錯；金鑰原文沒有任何讀取方法 */
export const createKeyring = (db) => {
    let master = null; const subkeys = new Map();
    const keyOf = (teacher) => {
        if (!master) throw new KeyError('資料庫尚未解鎖');
        if (!subkeys.has(teacher)) subkeys.set(teacher, Buffer.from(hkdfSync('sha256', master, teacher, 'fhes-teacher-row-v1', 32)));
        return subkeys.get(teacher);
    };
    return {
        get unlocked() { return !!master; },
        /** 第一次使用（還沒有任何資料）時記下核對值；之後金鑰不對就拒絕，不會用錯的金鑰寫入 */
        unlock(hex) {
            const text = String(hex ?? '').trim();
            if (!KEY_RE.test(text)) throw new KeyError('金鑰格式錯誤：需要 64 個十六進位字元');
            const key = Buffer.from(text, 'hex');
            const row = db.prepare("SELECT value FROM meta WHERE key = 'key_check'").get();
            if (row) {
                try { if (open(key, CHECK_TEXT, row.value) !== CHECK_TEXT) throw new Error('mismatch'); }
                catch { throw new KeyError('金鑰不正確'); }
            } else {
                if (db.prepare('SELECT 1 FROM teacher_rows LIMIT 1').get()) throw new KeyError('資料庫缺少金鑰核對值，拒絕解鎖');
                db.prepare("INSERT INTO meta (key, value) VALUES ('key_check', ?)").run(seal(key, CHECK_TEXT, CHECK_TEXT));
            }
            master = key; subkeys.clear();
            return { first: !row };
        },
        lock() { master?.fill(0); master = null; for (const k of subkeys.values()) k.fill(0); subkeys.clear(); },
        sealContent: (r, text) => seal(keyOf(r.teacher), aadOf('content', r), text),
        openContent: (r, blob) => open(keyOf(r.teacher), aadOf('content', r), blob),
        // 內容雜湊也加密：沒有金鑰的人不能拿雜湊去猜內容
        sealHash: (r, hash) => seal(keyOf(r.teacher), aadOf('hash', r), hash),
        openHash: (r, blob) => open(keyOf(r.teacher), aadOf('hash', r), blob),
    };
};
export const newKey = () => randomBytes(32).toString('hex');
