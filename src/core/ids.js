// 識別碼與內容雜湊：同步引擎以「內容雜湊」判斷本機/雲端是否變動（三方比對），
// 所以不必在每個寫入點手動標記 dirty。

/** 與 v5 相容的短 ID（時間 + 亂數） */
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** 鍵排序後的 JSON：同內容不同鍵順序 → 相同字串 */
export const stableStringify = (v) => {
    if (v === undefined) return 'null';
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
    const keys = Object.keys(v).filter(k => v[k] !== undefined).sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
};

/** 64-bit FNV-1a（兩個 32-bit 半部），回傳 16 位十六進位字串 */
export const hashString = (s) => {
    let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
        h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
        h2 = (h2 ^ (h2 >>> 13)) >>> 0;
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
};

export const entityHash = (entity) => hashString(stableStringify(entity));

/**
 * 內容雜湊快取：結果必定與 entityHash 相同，只是省掉「內容沒變」時的重算。
 * 程式裡有些地方會直接改寫既有物件（例如標記 undone），所以不能只看物件參考；每次都逐欄核對上次的內容：
 *   - 基本型別欄位用 === 比對；物件／陣列欄位重新序列化後比對（巢狀改寫也抓得到）
 *   - 鍵的數量、順序或任何值不同 → 重新計算
 * key 用「資料表|id」，重新讀取 IndexedDB 或雲端產生的新物件也能沿用。
 */
export const createHashCache = () => {
    const cache = new Map();
    const isObj = (v) => v !== null && typeof v === 'object';
    const hash = (key, entity) => {
        if (!isObj(entity) || Array.isArray(entity)) return entityHash(entity);
        const hit = cache.get(key);
        if (hit) {
            let i = 0, same = true;
            for (const k in entity) {   // 資料都是純物件（IndexedDB／JSON）；不建立鍵陣列，命中時最省
                const v = entity[k];
                if (hit.keys[i] !== k || (isObj(v) ? !hit.nested[i] || hit.values[i] !== stableStringify(v) : hit.nested[i] || hit.values[i] !== v)) { same = false; break; }
                i++;
            }
            if (same && i === hit.keys.length) return hit.hash;
        }
        const keys = Object.keys(entity);
        const nested = keys.map(k => isObj(entity[k]));
        const values = keys.map((k, i) => nested[i] ? stableStringify(entity[k]) : entity[k]);
        const result = entityHash(entity);
        cache.set(key, { keys, values, nested, hash: result });
        return result;
    };
    return { hash, clear: () => cache.clear() };
};
