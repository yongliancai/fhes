import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, sha256File } from '../scripts/art-pipeline.mjs';

const PY = process.env.FHES_PYTHON || 'python';
const env = { ...process.env, PYTHONUTF8: '1' };

test('reprocess record covers exactly the 11 blocking items and their live hashes', () => {
    const items = JSON.parse(readFileSync(resolve(ROOT, 'art/workflows/reprocess-blocking-20261208.json'), 'utf8')).items;
    const approvals = JSON.parse(readFileSync(resolve(ROOT, 'art/approved.json'), 'utf8')).approvals;
    assert.deepEqual(Object.keys(items).sort(), ['fan-lantern', 'fantasy-06_young', 'fantasy-09_adult', 'land-10_young', 'ms-2', 'ocean-03_young',
        'prehistoric-04_young', 'prehistoric-06_young', 'sky-03_adult', 'sky-11_young', 'tech-02_young']);
    for (const [key, item] of Object.entries(items)) {
        assert.equal(sha256File(resolve(ROOT, `assets/creatures/${key}.webp`)), item.webpSha256, key);
        assert.equal(approvals[key].rawSha256, item.rawSha256, key);
        assert.match(item.rawPath, /^art\/raw\/round\d+-\d+\/[a-z0-9_-]+\/attempt-\d\/raw\.png$/);
    }
});

test('reprocess ops: fill restores enclosed holes, punch opens plate gaps, restore undoes a bite, clear drops floor shadow', () => {
    const code = `
import importlib.util
from PIL import Image
s=importlib.util.spec_from_file_location('rp','scripts/art-reprocess.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
W=(255,255,255)
raw=Image.new('RGB',(40,40),W)
for x in range(5,35):
    for y in range(5,30): raw.putpixel((x,y),(200,60,40))
for x in range(10,14):
    for y in range(10,14): raw.putpixel((x,y),(250,240,200))   # warm highlight inside the body
for x in range(20,24):
    for y in range(10,14): raw.putpixel((x,y),W)               # enclosed plate-white gap
for x in range(5,9):
    for y in range(20,24): raw.putpixel((x,y),(240,240,243))   # near-white edge detail bitten by the matte
for x in range(12,30):
    for y in range(31,35): raw.putpixel((x,y),(235,225,225))   # light floor shadow
cut=raw.convert('RGBA'); px=cut.load()
for x in range(40):
    for y in range(40):
        if raw.getpixel((x,y))==W or (5<=x<9 and 20<=y<24): px[x,y]=(0,0,0,0)
for x in range(10,14):
    for y in range(10,14): px[x,y]=(0,0,0,0)                   # hole punched into the highlight
for x in range(20,24):
    for y in range(10,14): px[x,y]=(255,255,255,255)           # gap left opaque
out,log=m.apply_ops(cut,raw,(255,255,255),[['fill',[8,8,16,16]],['punch',[18,8,26,16],36],['restore',[0,16,12,28],6],['clear',[0,30,40,40],150]])
a=out.getchannel('A')
assert a.getpixel((11,11))==255 and out.getpixel((11,11))[:3]==(250,240,200), 'hole refilled from raw'
assert a.getpixel((21,11))==0, 'plate gap opened'
assert a.getpixel((6,21))==255, 'bitten edge detail restored'
assert a.getpixel((20,32))==0, 'floor shadow cleared'
assert a.getpixel((30,20))==255 and a.getpixel((1,1))==0, 'body kept, background stays clear'
assert [k for k,_ in log]==['fill','punch','restore','clear']
g=Image.new('RGB',(30,30),(0,200,0))
for x in range(8,22):
    for y in range(8,22): g.putpixel((x,y),(150,175,140))       # green bounce on a pale body
ga=m.green_connected(g).getchannel('A')
assert ga.getpixel((15,15))==255 and ga.getpixel((1,1))==0, 'green-connected keeps the interior opaque'
print('PASS reprocess ops')
`;
    assert.match(execFileSync(PY, ['-c', code], { cwd: ROOT, encoding: 'utf8', env }), /PASS reprocess ops/);
});

test('reprocess CLI never writes production and reports a missing raw clearly', () => {
    const bad = spawnSync(PY, ['scripts/art-reprocess.py', 'ms-2', '--out-dir', 'assets/creatures'], { cwd: ROOT, encoding: 'utf8', env });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /out_dir_outside_allowed_dirs/);
    const missing = spawnSync(PY, ['scripts/art-reprocess.py', 'ms-2', '--art-root', resolve(ROOT, 'tests/fixtures')], { cwd: ROOT, encoding: 'utf8', env });
    assert.equal(missing.status, 1);
    assert.match(missing.stdout, /FAIL ms-2: missing_raw_file/);
});
