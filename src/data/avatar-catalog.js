// 批次 E：角色外觀與配件目錄（純資料，與 assets/3d/manifest.json 一致；tests/avatar-catalog.test.mjs 檢查）
// 價格不在這裡：依稀有度讀班級設定 collection.personal.accessoryCosts（批次 E2，主人決定 D2：與動物分開存）。

export const AVATAR_SLOTS = Object.freeze(['head', 'face', 'hand', 'back', 'feet']);
export const SLOT_NAMES = Object.freeze({ head: '頭部', face: '臉部', hand: '手持', back: '背部', feet: '腳邊夥伴' });

/** 20 件配件：id 用 acc- 開頭，與批次 D 的收藏帳戶共用（grants.itemId） */
export const ACCESSORIES = Object.freeze([
    Object.freeze({ id: 'acc-head-01', slot: 'head', rarity: 'common', name: "芽芽探險鴨舌帽" }),
    Object.freeze({ id: 'acc-head-02', slot: 'head', rarity: 'rare', name: "暖橘毛線絨球帽" }),
    Object.freeze({ id: 'acc-head-03', slot: 'head', rarity: 'epic', name: "小小探險家漁夫帽" }),
    Object.freeze({ id: 'acc-head-04', slot: 'head', rarity: 'legendary', name: "星光小王冠" }),
    Object.freeze({ id: 'acc-face-01', slot: 'face', rarity: 'common', name: "圓框霧面文青眼鏡" }),
    Object.freeze({ id: 'acc-face-02', slot: 'face', rarity: 'rare', name: "星星造型酷太陽眼鏡" }),
    Object.freeze({ id: 'acc-face-03', slot: 'face', rarity: 'epic', name: "飛行員防風護目鏡" }),
    Object.freeze({ id: 'acc-face-04', slot: 'face', rarity: 'legendary', name: "星河蝶翼舞會眼罩" }),
    Object.freeze({ id: 'acc-hand-01', slot: 'hand', rarity: 'common', name: "自然探索放大鏡" }),
    Object.freeze({ id: 'acc-hand-02', slot: 'hand', rarity: 'rare', name: "彩虹畫筆小調色盤" }),
    Object.freeze({ id: 'acc-hand-03', slot: 'hand', rarity: 'epic', name: "星光迷你望遠鏡" }),
    Object.freeze({ id: 'acc-hand-04', slot: 'hand', rarity: 'legendary', name: "星願閃耀魔法棒" }),
    Object.freeze({ id: 'acc-back-01', slot: 'back', rarity: 'common', name: "圓潤校園探險背包" }),
    Object.freeze({ id: 'acc-back-02', slot: 'back', rarity: 'rare', name: "泡泡小蜜蜂雙翼" }),
    Object.freeze({ id: 'acc-back-03', slot: 'back', rarity: 'epic', name: "小小太空人噴射背包" }),
    Object.freeze({ id: 'acc-back-04', slot: 'back', rarity: 'legendary', name: "極光精靈蝴蝶雙翼" }),
    Object.freeze({ id: 'acc-feet-01', slot: 'feet', rarity: 'common', name: "芽芽小盆栽夥伴" }),
    Object.freeze({ id: 'acc-feet-02', slot: 'feet', rarity: 'rare', name: "雲朵小鴨夥伴" }),
    Object.freeze({ id: 'acc-feet-03', slot: 'feet', rarity: 'epic', name: "迷你積木機器犬夥伴" }),
    Object.freeze({ id: 'acc-feet-04', slot: 'feet', rarity: 'legendary', name: "星光雲朵小幼龍夥伴" }),
]);
export const accessoryById = new Map(ACCESSORIES.map(a => [a.id, a]));
export const isAccessoryId = (id) => accessoryById.has(id);

/** 主人決定 D3：髮型 4、膚色 4、上衣 8、褲子 4 */
export const HAIRSTYLES = Object.freeze([
    Object.freeze({ id: 'hair-01', name: "經典短髮" }),
    Object.freeze({ id: 'hair-02', name: "俏麗低雙丸子" }),
    Object.freeze({ id: 'hair-03', name: "活力短髮" }),
    Object.freeze({ id: 'hair-04', name: "柔順妹妹頭鮑伯" }),
]);
export const SKIN_COLORS = Object.freeze([
    Object.freeze({ id: 'skin-fair', name: "白皙奶桃", hex: '#FDE0CF' }),
    Object.freeze({ id: 'skin-warm', name: "暖暖杏桃", hex: '#F8B693', default: true }),
    Object.freeze({ id: 'skin-honey', name: "陽光小麥", hex: '#DDA074' }),
    Object.freeze({ id: 'skin-cocoa', name: "健康可可", hex: '#AD6F4B' }),
]);
export const TOP_COLORS = Object.freeze([
    Object.freeze({ id: 'top-mustard', name: "暖陽芥末黃", hex: '#CD8C1C', default: true }),
    Object.freeze({ id: 'top-coral', name: "莓果珊瑚紅", hex: '#DF6B63' }),
    Object.freeze({ id: 'top-sky', name: "晴空水藍", hex: '#5BA4D8' }),
    Object.freeze({ id: 'top-sage', name: "森林鼠尾草", hex: '#63A67D' }),
    Object.freeze({ id: 'top-lavender', name: "星光薰衣草", hex: '#957CC9' }),
    Object.freeze({ id: 'top-peach', name: "水蜜桃粉", hex: '#E892AE' }),
    Object.freeze({ id: 'top-navy', name: "海洋學院藍", hex: '#3D5B8A' }),
    Object.freeze({ id: 'top-cream', name: "燕麥奶油白", hex: '#E6DCCB' }),
]);
export const BOTTOM_COLORS = Object.freeze([
    Object.freeze({ id: 'bottom-charcoal', name: "經典炭灰", hex: '#2E3138', default: true }),
    Object.freeze({ id: 'bottom-denim', name: "丹寧牛仔藍", hex: '#48688C' }),
    Object.freeze({ id: 'bottom-khaki', name: "探險卡其棕", hex: '#8C7254' }),
    Object.freeze({ id: 'bottom-olive', name: "森林橄欖綠", hex: '#4E624A' }),
]);

const pickDefault = (list) => (list.find(x => x.default) || list[0]).id;
/** 新角色的預設外觀 */
export const defaultAppearance = () => ({ v: 1, hair: HAIRSTYLES[0].id, skin: pickDefault(SKIN_COLORS), top: pickDefault(TOP_COLORS), bottom: pickDefault(BOTTOM_COLORS) });

const OPTION_SETS = { hair: HAIRSTYLES, skin: SKIN_COLORS, top: TOP_COLORS, bottom: BOTTOM_COLORS };
/** 外觀是否合法（只接受目錄裡的 id；多餘欄位不接受） */
export const validateAppearance = (a) => {
    const errors = [];
    if (!a || typeof a !== 'object' || Array.isArray(a)) return ['外觀格式錯誤'];
    for (const k of Object.keys(a)) if (k !== 'v' && !(k in OPTION_SETS)) errors.push(`不認得的欄位 ${k}`);
    if (a.v !== 1) errors.push('外觀版本錯誤');
    for (const [k, list] of Object.entries(OPTION_SETS)) if (!list.some(x => x.id === a[k])) errors.push(`${k} 不在選項中`);
    return errors;
};

/**
 * 穿著是否合法：每個部位只能放該部位、而且已擁有的配件（null＝不戴）。
 * @param {Record<string, string|null>} equipped
 * @param {Iterable<string>} ownedIds 該生擁有的配件 id
 */
export const validateEquipped = (equipped, ownedIds) => {
    const owned = new Set(ownedIds);
    const errors = [];
    if (!equipped || typeof equipped !== 'object' || Array.isArray(equipped)) return ['穿著格式錯誤'];
    for (const k of Object.keys(equipped)) if (!AVATAR_SLOTS.includes(k)) errors.push(`不認得的部位 ${k}`);
    for (const s of AVATAR_SLOTS) {
        const id = equipped[s] ?? null;
        if (id === null) continue;
        const a = accessoryById.get(id);
        if (!a) errors.push(`${s}：不認得的配件 ${id}`);
        else if (a.slot !== s) errors.push(`${s}：${id} 不是這個部位的配件`);
        else if (!owned.has(id)) errors.push(`${s}：還沒擁有 ${id}`);
    }
    return errors;
};

/** 把不再擁有的配件拿掉（撤銷後自動脫下）；回傳新物件 */
export const dropUnowned = (equipped, ownedIds) => {
    const owned = new Set(ownedIds);
    return Object.fromEntries(AVATAR_SLOTS.map(s => [s, equipped?.[s] && owned.has(equipped[s]) && accessoryById.get(equipped[s])?.slot === s ? equipped[s] : null]));
};
