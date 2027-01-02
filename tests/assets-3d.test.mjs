// 批次 E0：3D 素材與明細檢查（角色、20 件配件、LOD）。只讀 GLB 的 JSON 區塊，不需要瀏覽器。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', '3d');
const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));
const SLOTS = ['head', 'face', 'hand', 'back', 'feet'];
const RARITIES = ['common', 'rare', 'epic', 'legendary'];

/** 讀 GLB 的 JSON 區塊並算三角形數 */
function glbInfo(rel) {
    const buf = readFileSync(join(ROOT, rel));
    assert.equal(buf.readUInt32LE(0), 0x46546c67, `${rel} 不是 GLB`);
    assert.equal(buf.readUInt32LE(4), 2, `${rel} 不是 glTF 2.0`);
    const len = buf.readUInt32LE(12);
    assert.equal(buf.readUInt32LE(16), 0x4e4f534a, `${rel} 第一段不是 JSON`);
    const json = JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
    let tris = 0;
    for (const m of json.meshes || []) for (const p of m.primitives) {
        const acc = json.accessors[p.indices ?? p.attributes.POSITION];
        tris += acc.count / 3;
    }
    return { json, tris, bytes: buf.length };
}

test('manifest: 20 items, 4 per slot, one per rarity per slot, unique ids', () => {
    assert.equal(manifest.items.length, 20);
    assert.equal(new Set(manifest.items.map(i => i.id)).size, 20);
    for (const s of SLOTS) {
        const inSlot = manifest.items.filter(i => i.slot === s);
        assert.equal(inSlot.length, 4, s);
        assert.deepEqual(inSlot.map(i => i.rarity).sort(), [...RARITIES].sort(), s);
    }
    for (const it of manifest.items) {
        assert.match(it.id, /^acc-(head|face|hand|back|feet)-0[1-4]$/);
        assert.ok(it.id.startsWith(`acc-${it.slot}-`));
        assert.ok(it.name && typeof it.name === 'string');
        assert.equal(it.fitPos.length, 3); assert.equal(it.fitRotDeg.length, 3);
        assert.ok([...it.fitPos, ...it.fitRotDeg].every(Number.isFinite));
    }
});

test('manifest: attach bones exist in the character skeleton', () => {
    const { json } = glbInfo(manifest.character.files.full);
    const names = new Set(json.nodes.map(n => n.name));
    for (const it of manifest.items) {
        if (it.attachBone === 'Root') continue;
        assert.ok(names.has(it.attachBone), `${it.id}: ${it.attachBone}`);
    }
    assert.deepEqual(json.animations.map(a => a.name).sort(), [...manifest.character.animations].sort());
});

test('manifest: foot companions carry the measured offset (hand items must not hit them)', () => {
    const [dx, dy] = manifest.feetOffset.appliedToFitPos;
    for (const it of manifest.items.filter(i => i.slot === 'feet')) {
        assert.ok(Math.abs(it.fitPos[0] - (it.fitPosSource[0] + dx)) < 1e-9, it.id);
        assert.ok(Math.abs(it.fitPos[1] - (it.fitPosSource[1] + dy)) < 1e-9, it.id);
        assert.equal(it.fitPos[2], it.fitPosSource[2]);
    }
    assert.ok(manifest.items.filter(i => i.slot !== 'feet').every(i => !('fitPosSource' in i)));
});

test('files: every listed GLB exists, no unlisted GLB, LOD budgets hold', () => {
    const b = manifest.budgets;
    const listed = new Set();
    const ch = manifest.character.files;
    const full = glbInfo(ch.full), l1 = glbInfo(ch.lod1), l2 = glbInfo(ch.lod2);
    assert.ok(l1.tris <= b.charLod1Tris && l2.tris <= b.charLod2Tris && l2.tris < l1.tris && l1.tris < full.tris);
    for (const f of [l1, l2]) assert.equal(f.json.skins?.length, 1, 'LOD 保留骨架');
    for (const f of [l1, l2]) assert.deepEqual(f.json.animations.map(a => a.name).sort(), [...manifest.character.animations].sort());
    Object.values(ch).forEach(f => listed.add(f));
    for (const it of manifest.items) {
        const f = glbInfo(it.files.full), a = glbInfo(it.files.lod1);
        assert.ok(a.tris <= b.accLod1Tris, `${it.id} LOD1 ${a.tris}`);
        assert.ok(a.tris < f.tris);
        listed.add(it.files.full); listed.add(it.files.lod1);
        if (it.slot === 'head' || it.slot === 'back') {
            const c = glbInfo(it.files.lod2);
            assert.ok(c.tris <= (b.accLod2Exceptions[it.id] ?? b.accLod2Tris), `${it.id} LOD2 ${c.tris}`);
            listed.add(it.files.lod2);
        } else assert.equal(it.files.lod2, null, `${it.id}: 遠處不顯示，不給 LOD2`);
    }
    const hairL1 = [], hairL2 = [];
    for (const h of manifest.hairstyles) {
        const a = glbInfo(h.files.full), z = glbInfo(h.files.lod2);
        assert.ok(z.tris <= b.hairLod2Tris && z.tris < a.tris, `${h.id} LOD2 ${z.tris}`);
        hairL1.push(a.tris); hairL2.push(z.tris);
        Object.values(h.files).forEach(f => listed.add(f));
    }
    assert.ok(l1.tris + Math.max(...hairL1) <= b.charLod1WithHairTris, '角色 LOD1＋最重髮型');
    const onDisk = ['char', 'acc', 'hair'].flatMap(d => readdirSync(join(ROOT, d)).filter(f => f.endsWith('.glb')).map(f => `${d}/${f}`));
    assert.deepEqual(onDisk.sort(), [...listed].sort());
});

test('files: total size stays within the plan (under 10 MB, all LOD levels)', () => {
    const total = ['char', 'acc', 'hair'].flatMap(d => readdirSync(join(ROOT, d)).map(f => statSync(join(ROOT, d, f)).size)).reduce((a, n) => a + n, 0);
    assert.ok(total < 10 * 1024 * 1024, `${(total / 1048576).toFixed(2)} MB`);
});

test('avatar options: 4 hairstyles, 4 skin, 8 top, 4 bottom colours, one default each (owner decision D3)', () => {
    assert.equal(manifest.hairstyles.length, 4);
    const sets = { skinColors: 4, topColors: 8, bottomColors: 4 };
    for (const [k, n] of Object.entries(sets)) {
        const list = manifest[k];
        assert.equal(list.length, n, k);
        assert.equal(new Set(list.map(x => x.id)).size, n, k);
        assert.equal(list.filter(x => x.default).length, 1, `${k} default`);
        for (const x of list) assert.match(x.hex, /^#[0-9A-F]{6}$/i, x.id);
    }
    const bones = new Set(glbInfo(manifest.character.files.full).json.nodes.map(n => n.name));
    for (const h of manifest.hairstyles) { assert.match(h.id, /^hair-0[1-4]$/); assert.ok(bones.has(h.attachBone), h.id); }
});

test('character: bald base keeps the skeleton and animations; colour mask is a 512 px PNG', () => {
    for (const f of Object.values(manifest.character.files)) {
        const { json } = glbInfo(f);
        assert.equal(json.skins?.length, 1, f);
        assert.deepEqual(json.animations.map(a => a.name).sort(), ['Idle', 'Walk'], f);
    }
    const png = readFileSync(join(ROOT, manifest.character.colorMask.file));
    assert.equal(png.readUInt32BE(0), 0x89504e47, 'PNG');
    assert.equal(png.readUInt32BE(16), 512); assert.equal(png.readUInt32BE(20), 512);
    assert.deepEqual(Object.keys(manifest.character.colorMask.channels).sort(), ['B', 'G', 'R']);
});

test('versions.json (long cache): one content hash per .glb/.png, up to date with the files', async () => {
    const { computeVersions, VERSIONS_FILE } = await import('../scripts/asset-versions.mjs');
    const cur = JSON.parse(readFileSync(VERSIONS_FILE, 'utf8'));
    assert.deepEqual(cur, computeVersions(), 'run: node scripts/asset-versions.mjs');
    assert.ok(Object.keys(cur.files).some(f => f.endsWith('.glb')) && Object.keys(cur.files).some(f => f.endsWith('.png')));
    for (const it of manifest.items) for (const f of Object.values(it.files)) if (f) assert.match(cur.files[f] || '', /^[0-9a-f]{12}$/, f);
});
