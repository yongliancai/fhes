// 老師端主機（階段 1）前後端共用的純函式：允許的資料表、姓名不上傳的規則。
// 主人 2026-12-23 核准「主機只存座號，姓名留在老師電腦」。姓名只出現在兩個地方：
//   students[].name 與 dailySnapshots.students[學生].name
// 前端上傳前移除；伺服器再用白名單檢查一次，帶姓名或不認得的欄位一律拒收。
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

// 學生與每日結算用白名單：只收這些欄位。只擋 name 的話，日後多出 fullName、studentName 之類的欄位就會漏掉。
// 程式在這兩處新增欄位時要同時加到這裡（沒加會停止上傳並說明是哪個欄位，不會默默漏傳）。
const STUDENT_FIELDS = new Set(['id', 'classId', 'seat', 'group', 'removed', 'removedAt']);
const SNAPSHOT_FIELDS = new Set(['id', 'classId', 'date', 'settledAt', 'v', 'students', 'groups', 'sessionTotals', 'revisionPending']);
const SNAPSHOT_STUDENT_FIELDS = new Set(['seat', 'scoreDelta', 'heartDelta', 'scoreByReason', 'heartByReason', 'heartBySession', 'scoreTotal', 'earnedTotal', 'heartTotal']);
/** 這些資料表的 name 是班級、特殊動物或裝置的名稱，不是學生姓名 */
const OWN_NAME = new Set(['classes', 'specialItems', 'settings', 'syncMeta']);
const NAME_LIKE = /name|姓名/i;
/** 座號只能是數字（或沒填），不能拿來放文字 */
const badSeat = (o) => !(o.seat == null || o.seat === '' || /^\d{1,4}$/.test(String(o.seat)));

/** 第一個不可以上傳的欄位；都可以就回 null */
export const blockedField = (table, entity) => {
    if (!isObj(entity)) return null;
    const outside = (o, allowed) => Object.keys(o).find(k => !allowed.has(k)) ?? (badSeat(o) ? 'seat' : null);
    if (table === 'students') return outside(entity, STUDENT_FIELDS);
    if (table === 'dailySnapshots') {
        const top = outside(entity, SNAPSHOT_FIELDS); if (top) return top;
        if (entity.students !== undefined && !isObj(entity.students)) return 'students';
        for (const r of Object.values(entity.students || {})) {
            if (r === null) continue;
            const f = isObj(r) ? outside(r, SNAPSHOT_STUDENT_FIELDS) : 'students'; if (f) return f;
        }
        return null;
    }
    return Object.keys(entity).find(k => NAME_LIKE.test(k) && !(k === 'name' && OWN_NAME.has(table))) ?? null;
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
