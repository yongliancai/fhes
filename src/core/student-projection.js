// v6.2 學生系統的「投影」（ADR-020）：教師端用 v6.1 既有規則，算出每位學生「只看得到自己」的最小資料。
// 純函式：教師端（瀏覽器）建構與雜湊，後端（Node）驗證與雜湊，共用同一份程式。
// 不變的規則：
//   - 分數只計已確認的紀錄（computeTotals）；不發布老師手動加的愛心。
//   - 例外（主人 2026-12-11 定案）：作業自動愛心發布給「本人」看（homeworkHearts：哪份作業、未繳交／未訂正、日期）；
//     後端只回給學生本人，小老師與小組都看不到。舊投影沒有這個欄位也合法（向下相容）。
//   - 個人收藏（批次 D，2026-12-23）：personalCollection（收藏帳戶餘額、收藏）只給本人；可選欄位，舊投影沒有也合法。
//   - 配件（批次 E2，2027-01-02）：accessories（配件價格、已擁有的配件）只給本人；可選欄位，舊投影沒有也合法。
//     後端用它和 personalCollection.balance 判斷學生能不能申請；申請本身存在後端，不在投影裡。
//   - 作業「繳交」與「訂正」分開；unchecked ≠ missing、submitted ≠ done（projectRecords）。
//   - 小組 XP、成長階段沿用 xpLedger／growthStage；照顧值不在這裡，也不會影響這裡的任何數字。
import { computeTotals } from './score.js';
import { projectRecords, getRecord, typeName, SUBMISSION, CORRECTION } from './homework.js';
import { extensionWindows, EXTEND_FIELD } from './hw-extend.js';
import { xpLedger, xpOf, groupKey } from './xp.js';
import { activeGrants, growthStage } from './collection.js';
import { accountBook } from './accounts.js';
import { accessoryCosts, ownedAccessories, validCosts } from './accessory-requests.js';
import { isAccessoryId, ACCESSORIES } from '../data/avatar-catalog.js';
import { addDays } from './dates.js';
import { homeworkHeartItems } from './hw-hearts.js';
import { stableStringify } from './ids.js';
import { catalogById, WORLDS, RARITIES } from '../data/catalog.js';

export const PROJECTION_SCHEMA = 1;
export const HOMEWORK_WINDOW_DAYS = 60;
export const LIMITS = Object.freeze({ students: 80, groups: 20, homework: 120, hearts: 200, animals: 120, personalItems: 200, text: 60, title: 80 });
export const NAME_MODES = Object.freeze(['name', 'seat']);

const groupName = (g) => `第 ${g} 小隊`;
const clip = (s, n) => String(s ?? '').slice(0, n);

/**
 * 由一個班級的 v6.1 資料建立投影。
 * @param {{ cls, students, events, hwAssignments, hwEvents, xpEvents, grants, specialItems }} data 只需要這個班級的資料（多給的會被過濾）
 * @param {{ today: string, nameMode?: 'name'|'seat' }} opts today：Asia/Taipei 日期 YYYY-MM-DD
 */
export const buildClassProjection = (data, { today, nameMode = 'name' }) => {
    const { cls } = data;
    if (!cls?.id) throw new Error('缺少班級');
    if (!NAME_MODES.includes(nameMode)) throw new Error('不明的姓名顯示方式');
    const mine = (arr) => (arr || []).filter(x => x.classId === cls.id);
    const students = mine(data.students).filter(s => !s.removed).sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999));
    const events = mine(data.events);
    const { totals } = computeTotals(events);
    const ledger = xpLedger(events, mine(data.xpEvents));
    const since = addDays(today, -HOMEWORK_WINDOW_DAYS);
    const assignments = mine(data.hwAssignments).filter(a => !a.archived && (a.assignedDate || '') >= since)
        .sort((a, b) => (b.assignedDate || '').localeCompare(a.assignedDate || '') || String(a.id).localeCompare(String(b.id)))
        .slice(0, LIMITS.homework);
    const records = projectRecords(mine(data.hwEvents), assignments);
    // v6.4 延長時間：每格最後一段延長的結束時刻（學生端只在還沒到期時顯示）
    const extCells = new Map();
    for (const e of mine(data.hwEvents)) if (e.field === EXTEND_FIELD) { const k = `${e.assignmentId}|${e.studentId}`; if (!extCells.has(k)) extCells.set(k, []); extCells.get(k).push(e); }
    const extendUntil = (aid, sid) => { const w = extensionWindows(extCells.get(`${aid}|${sid}`) || []); return w.length ? w[w.length - 1].end : null; };
    // 主人 2026-12-11：學生看得到自己的作業愛心（近 HOMEWORK_WINDOW_DAYS 天、仍然有效的自動愛心）
    const allAssignments = new Map(mine(data.hwAssignments).map(a => [String(a.id), a]));
    const heartsBy = new Map();
    for (const it of homeworkHeartItems({ classId: cls.id, events, hwEvents: mine(data.hwEvents), fromDate: since })) {
        if (!heartsBy.has(it.studentId)) heartsBy.set(it.studentId, []);
        const a = it.assignmentId ? allAssignments.get(it.assignmentId) : null;
        heartsBy.get(it.studentId).push({ assignmentId: it.assignmentId, title: clip(a ? (a.title ? `${typeName(cls, a.typeId)} ${a.title}` : typeName(cls, a.typeId)) : '作業', LIMITS.title), reason: it.reason, date: it.date, n: it.n });
    }
    const specials = new Map(mine(data.specialItems).map(s => [s.id, s]));
    const book = accountBook({ c: cls, events, grants: mine(data.grants) });
    const accCosts = accessoryCosts(cls);
    const groupCount = Math.min(Number(cls.groupCount) || 0, LIMITS.groups);

    // 圖鑑收藏只送 ID 與成長階段（名稱、稀有度學生頁自己查圖鑑）；認不得的收藏物（之後版本的配件）不發布
    const personalItems = (sid) => activeGrants(mine(data.grants), cls.id, 'student', sid).flatMap(gr => {
        const stage = growthStage({ book, grant: gr }).stage;
        if (!gr.special) return catalogById.has(gr.itemId) ? [{ itemId: gr.itemId, stage }] : [];
        const sp = specials.get(gr.itemId);
        return sp ? [{ itemId: String(sp.id), stage, name: clip(sp.name, LIMITS.text), rarity: sp.rarity, baseItemId: catalogById.has(sp.baseItemId) ? sp.baseItemId : null }] : [];
    }).slice(0, LIMITS.personalItems);

    const studentDtos = students.slice(0, LIMITS.students).map(s => {
        const t = totals.get(s.id) || { score: 0, earned: 0 };
        const g = Number.isInteger(s.group) && s.group >= 1 && s.group <= groupCount ? s.group : null;
        return {
            studentId: String(s.id),
            seat: Number.isFinite(Number(s.seat)) ? Number(s.seat) : null,
            name: nameMode === 'seat' ? `${s.seat ?? ''}號` : clip(s.name, LIMITS.text),
            groupId: g,
            score: { score: t.score, earned: t.earned },
            homework: assignments.map(a => {
                const r = getRecord(records, a.id, s.id);
                return {
                    assignmentId: String(a.id), title: clip(a.title || typeName(cls, a.typeId), LIMITS.title), type: clip(typeName(cls, a.typeId), LIMITS.text),
                    assignedDate: a.assignedDate || null, dueDate: a.dueDate || null,
                    submission: r.submission, correction: r.correction, late: !!r.late, extendUntil: extendUntil(a.id, s.id),
                };
            }),
            homeworkHearts: (heartsBy.get(String(s.id)) || []).slice(0, LIMITS.hearts),
            personalCollection: { balance: book.collection(s.id).available, items: personalItems(s.id) },
            accessories: { costs: accCosts, owned: ownedAccessories(mine(data.grants), cls.id, s.id) },
        };
    });

    const groups = Array.from({ length: groupCount }, (_, i) => i + 1).map(g => ({
        groupId: g,
        name: groupName(g),
        worldId: cls.groupWorlds?.[g] || null,
        xp: xpOf(ledger, 'group', groupKey(cls.id, g)),
        animals: activeGrants(mine(data.grants), cls.id, 'group', g).slice(0, LIMITS.animals).map(gr => {
            const sp = gr.special ? specials.get(gr.itemId) : null;
            const base = catalogById.get(sp ? sp.baseItemId : gr.itemId);
            return {
                itemId: String(gr.itemId),
                baseItemId: base?.id || null,
                special: !!gr.special,
                name: clip(sp ? sp.name : base?.name, LIMITS.text),
                rarity: sp?.rarity || base?.rarity || 'common',
                stage: growthStage({ ledger, grant: gr }).stage,
            };
        }),
    }));

    return { schema: PROJECTION_SCHEMA, className: clip(cls.name, LIMITS.text), nameMode, students: studentDtos, groups };
};

// ------------------------------------------------------------------ 驗證（後端使用；也讓教師端先自我檢查）
const isStr = (v, max) => typeof v === 'string' && v.length <= max;
const isDate = (v) => v === null || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v));
const isInt = (v) => Number.isInteger(v);
const onlyKeys = (o, keys) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(k => keys.includes(k));
const RARITY_IDS = RARITIES.map(r => r.id);
const WORLD_IDS = WORLDS.map(w => w.id);

/** personalCollection 是 2026-12-23 新增的可選欄位 */
const validatePersonal = (pc, at, err) => {
    if (!onlyKeys(pc, ['balance', 'items']) || !isInt(pc.balance) || !Array.isArray(pc.items) || pc.items.length > LIMITS.personalItems) { err.push(at); return; }
    const seen = new Set();
    pc.items.forEach((x, j) => {
        const xat = `${at}.items[${j}]`;
        if (!onlyKeys(x, ['itemId', 'stage', 'name', 'rarity', 'baseItemId'])) { err.push(xat); return; }
        if (!isStr(x.itemId, 64) || !x.itemId || seen.has(x.itemId)) err.push(`${xat}.itemId`);
        seen.add(x.itemId);
        if (!isInt(x.stage) || x.stage < 0 || x.stage > 3) err.push(`${xat}.stage`);
        if (catalogById.has(x.itemId)) { if (Object.keys(x).length !== 2) err.push(`${xat} 圖鑑收藏只能有 ID 與成長階段`); return; }
        if (!isStr(x.name, LIMITS.text) || !RARITY_IDS.includes(x.rarity) || !(x.baseItemId === null || catalogById.has(x.baseItemId))) err.push(xat);
    });
};

/** accessories 是 2027-01-02 新增的可選欄位 */
const validateAccessories = (x, at, err) => {
    if (!onlyKeys(x, ['costs', 'owned']) || !validCosts(x.costs) || !Array.isArray(x.owned) || x.owned.length > ACCESSORIES.length) { err.push(at); return; }
    if (new Set(x.owned).size !== x.owned.length || !x.owned.every(id => typeof id === 'string' && isAccessoryId(id))) err.push(`${at}.owned`);
};

/** 回傳錯誤字串陣列；空陣列 = 合法 */
export const validateProjection = (p) => {
    const err = [];
    if (!onlyKeys(p, ['schema', 'className', 'nameMode', 'students', 'groups'])) return ['投影格式錯誤'];
    if (p.schema !== PROJECTION_SCHEMA) err.push('schema 版本不符');
    if (!isStr(p.className, LIMITS.text)) err.push('className');
    if (!NAME_MODES.includes(p.nameMode)) err.push('nameMode');
    if (!Array.isArray(p.students) || p.students.length > LIMITS.students) return [...err, 'students'];
    if (!Array.isArray(p.groups) || p.groups.length > LIMITS.groups) return [...err, 'groups'];
    const groupIds = new Set();
    p.groups.forEach((g, i) => {
        if (!onlyKeys(g, ['groupId', 'name', 'worldId', 'xp', 'animals'])) { err.push(`groups[${i}]`); return; }
        if (!isInt(g.groupId) || g.groupId < 1 || g.groupId > LIMITS.groups || groupIds.has(g.groupId)) err.push(`groups[${i}].groupId`);
        groupIds.add(g.groupId);
        if (!isStr(g.name, LIMITS.text)) err.push(`groups[${i}].name`);
        if (g.worldId !== null && !WORLD_IDS.includes(g.worldId)) err.push(`groups[${i}].worldId`);
        if (!isInt(g.xp) || g.xp < 0) err.push(`groups[${i}].xp`);
        if (!Array.isArray(g.animals) || g.animals.length > LIMITS.animals) { err.push(`groups[${i}].animals`); return; }
        const seen = new Set();
        g.animals.forEach((a, j) => {
            const at = `groups[${i}].animals[${j}]`;
            if (!onlyKeys(a, ['itemId', 'baseItemId', 'special', 'name', 'rarity', 'stage'])) { err.push(at); return; }
            if (!isStr(a.itemId, 64) || !a.itemId || seen.has(a.itemId)) err.push(`${at}.itemId`);
            seen.add(a.itemId);
            if (a.baseItemId !== null && !catalogById.has(a.baseItemId)) err.push(`${at}.baseItemId`);
            if (!a.special && a.itemId !== a.baseItemId) err.push(`${at}.itemId 必須是圖鑑 ID`);
            if (typeof a.special !== 'boolean') err.push(`${at}.special`);
            if (!isStr(a.name, LIMITS.text)) err.push(`${at}.name`);
            if (!RARITY_IDS.includes(a.rarity)) err.push(`${at}.rarity`);
            if (!isInt(a.stage) || a.stage < 0 || a.stage > 3) err.push(`${at}.stage`);
        });
    });
    const ids = new Set();
    p.students.forEach((s, i) => {
        const at = `students[${i}]`;
        if (!onlyKeys(s, ['studentId', 'seat', 'name', 'groupId', 'score', 'homework', 'homeworkHearts', 'personalCollection', 'accessories'])) { err.push(at); return; }
        if (!isStr(s.studentId, 64) || !s.studentId || ids.has(s.studentId)) err.push(`${at}.studentId`);
        ids.add(s.studentId);
        if (s.seat !== null && !isInt(s.seat)) err.push(`${at}.seat`);
        if (!isStr(s.name, LIMITS.text)) err.push(`${at}.name`);
        else if (p.nameMode === 'seat' && !/^\d*號$/.test(s.name)) err.push(`${at}.name 只顯示座號時不可以有姓名`);
        if (s.groupId !== null && !groupIds.has(s.groupId)) err.push(`${at}.groupId`);
        if (!onlyKeys(s.score, ['score', 'earned']) || !isInt(s.score.score) || !isInt(s.score.earned)) err.push(`${at}.score`);
        // homeworkHearts 是 2026-12-11 新增的可選欄位：舊投影沒有也合法
        if (s.homeworkHearts !== undefined) {
            if (!Array.isArray(s.homeworkHearts) || s.homeworkHearts.length > LIMITS.hearts) err.push(`${at}.homeworkHearts`);
            else s.homeworkHearts.forEach((x, j) => {
                const xat = `${at}.homeworkHearts[${j}]`;
                if (!onlyKeys(x, ['assignmentId', 'title', 'reason', 'date', 'n'])) { err.push(xat); return; }
                if (!(x.assignmentId === null || (isStr(x.assignmentId, 64) && x.assignmentId)) || !isStr(x.title, LIMITS.title)) err.push(xat);
                if (!['missing', 'needs'].includes(x.reason)) err.push(`${xat}.reason`);
                if (!isDate(x.date)) err.push(`${xat}.date`);
                if (!isInt(x.n) || x.n < 1) err.push(`${xat}.n`);
            });
        }
        if (s.personalCollection !== undefined) validatePersonal(s.personalCollection, `${at}.personalCollection`, err);
        if (s.accessories !== undefined) validateAccessories(s.accessories, `${at}.accessories`, err);
        if (!Array.isArray(s.homework) || s.homework.length > LIMITS.homework) { err.push(`${at}.homework`); return; }
        s.homework.forEach((h, j) => {
            const hat = `${at}.homework[${j}]`;
            if (!onlyKeys(h, ['assignmentId', 'title', 'type', 'assignedDate', 'dueDate', 'submission', 'correction', 'late', 'extendUntil'])) { err.push(hat); return; }
            if (!isStr(h.assignmentId, 64) || !isStr(h.title, LIMITS.title) || !isStr(h.type, LIMITS.text)) err.push(hat);
            if (!isDate(h.assignedDate) || !isDate(h.dueDate)) err.push(`${hat}.date`);
            if (!(h.submission in SUBMISSION)) err.push(`${hat}.submission`);
            if (h.correction !== null && !(h.correction in CORRECTION)) err.push(`${hat}.correction`);
            if (h.correction !== null && h.submission !== 'submitted') err.push(`${hat}.correction 只能用在已交`);
            if (typeof h.late !== 'boolean') err.push(`${hat}.late`);
            if (h.extendUntil !== undefined && h.extendUntil !== null && !isInt(h.extendUntil)) err.push(`${hat}.extendUntil`);
        });
    });
    return err;
};

/** 內容雜湊（SHA-256，十六進位）。瀏覽器與 Node 22 都有 crypto.subtle */
export const projectionHash = async (p, subtle = globalThis.crypto?.subtle) => {
    const d = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(stableStringify(p))));
    return [...d].map(b => b.toString(16).padStart(2, '0')).join('');
};
