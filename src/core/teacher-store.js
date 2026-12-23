// 老師端主機（階段 1）前後端共用的純函式：允許的資料表、姓名不上傳的規則。
// 主人 2026-12-23 核准「主機只存座號，姓名留在老師電腦」。姓名只出現在兩個地方：
//   students[].name 與 dailySnapshots.students[學生].name
// 前端上傳前移除；伺服器再檢查一次，帶姓名的資料一律拒收。
// 注意：原因、備註等自由文字若由老師打進姓名，這裡看不出來（規劃書決定 2 的已知限制，畫面要提醒）。

/** 必須和 src/sync/schema.js 的 SYNC_TABLES 相同（tests/teacher-store-client.test.mjs 檢查）；伺服器不能載入 src/sync */
export const STORE_TABLES = Object.freeze(['classes', 'students', 'events', 'dailySnapshots', 'hwAssignments', 'hwEvents', 'xpEvents', 'specialItems', 'grants', 'settings', 'syncMeta']);

/** 前後端共用的上限 */
export const STORE_LIMITS = Object.freeze({ rowsPerRequest: 500, requestBytes: 4 * 1024 * 1024, entityBytes: 512 * 1024, idLength: 200 });

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const omitName = (o) => { const { name: _name, ...rest } = o; return rest; };
const mapStudents = (students, f) => Object.fromEntries(Object.entries(students).map(([id, r]) => [id, isObj(r) ? f(r, id) : r]));

/** 上傳用的內容：去掉學生姓名（不改原物件；其他資料表原樣回傳） */
export const withoutNames = (table, entity) => {
    if (!isObj(entity)) return entity;
    if (table === 'students') return 'name' in entity ? omitName(entity) : entity;
    if (table === 'dailySnapshots' && isObj(entity.students)) return { ...entity, students: mapStudents(entity.students, omitName) };
    return entity;
};

/** 內容裡有沒有學生姓名欄位（不論有沒有值） */
export const carriesNames = (table, entity) => {
    if (!isObj(entity)) return false;
    if (table === 'students') return 'name' in entity;
    if (table === 'dailySnapshots' && isObj(entity.students)) return Object.values(entity.students).some(r => isObj(r) && 'name' in r);
    return false;
};

/** 不知道姓名時的顯示（和 v4 轉檔相同的寫法） */
export const seatLabel = (seat) => seat == null || seat === '' ? '（未填姓名）' : `${seat}號`;

/**
 * 下載後把這台電腦已有的姓名補回去；沒有就先用「N號」。
 * current：這台電腦目前同一筆的完整內容；studentById：id → 這台電腦的學生（結算快照用）
 */
export const withLocalNames = (table, entity, current, studentById = new Map()) => {
    if (!isObj(entity)) return entity;
    if (table === 'students') {
        const known = current?.name !== undefined && current.name !== seatLabel(current.seat);
        return { ...entity, name: known ? current.name : seatLabel(entity.seat) };
    }
    if (table === 'dailySnapshots' && isObj(entity.students)) {
        return { ...entity, students: mapStudents(entity.students, (r, id) => ({ ...r, name: current?.students?.[id]?.name ?? studentById.get(id)?.name ?? seatLabel(r.seat) })) };
    }
    return entity;
};
