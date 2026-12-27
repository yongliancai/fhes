// 主機同步狀態的獨立瀏覽器資料庫。刻意不放進帳號資料庫：那會需要升級版本號，舊版網頁就打不開資料、不能退回。
// 不存登入憑證；只有每筆資料上次同步的版本，以及副本比對紀錄。
const reqP = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const txP = (tx) => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error); });
export const hostDbName = (accountDb) => `${accountDb}-host`;

export const createHostState = (accountDb, idb = globalThis.indexedDB) => {
    let opening = null;
    const open = () => opening ??= new Promise((ok, no) => {
        const r = idb.open(hostDbName(accountDb), 1);
        r.onupgradeneeded = () => { r.result.createObjectStore('syncState', { keyPath: 'key' }); r.result.createObjectStore('meta', { keyPath: 'key' }); };
        r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; ok(r.result); };
        r.onerror = () => { opening = null; no(r.error); };
    });
    const write = async (store, f) => { const tx = (await open()).transaction(store, 'readwrite'); const done = txP(tx); f(tx.objectStore(store)); await done; };
    return {
        load: async () => new Map((await reqP((await open()).transaction('syncState').objectStore('syncState').getAll())).map(({ key, ...v }) => [key, v])),
        save: (entries) => write('syncState', s => entries.forEach(([key, v]) => v == null ? s.delete(key) : s.put({ key, ...v }))),
        clear: () => write('syncState', s => s.clear()),
        getMeta: async (key) => (await reqP((await open()).transaction('meta').objectStore('meta').get(key)))?.value,
        setMeta: (key, value) => write('meta', s => s.put({ key, value })),
        close: async () => { if (opening) (await opening.catch(() => null))?.close(); opening = null; },
    };
};
export const deleteHostState = (accountDb, idb = globalThis.indexedDB) => new Promise((ok, no) => { const r = idb.deleteDatabase(hostDbName(accountDb)); r.onsuccess = r.onblocked = () => ok(); r.onerror = () => no(r.error); });
