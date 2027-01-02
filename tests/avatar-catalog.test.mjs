// 批次 E1：角色目錄（src/data/avatar-catalog.js）必須和素材明細 assets/3d/manifest.json 一致
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACCESSORIES, AVATAR_SLOTS, HAIRSTYLES, SKIN_COLORS, TOP_COLORS, BOTTOM_COLORS, defaultAppearance, validateAppearance, validateEquipped, dropUnowned, isAccessoryId } from '../src/data/avatar-catalog.js';

const manifest = JSON.parse(readFileSync(new URL('../assets/3d/manifest.json', import.meta.url), 'utf8'));

test('catalog matches the asset manifest (ids, slots, rarities, names, options)', () => {
    assert.deepEqual(ACCESSORIES.map(a => [a.id, a.slot, a.rarity, a.name]), manifest.items.map(i => [i.id, i.slot, i.rarity, i.name]));
    assert.deepEqual(HAIRSTYLES.map(h => [h.id, h.name]), manifest.hairstyles.map(h => [h.id, h.name]));
    for (const [list, key] of [[SKIN_COLORS, 'skinColors'], [TOP_COLORS, 'topColors'], [BOTTOM_COLORS, 'bottomColors']]) {
        assert.deepEqual(list.map(c => [c.id, c.hex, !!c.default]), manifest[key].map(c => [c.id, c.hex, !!c.default]), key);
    }
    assert.deepEqual([...AVATAR_SLOTS], ['head', 'face', 'hand', 'back', 'feet']);
    assert.ok(isAccessoryId('acc-feet-04') && !isAccessoryId('land-01'));
});

test('appearance: default is valid; unknown ids, extra fields and wrong version are rejected', () => {
    const a = defaultAppearance();
    assert.deepEqual(validateAppearance(a), []);
    assert.deepEqual(a, { v: 1, hair: 'hair-01', skin: 'skin-warm', top: 'top-mustard', bottom: 'bottom-charcoal' });
    assert.ok(validateAppearance({ ...a, hair: 'hair-09' }).length);
    assert.ok(validateAppearance({ ...a, name: '小明' }).length);
    assert.ok(validateAppearance({ ...a, v: 2 }).length);
    assert.ok(validateAppearance(null).length && validateAppearance([]).length);
});

test('equipped: only owned items, in their own slot; null means not worn', () => {
    const owned = ['acc-head-02', 'acc-hand-01'];
    assert.deepEqual(validateEquipped({ head: 'acc-head-02', hand: 'acc-hand-01', face: null }, owned), []);
    assert.ok(validateEquipped({ head: 'acc-head-03' }, owned).some(e => e.includes('還沒擁有')));
    assert.ok(validateEquipped({ face: 'acc-head-02' }, owned).some(e => e.includes('不是這個部位')));
    assert.ok(validateEquipped({ tail: null }, owned).some(e => e.includes('不認得的部位')));
    assert.ok(validateEquipped({ head: 'land-01' }, owned).some(e => e.includes('不認得的配件')));
});

test('dropUnowned takes off revoked items and keeps the rest', () => {
    assert.deepEqual(dropUnowned({ head: 'acc-head-02', hand: 'acc-hand-01', back: 'acc-back-01' }, ['acc-hand-01']),
        { head: null, face: null, hand: 'acc-hand-01', back: null, feet: null });
});
