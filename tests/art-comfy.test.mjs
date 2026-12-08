import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { CATALOG } from '../src/data/catalog.js';
import { assertWithinDir, buildBatchPlan, keyOf, reconcileState, releaseLock, ROOT, sha256File } from '../scripts/art-pipeline.mjs';
import { acquireGenerationLock, apiRequest, beginCalibration, classifyError, commitOutcome, findSubmission, localServer, PILOT_KEYS, readStyleProfile, recoverTransaction, selectKeys, validateProductionSelection, waitForJob } from '../scripts/art-comfy.mjs';
import { makeWorkflow, sha256, toUIWorkflow, validateWorkflow } from '../scripts/art-comfy-workflow.mjs';
import { artUrl } from '../src/art/sprites.js';
import { diagnosticSlot, runDiagnostic } from '../scripts/art-comfy-experiment.mjs';

const prompts = JSON.parse(readFileSync(resolve(ROOT, 'art/prompts/prompts.json'), 'utf8')).items;
const schemas = JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/comfy-node-schema.json'), 'utf8')).schemas;
const styleRefs = ['style-cat.png', 'style-turtle.png', 'style-robot.png'];
const approved = ['land-01_adult', 'ocean-07_adult', 'tech-10_adult'];

function ctx() {
    const plan = buildBatchPlan(CATALOG, prompts, approved, []);
    const { state } = reconcileState({}, plan, resolve(ROOT, 'art/raw/_nonexistent-comfy-test'), approved, []);
    return { prompts, plan, state, approved, candidates: [] };
}

function sandbox(parent = tmpdir()) {
    const root = realpathSync(mkdtempSync(resolve(parent, 'fhes-comfy-test-')));
    assert.equal(root.startsWith(ROOT), false, 'ephemeral fixtures must not race the repository guardrails scanner');
    for (const dir of ['art/prompts', 'art/raw', 'assets/candidates', 'src/data']) mkdirSync(resolve(root, dir), { recursive: true });
    for (const file of ['art/prompts/prompts.json', 'src/data/art-manifest.js']) copyFileSync(resolve(ROOT, file), resolve(root, file));
    // Historical calibration/recovery scenarios own their approval fixture, independent of later human promotions.
    writeFileSync(resolve(root, 'art/approved.json'), JSON.stringify({ approved }));
    writeFileSync(resolve(root, 'art/candidates.json'), JSON.stringify({ candidates: [] }));
    return root;
}

test('all 185 original prompts and identities survive workflow compilation byte-for-byte', () => {
    assert.equal(prompts.length, 185);
    // Compare all JSON content, including every original prompt, independently of Git CRLF/LF conversion.
    assert.equal(sha256(JSON.stringify(JSON.parse(readFileSync(resolve(ROOT, 'art/prompts/prompts.json'), 'utf8')))), '57d989520c4e9a21f584df0c434f797c5b88a97eb0d7a72ded581f8f729ecb47');
    assert.deepEqual(prompts.reduce((totals, p) => { const key = `${p.type}${p.stage || ''}`; totals[key] = (totals[key] || 0) + 1; return totals; }, {}), { characteradult: 72, characteryoung: 72, backdrop: 6, prop: 35 });
    for (const p of prompts) {
        const original = JSON.stringify(p);
        const graph = makeWorkflow(p, p.stage === 'young' ? ['adult-dog.png'] : styleRefs, 42);
        validateWorkflow(graph.api, schemas);
        assert.equal(graph.originalPrompt, p.prompt);
        assert.ok(graph.api['4'].inputs.text.endsWith(`Original FHES prompt (unchanged):\n${p.prompt}`));
        assert.equal(JSON.stringify(p), original);
        assert.equal(graph.api['6'].inputs.batch_size, 1);
        assert.equal(graph.api['7'].inputs.steps, 4);
        assert.equal(Object.values(graph.api).filter(n => n.class_type === 'LoadImage').length, p.stage === 'young' ? 1 : 3);
        assert.ok(graph.width >= 1024 && graph.height >= 1024);
        if (p.type === 'backdrop') assert.equal(graph.width / graph.height, 16 / 9);
        else assert.equal(graph.width, graph.height);
    }
});

test('real node schema rejects missing nodes, broken connections, wrong inputs and unavailable models', () => {
    const graph = () => makeWorkflow(prompts[0], styleRefs, 3).api;
    let api = graph(); api['1'].class_type = 'ImaginaryFluxLoader';
    assert.throws(() => validateWorkflow(api, schemas), /Missing ComfyUI node/);
    api = graph(); api['1'].inputs.unet_name = 'made-up-model.safetensors';
    assert.throws(() => validateWorkflow(api, schemas), /Unavailable/);
    api = graph(); api['4'].inputs.temperature = 0.8;
    assert.throws(() => validateWorkflow(api, schemas), /Unknown/);
    api = graph(); delete api['9'];
    assert.throws(() => validateWorkflow(api, schemas), /Broken connection/);
    api = graph(); api['4'].inputs.clip = ['1', 0];
    assert.throws(() => validateWorkflow(api, schemas), /type mismatch/);
    api = graph(); delete api['13'];
    assert.throws(() => validateWorkflow(api, schemas), /No output/);
    assert.throws(() => makeWorkflow(prompts[0], [], 3), /reference/);
    assert.throws(() => makeWorkflow(prompts[0], styleRefs, 3, { width: 512 }), /1024/);
});

test('controlled reference ablation fixes text, original prompt, seed, model and sampler; only reference conditioning changes', () => {
    const config = JSON.parse(readFileSync(resolve(ROOT, 'art/workflows/round3-controlled.json')));
    const item = prompts.find(p => keyOf(p) === config.diagnosticKey);
    const none = readStyleProfile(ROOT, 'round3-white-none', config.diagnosticKey);
    const background = readStyleProfile(ROOT, 'round3-white-background', config.diagnosticKey);
    const a = makeWorkflow(item, [], config.fixedSeed, { styleProfile: none });
    const b = makeWorkflow(item, [styleRefs[0]], config.fixedSeed, { styleProfile: background });
    validateWorkflow(a.api, schemas); validateWorkflow(b.api, schemas);
    assert.equal(a.api['4'].inputs.text, b.api['4'].inputs.text);
    assert.ok(a.api['4'].inputs.text.includes(`Original FHES prompt (unchanged):\n${item.prompt}`));
    assert.match(a.api['4'].inputs.text, /WHITE \(#FFFFFF\)/);
    assert.equal(a.api['9'].inputs.noise_seed, 72785233836267);
    assert.equal(b.api['9'].inputs.noise_seed, 72785233836267);
    assert.equal(a.api['7'].inputs.steps, 4); assert.equal(a.api['10'].inputs.cfg, 1);
    assert.equal(Object.values(a.api).filter(n => n.class_type === 'LoadImage').length, 0);
    assert.equal(Object.values(a.api).filter(n => n.class_type === 'ReferenceLatent').length, 0);
    const normalized = structuredClone(b.api);
    for (const id of Object.keys(normalized)) if (Number(id) >= 20) delete normalized[id];
    normalized['10'].inputs.positive = ['4', 0]; normalized['10'].inputs.negative = ['5', 0];
    assert.deepEqual(normalized, a.api, 'reference nodes/edges are the sole model-input variable');
    assert.equal(background.references[0].key, 'bg-land');
    assert.equal(toUIWorkflow(a.api, schemas).nodes.length, Object.keys(a.api).length);
});

test('diagnostic controls bound six submissions, two per arm, immutable seed and idempotent resume; no fake strength control', () => {
    const config = JSON.parse(readFileSync(resolve(ROOT, 'art/workflows/round3-controlled.json')));
    const state = { records: {} };
    const first = diagnosticSlot(config, state, 'no_reference');
    assert.equal(first.seed, 72785233836267); assert.equal(first.resume, false);
    state.records[first.slot] = { phase: 'submitted' };
    assert.equal(diagnosticSlot(config, state, 'no_reference').resume, true);
    assert.throws(() => diagnosticSlot(config, state, 'no_reference', 3), /at most two/);
    assert.throws(() => diagnosticSlot(config, state, 'non_animal_background', 2), /first repetition/);
    assert.throws(() => diagnosticSlot(config, state, 'invented'), /Unknown/);
    const skip = diagnosticSlot(config, state, 'dog_lower_strength');
    assert.equal(skip.skipped, true); assert.match(skip.reason, /no reference-strength parameter/);
    const full = { records: Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`saved-${i}`, {}])) };
    assert.throws(() => diagnosticSlot(config, full, 'no_reference'), /six-inference cap/);
    assert.deepEqual(Object.keys({ ...schemas.ReferenceLatent.input.required, ...schemas.ReferenceLatent.input.optional }).sort(), ['conditioning', 'latent']);
});

test('controlled non-animal reference requires human-approved backdrop bytes and disallows young or out-of-round keys', () => {
    assert.throws(() => readStyleProfile(ROOT, 'round3-white-none', 'land-03_young'), /does not permit/);
    assert.throws(() => readStyleProfile(ROOT, 'round3-white-background', 'land-09_adult'), /does not permit/);
    const root = sandbox();
    try {
        mkdirSync(resolve(root, 'art/workflows'), { recursive: true });
        copyFileSync(resolve(ROOT, 'art/workflows/round3-controlled.json'), resolve(root, 'art/workflows/round3-controlled.json'));
        assert.throws(() => readStyleProfile(root, 'round3-white-background', 'land-03_adult'), /Human-approved style reference/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('production cannot use a controlled method before successful visual selection or after controls change', () => {
    const root = sandbox();
    try {
        const profile = { id: 'round3-white-none', sha256: 'original-controls' };
        assert.throws(() => validateProductionSelection(root, profile), /successful, visually checked/);
        const folder = resolve(root, 'art/raw/comfy-experiments/round3-controlled-white-v1'); mkdirSync(folder, { recursive: true });
        const path = resolve(folder, 'state.json');
        writeFileSync(path, JSON.stringify({ selection: { status: 'FEASIBLE', profileId: profile.id, configSha256: profile.sha256 } }));
        assert.doesNotThrow(() => validateProductionSelection(root, profile));
        assert.throws(() => validateProductionSelection(root, { ...profile, sha256: 'changed-controls' }), /successful, visually checked/);
        assert.throws(() => validateProductionSelection(root, { ...profile, id: 'round3-white-background' }), /successful, visually checked/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('production style profile requires the exact human-approved dog pair and preserves all six original land prompts', () => {
    const profile = readStyleProfile(ROOT, 'approved-dogs-v1', 'land-03_adult');
    assert.deepEqual(profile.references.map(r => r.key), ['land-02_adult', 'land-02_young']);
    assert.throws(() => readStyleProfile(ROOT, '../escape', 'land-03_adult'), /Unknown style profile/);
    assert.throws(() => readStyleProfile(ROOT, profile.id, 'land-03_young'), /does not permit/);
    for (const key of profile.allowedKeys) {
        const item = prompts.find(p => keyOf(p) === key);
        const graph = makeWorkflow(item, styleRefs.slice(0, 2), 42, { styleProfile: profile });
        validateWorkflow(graph.api, schemas);
        assert.equal(graph.originalPrompt, item.prompt);
        assert.ok(graph.api['4'].inputs.text.endsWith(item.prompt));
        assert.match(graph.instruction, /Never transfer dog ears/);
        assert.equal(graph.api['21'].inputs.megapixels, 0.25);
        assert.equal(graph.api['26'].inputs.megapixels, 0.125);
        assert.equal(toUIWorkflow(graph.api, schemas, { version: graph.version }).extra.fhes.workflowVersion, graph.version);
    }
    const root = sandbox();
    try {
        mkdirSync(resolve(root, 'art/workflows'), { recursive: true });
        copyFileSync(resolve(ROOT, 'art/workflows/approved-dogs-v1.json'), resolve(root, 'art/workflows/approved-dogs-v1.json'));
        assert.throws(() => readStyleProfile(root, profile.id, 'land-03_adult'), /Human-approved style reference/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('human UI graph retains every API connection, sampler seed, widgets and output', () => {
    const api = makeWorkflow(prompts[0], styleRefs, 62026).api;
    const ui = toUIWorkflow(api, schemas);
    assert.equal(ui.nodes.length, Object.keys(api).length);
    const nodes = new Map(ui.nodes.map(n => [n.id, n]));
    assert.deepEqual(nodes.get(9).widgets_values, [62026, 'randomize']);
    for (const [linkId, origin, outputSlot, target, inputSlot, type] of ui.links) {
        const input = nodes.get(target).inputs[inputSlot];
        assert.equal(input.link, linkId);
        assert.equal(nodes.get(origin).outputs[outputSlot].type, type);
        assert.deepEqual(api[String(target)].inputs[input.name], [String(origin), outputSlot]);
    }
});

test('round cap, adult approval, approved originals, duplicate keys and trial-only young boundaries', () => {
    const c = ctx();
    assert.equal(selectKeys(c, undefined).length, 6);
    for (const budget of [0, -1, 7, 100, 1.5, NaN]) assert.throws(() => selectKeys(c, undefined, { budget }), /Budget/);
    assert.throws(() => selectKeys(c, undefined, { reprocess: true, retryFailed: true }), /not both/);
    assert.throws(() => selectKeys(c, ['land-02_young']), /Adult approval/);
    assert.deepEqual(selectKeys(c, PILOT_KEYS, { pairedTest: true }), PILOT_KEYS);
    assert.throws(() => selectKeys(c, ['land-03_young'], { pairedTest: true }), /Adult approval/);
    assert.throws(() => selectKeys(c, ['land-01_adult']), /protected/);
    assert.throws(() => selectKeys(c, ['bg-land', 'bg-land']), /Duplicate/);
    assert.throws(() => selectKeys(c, ['invented-dog']), /Unknown/);
    c.approved = [...approved, 'land-02_adult'];
    assert.deepEqual(selectKeys(c, ['land-02_young']), ['land-02_young']);
    c.state.items['bg-land'].attempt = 3;
    assert.deepEqual(selectKeys(c, ['bg-land']), []);
    assert.deepEqual(selectKeys(c, ['bg-land'], { reprocess: true }), ['bg-land']);
});

test('explicit pilot calibration preserves lifetime attempts and cannot silently renew its two-shot quota', () => {
    const root = sandbox();
    try {
        commitOutcome(root, { key: 'land-02_adult', status: 'pending', attempt: 3, failureKind: 'VISUAL_QC_FAIL' }, { phase: 'failed', runId: 'original-run' });
        beginCalibration(root, ['land-02_adult'], 'dog-revision-20261202', 'User requests adult proportions and spill correction');
        let state = JSON.parse(readFileSync(resolve(root, 'art/raw/pipeline-state.json')));
        assert.equal(state.items['land-02_adult'].attempt, 3);
        assert.equal(state.items['land-02_adult'].comfy.calibrationBudget, 2);
        assert.equal(JSON.parse(readFileSync(resolve(root, 'art/raw/comfy-calibrations/dog-revision-20261202/initial.json'))).state.items['land-02_adult'].comfy.runId, 'original-run');
        const c = ctx(); c.state = state;
        assert.deepEqual(selectKeys(c, ['land-02_adult']), ['land-02_adult']);
        commitOutcome(root, { key: 'land-02_adult', status: 'pending', attempt: 5 }, { ...state.items['land-02_adult'].comfy, phase: 'failed' });
        beginCalibration(root, ['land-02_adult'], 'dog-revision-20261202', 'Same command must not reset quota');
        state = JSON.parse(readFileSync(resolve(root, 'art/raw/pipeline-state.json'))); c.state = state;
        assert.equal(state.items['land-02_adult'].attempt, 5);
        assert.deepEqual(selectKeys(c, ['land-02_adult']), []);
        beginCalibration(root, ['land-02_adult'], 'dog-revision-new', 'Another explicitly authorized revision');
        assert.throws(() => beginCalibration(root, ['land-02_adult'], 'dog-revision-20261202', 'Re-use old revision'), /cannot renew/);
        assert.throws(() => beginCalibration(root, ['bg-land'], 'wrong-keys', 'Not a dog revision'), /two dog/);
        assert.throws(() => beginCalibration(root, ['land-02_young'], '../escape', 'Invalid revision'), /unique revision/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('interrupted jobs are resumed before any retry and failures require explicit retry', () => {
    const c = ctx();
    c.state.items['bg-land'].comfy = { phase: 'submitted', promptId: 'receipt' };
    c.state.items['bg-land'].failureKind = 'API_INTERRUPTED';
    assert.deepEqual(selectKeys(c, ['bg-land']), ['bg-land']);
    assert.throws(() => selectKeys(c, ['bg-land'], { retryFailed: true }), /Reconcile/);
    c.state.items['bg-land'].comfy.phase = 'failed';
    c.state.items['bg-land'].comfy.promptId = null;
    assert.deepEqual(selectKeys(c, ['bg-land']), []);
    assert.deepEqual(selectKeys(c, ['bg-land'], { retryFailed: true }), ['bg-land']);
});

test('checkpoint intent replays after partial legacy writes; CSV deduplicates and protected files remain identical', () => {
    const root = sandbox();
    try {
        const hashes = ['art/approved.json', 'src/data/art-manifest.js'].map(f => sha256File(resolve(root, f)));
        const opts = { key: 'bg-land', status: 'pending', attempt: 1, model: 'flux2-klein', failureKind: 'CUDA_OOM' };
        const metadata = { phase: 'failed', seed: 42, workflowVersion: 'v1', originalPrompt: prompts.find(p => keyOf(p) === 'bg-land').prompt };
        assert.throws(() => commitOutcome(root, opts, metadata, { afterRecord: () => { throw new Error('simulated power loss'); } }), /power loss/);
        assert.equal(existsSync(resolve(root, 'art/raw/comfy-transaction.json')), true);
        writeFileSync(resolve(root, 'art/raw/pipeline-state.json'), '{interrupted JSON');
        assert.equal(recoverTransaction(root), true);
        assert.equal(recoverTransaction(root), false);
        const state = JSON.parse(readFileSync(resolve(root, 'art/raw/pipeline-state.json')));
        assert.equal(state.items['bg-land'].failureKind, 'CUDA_OOM');
        assert.deepEqual(state.items['bg-land'].comfy, metadata);
        assert.equal(readFileSync(resolve(root, 'art/raw/generation-log.csv'), 'utf8').trim().split('\n').filter(l => l.startsWith('bg-land,')).length, 1);
        assert.deepEqual(['art/approved.json', 'src/data/art-manifest.js'].map(f => sha256File(resolve(root, f))), hashes);
        assert.throws(() => commitOutcome(root, { key: 'land-01_adult', status: 'pending' }, {}), /approved.json/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('generation lock never expires while its owning process is alive', () => {
    const root = sandbox();
    try {
        const lock = resolve(root, 'art/raw/generation.lock');
        acquireGenerationLock(lock);
        const past = new Date(Date.now() - 3 * 60 * 60_000);
        utimesSync(lock, past, past);
        assert.throws(() => acquireGenerationLock(lock), /Another generation/);
        releaseLock(lock);
        acquireGenerationLock(lock);
        releaseLock(lock);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('lost submit receipt is found in running queue or history; absent receipt is not invented', () => {
    const entry = [0, 'real-prompt-id', {}, { extra_pnginfo: { fhes: { runId: 'run-1' } } }, []];
    assert.equal(findSubmission({ queue_running: [entry], queue_pending: [] }, {}, 'run-1'), 'real-prompt-id');
    assert.equal(findSubmission({}, { 'history-id': { prompt: entry } }, 'run-1'), 'history-id');
    assert.equal(findSubmission({}, {}, 'run-1'), null);
});

test('local-only API transport and error classes work without GPU or external requests', async () => {
    assert.equal(localServer('http://127.0.0.1:8189'), 'http://127.0.0.1:8189');
    for (const url of ['https://cloud.example', 'http://user:secret@127.0.0.1', 'file:///tmp/a', 'http://127.0.0.1/path']) assert.throws(() => localServer(url), /local ComfyUI/);
    assert.equal(classifyError(new Error('CUDA out of memory')), 'CUDA_OOM');
    assert.equal(classifyError(new Error('load model: size mismatch')), 'MODEL_LOAD_ERROR');
    assert.equal(classifyError(new Error('fetch failed ECONNRESET')), 'API_INTERRUPTED');
    const server = createServer((req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/queue') res.end(JSON.stringify({ queue_running: [], queue_pending: [] }));
        else { res.statusCode = 400; res.end(JSON.stringify({ error: 'invalid workflow' })); }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    try {
        assert.deepEqual(await apiRequest(origin, '/queue'), { queue_running: [], queue_pending: [] });
        await assert.rejects(apiRequest(origin, '/prompt'), e => e.kind === 'VALIDATION_ERROR');
    } finally { await new Promise(resolveClose => server.close(resolveClose)); }
});

test('opt-in chroma matte preserves dark neutral body regions; default distance algorithm stays available', () => {
    const code = `
import importlib.util
from PIL import Image
spec=importlib.util.spec_from_file_location('qc','scripts/art-qc.py')
qc=importlib.util.module_from_spec(spec)
spec.loader.exec_module(qc)
image=Image.new('RGB',(128,128),(0,200,0))
for y in range(30,98):
    for x in range(30,98): image.putpixel((x,y),(90,120,20))
old=qc.remove_bg(image,(0,200,0))
new=qc.remove_bg_chroma(image,(0,200,0))
assert old.getpixel((64,64))[3] < 255
assert new.getpixel((64,64))[3] == 255
assert new.getpixel((0,0))[3] == 0
out,box=qc.fit_square_alpha(new)
assert out.size == (512,512)
assert out.getpixel((256,256))[3] == 255
assert not any(0<a<255 and g>max(r,b)+40 and g>100 for r,g,b,a in out.get_flattened_data())
print('PASS: original body preserved, transparent edge despilled')
`;
    const output = execFileSync(process.env.FHES_PYTHON || 'python', ['-c', code], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
    assert.match(output, /PASS/);
});

test('adaptive key matte removes muted green without cutting neutral fur; warm calibration preserves alpha, browns and blue hues', () => {
    const code = `
import importlib.util
from PIL import Image
spec=importlib.util.spec_from_file_location('qc','scripts/art-qc.py')
qc=importlib.util.module_from_spec(spec);spec.loader.exec_module(qc)
im=Image.new('RGB',(128,128),(103,183,102))
for y in range(30,98):
    for x in range(30,98): im.putpixel((x,y),(90,85,65))
matte=qc.remove_bg_chroma(im,(103,183,102))
assert matte.getpixel((0,0))[3] == 0
assert matte.getpixel((64,64))[3] == 255
assert matte.getchannel('A').getbbox() == (31,31,97,97)
for y in range(30,98):
    for x in range(30,98): im.putpixel((x,y),(120,145,105))
guarded=qc.remove_bg_chroma(im,(54,161,80),protect_warm=True)
assert guarded.getpixel((64,64))[3] == 255, 'green-lit cream muzzle must stay opaque'
assert guarded.getpixel((0,0))[3] == 0, 'background must still be transparent'
original=Image.new('RGBA',(32,32),(150,170,120,255))
mask=Image.new('RGBA',(32,32),(0,0,0,0))
for y in range(5,27):
    for x in range(5,27): mask.putpixel((x,y),(180,120,70,255))
mask.putpixel((16,16),(0,0,0,0))
fixed,filled=qc.restore_enclosed_foreground(original,mask)
assert filled == 1 and fixed.getpixel((16,16)) == (150,170,120,255)
assert fixed.getpixel((0,0))[3] == 0
colors=Image.new('RGBA',(4,1))
original=[(190,205,130,255),(180,110,60,255),(40,90,160,128),(220,220,220,255)]
for x,c in enumerate(original): colors.putpixel((x,0),c)
warm,count=qc.neutral_warm_despill(colors)
assert count == 1
assert warm.getpixel((0,0)) == (190,171,130,255)
for x in range(1,4): assert warm.getpixel((x,0)) == original[x]
assert warm.getchannel('A').tobytes() == colors.getchannel('A').tobytes()
print('PASS')
`;
    assert.match(execFileSync(process.env.FHES_PYTHON || 'python', ['-c', code], { cwd: ROOT, encoding: 'utf8' }), /PASS/);
    const dog = prompts.find(p => p.id === 'land-02' && p.stage === 'adult');
    const guided = makeWorkflow(dog, ['adult-dog.png', ...styleRefs], 123);
    validateWorkflow(guided.api, schemas);
    assert.equal(guided.api['21'].inputs.megapixels, 0.25);
    assert.equal(guided.api['26'].inputs.megapixels, 0.125);
    assert.match(guided.instruction, /FIRST reference is a proportional layout guide/);
    assert.equal(guided.originalPrompt, dog.prompt);
});

test('manifest-only generation preserves approved image bytes and excludes unapproved raw images', () => {
    const root = sandbox();
    try {
        const code = `
import importlib.util,sys
from pathlib import Path
from PIL import Image
spec=importlib.util.spec_from_file_location('process','scripts/art-process.py')
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
base=Path(sys.argv[1]);mod.ROOT=base;mod.RAW=base/'art/raw';mod.OUT=base/'assets/creatures';mod.MANIFEST=base/'src/data/art-manifest.js'
import json
(base/'art/approved.json').write_text(json.dumps({'approved':['land-01_adult','ocean-07_adult','tech-10_adult']}))
mod.OUT.mkdir(parents=True)
for name in ['land-01_adult','ocean-07_adult','tech-10_adult']:
    Image.new('RGB',(16,16),(190,80,60)).save(mod.OUT/(name+'.webp'),'WEBP')
    Image.new('RGB',(1024,1024),(0,255,0)).save(mod.RAW/(name+'.png'))
Image.new('RGB',(1024,1024),(0,255,0)).save(mod.RAW/'land-02_adult.png')
before={p.name:p.read_bytes() for p in mod.OUT.glob('*.webp')}
mod.main(manifest_only=True)
assert before == {p.name:p.read_bytes() for p in mod.OUT.glob('*.webp')}
text=mod.MANIFEST.read_text(encoding='utf-8')
assert all(('export const '+name) in text for name in ['ART_ASSETS','BACKDROPS','PROPS'])
assert "'land-01'" in text and "'land-02'" not in text
print('PASS: protected image bytes unchanged')
`;
        assert.match(execFileSync(process.env.FHES_PYTHON || 'python', ['-c', code, root], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }), /PASS/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('candidate files never activate production art or replace SVG fallback', () => {
    assert.equal(artUrl('not-a-catalog-item', 3), null, 'ids without approved art keep the SVG fallback');
    // Full catalog: every collectible has both an adult and a young figure.
    for (const item of CATALOG) {
        assert.equal(artUrl(item.id, 3), `assets/creatures/${item.id}_adult.webp`);
        assert.equal(artUrl(item.id, 0), `assets/creatures/${item.id}_young.webp`);
    }
    // Blocking-checklist reprocess: each repaired file is recorded with its exact hash.
    const reprocess = JSON.parse(readFileSync(resolve(ROOT, 'art/workflows/reprocess-blocking-20261208.json'), 'utf8')).items;
    const approvals = JSON.parse(readFileSync(resolve(ROOT, 'art/approved.json'), 'utf8')).approvals;
    assert.equal(Object.keys(reprocess).length, 11);
    for (const [key, rec] of Object.entries(reprocess)) {
        assert.equal(sha256File(resolve(ROOT, `assets/creatures/${key}.webp`)), rec.webpSha256, key);
        assert.equal(approvals[key].webpSha256, rec.webpSha256, key);
        assert.notEqual(rec.webpSha256, rec.reviewedWebpSha256, `${key} differs from the flagged reviewed bytes`);
    }
    assert.equal(artUrl('land-02', 0), 'assets/creatures/land-02_young.webp');
    assert.equal(artUrl('land-02', 3), 'assets/creatures/land-02_adult.webp');
    for (let i = 1; i <= 12; i++) {
        const id = `land-${String(i).padStart(2, '0')}`;
        assert.equal(artUrl(id, 3), `assets/creatures/${id}_adult.webp`);
    }
    for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12]) {
        const id = `ocean-${String(i).padStart(2, '0')}`;
        assert.equal(artUrl(id, 3), `assets/creatures/${id}_adult.webp`);
    }
});

test('human promotion checks exact raw and reviewed hashes, rejects unapproved requests and never re-encodes existing art', () => {
    const root = sandbox();
    try {
        const code = `
import importlib.util,sys,json,hashlib
from pathlib import Path
from PIL import Image
spec=importlib.util.spec_from_file_location('process','scripts/art-process.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
b=Path(sys.argv[1]);m.ROOT=b;m.RAW=b/'art/raw';m.OUT=b/'assets/creatures';m.MANIFEST=b/'src/data/art-manifest.js'
m.OUT.mkdir(parents=True)
key='land-02_adult';raw=m.RAW/(key+'.png');candidate=b/'assets/candidates'/ (key+'.webp')
Image.new('RGB',(1024,1024),(0,255,0)).save(raw)
image=Image.new('RGBA',(512,512),(180,100,50,255));image.putpixel((0,0),(0,0,0,0));image.save(candidate,'WEBP',lossless=True)
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
record={'approvedBy':'user','approvedOn':'2026-12-03','sourceCommit':'84f974d','rawSha256':digest(raw),'webpSha256':digest(candidate)}
approvals={'approved':[key],'approvals':{key:record}}
(b/'art/approved.json').write_text(json.dumps(approvals))
(b/'art/candidates.json').write_text(json.dumps({'candidates':[{'key':key,'webp':'assets/candidates/'+key+'.webp','rawSha256':digest(raw),'provenance':{'webpSha256':digest(candidate)},'validation':{'verify':'PASS','check-diff':'PASS'}}]}))
try:m.promote_candidates(['land-03_adult']);raise AssertionError('unapproved image accepted')
except ValueError as e:assert 'human approval' in str(e)
record['webpSha256']='0'*64;(b/'art/approved.json').write_text(json.dumps(approvals))
try:m.promote_candidates([key]);raise AssertionError('changed image accepted')
except ValueError as e:assert 'SHA-256 mismatch' in str(e)
assert not (m.OUT/(key+'.webp')).exists()
record['webpSha256']=digest(candidate);(b/'art/approved.json').write_text(json.dumps(approvals))
m.promote_candidates([key]);m.promote_candidates([key]);m.main()
assert (m.OUT/(key+'.webp')).read_bytes()==candidate.read_bytes()
assert "'land-02'" in m.MANIFEST.read_text()
print('PASS promotion, rejection, idempotence and original-byte preservation')
`;
        assert.match(execFileSync(process.env.FHES_PYTHON || 'python', ['-c', code, root], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }), /PASS promotion/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('human-approved backdrops promote exact opaque 20:9 bytes and reject a different aspect ratio', () => {
    const root = sandbox();
    try {
        const code = `
import importlib.util,sys,json,hashlib
from pathlib import Path
from PIL import Image
spec=importlib.util.spec_from_file_location('process','scripts/art-process.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
b=Path(sys.argv[1]);m.ROOT=b;m.RAW=b/'art/raw';m.OUT=b/'assets/creatures';m.MANIFEST=b/'src/data/art-manifest.js'
raw=m.RAW/'bg-land.png';candidate=b/'assets/candidates/bg-land.webp'
Image.new('RGB',(2048,1152),(100,160,70)).save(raw)
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def register(size):
    Image.new('RGB',size,(100,160,70)).save(candidate,'WEBP',quality=80)
    record={'approvedBy':'user','approvedOn':'2026-12-03','sourceCommit':'f2373aa','rawSha256':digest(raw),'webpSha256':digest(candidate)}
    (b/'art/approved.json').write_text(json.dumps({'approved':['bg-land'],'approvals':{'bg-land':record}}))
    (b/'art/candidates.json').write_text(json.dumps({'candidates':[{'key':'bg-land','webp':'assets/candidates/bg-land.webp','rawSha256':digest(raw),'provenance':{'webpSha256':digest(candidate)},'validation':{'verify':'PASS','check-diff':'PASS'}}]}))
register((1920,1080))
try:m.promote_candidates(['bg-land']);raise AssertionError('wrong aspect accepted')
except ValueError as e:assert 'expected reviewed' in str(e)
assert not (m.OUT/'bg-land.webp').exists()
register((1920,864));m.promote_candidates(['bg-land']);m.main(manifest_only=True)
assert (m.OUT/'bg-land.webp').read_bytes()==candidate.read_bytes()
assert 'export const BACKDROPS = Object.freeze(["land"])' in m.MANIFEST.read_text()
print('PASS exact backdrop promotion and aspect rejection')
`;
        assert.match(execFileSync(process.env.FHES_PYTHON || 'python', ['-c', code, root], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }), /PASS exact backdrop/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('registered ComfyUI candidates have matching bytes, provenance and successful admission checks', () => {
    const candidates = JSON.parse(readFileSync(resolve(ROOT, 'art/candidates.json'), 'utf8')).candidates;
    for (const candidate of candidates.filter(c => c.provenance?.model === 'flux2-klein-4b-fp8-reference')) {
        assert.equal(candidate.status, 'review_pending');
        assert.equal(candidate.manualReviewRequired, true);
        assert.equal(candidate.validation.verify, 'PASS');
        assert.equal(candidate.validation['check-diff'], 'PASS');
        assert.equal(sha256File(resolve(ROOT, candidate.webp)), candidate.provenance.webpSha256);
        assert.match(candidate.rawSha256, /^[a-f0-9]{64}$/);
        assert.equal(candidate.experimental, candidate.key === 'land-02_young');
        if (candidate.experimental) {
            assert.equal(candidate.useRestriction, 'paired_test_only_not_production');
            const adult = candidates.find(c => c.key === 'land-02_adult');
            if (adult) {
                const neutral = candidate.provenance.referenceHashes.find(r => r.pairedTestSource);
                if (neutral) assert.equal(neutral.pairedTestSourceSha256, adult.provenance.webpSha256);
                else assert.equal(candidate.provenance.referenceHashes[0].sha256, adult.rawSha256);
            }
        }
    }
});

test('a failed ComfyUI history entry is detected even when completed is false', async () => {
    const server = createServer((req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ receipt: { status: { completed: false, status_str: 'error', messages: [['execution_error', { exception_type: 'torch.cuda.OutOfMemoryError', exception_message: 'CUDA out of memory' }]] } } }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    try { await assert.rejects(waitForJob(origin, 'receipt', 1000, () => {}), e => classifyError(e) === 'CUDA_OOM'); }
    finally { await new Promise(resolveClose => server.close(resolveClose)); }
    await assert.rejects(apiRequest(origin, '/queue'), e => e.kind === 'API_INTERRUPTED');
});

test('a new output beneath an existing junction cannot escape the allowed workspace', () => {
    const root = sandbox();
    const outside = sandbox();
    try {
        const link = resolve(root, 'art/raw/junction');
        symlinkSync(outside, link, 'junction');
        assert.throws(() => assertWithinDir('art/raw/junction/new.png', root), /超出允許/);
        assert.equal(assertWithinDir('art/raw/inside/new.png', root), resolve(root, 'art/raw/inside/new.png'));
    } finally {
        rmSync(root, { recursive: true, force: true });
        rmSync(outside, { recursive: true, force: true });
    }
});

test('temporary fixture roots resolve system temp aliases before strict path comparisons', () => {
    const base = realpathSync(mkdtempSync(resolve(tmpdir(), 'fhes-temp-alias-')));
    try {
        const real = resolve(base, 'real'); mkdirSync(real);
        const alias = resolve(base, 'alias'); symlinkSync(real, alias, 'junction');
        const root = sandbox(alias);
        assert.equal(root, realpathSync(root), 'fixture root must use the canonical location, including macOS temp aliases');
        assert.equal(assertWithinDir('art/raw/inside/new.png', root), resolve(root, 'art/raw/inside/new.png'));
    } finally { rmSync(base, { recursive: true, force: true }); }
});

test('diagnostic lost receipt resumes one submission, records CUDA OOM and never blindly resubmits', async () => {
    const root = sandbox();
    let posted = null; let submissions = 0; let published = false;
    const server = createServer(async (req, res) => {
        if (req.method === 'POST' && req.url === '/prompt') {
            const chunks = []; for await (const chunk of req) chunks.push(chunk);
            posted = JSON.parse(Buffer.concat(chunks)); submissions++;
            req.socket.destroy(); return;
        }
        let value = {};
        if (req.url === '/queue') value = { queue_running: [], queue_pending: [] };
        else if (req.url === '/object_info') value = schemas;
        else if (req.url === '/object_info/LoadImage') value = { LoadImage: schemas.LoadImage };
        else if (req.url.startsWith('/history') && published) value = { receipt: {
            prompt: [0, 'receipt', posted.prompt, posted.extra_data],
            status: { completed: false, status_str: 'error', messages: [['execution_error', { exception_type: 'torch.cuda.OutOfMemoryError', exception_message: 'CUDA out of memory' }]] },
        } };
        res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value));
    });
    try {
        for (const dir of ['art/workflows', 'scripts', 'assets/creatures']) mkdirSync(resolve(root, dir), { recursive: true });
        for (const file of ['art/workflows/round3-controlled.json', 'art/workflows/models.lock.json', 'art/approved.json', 'art/prompts/PROMPTS.md', 'src/data/catalog.js', 'scripts/art-comfy-images.py']) copyFileSync(resolve(ROOT, file), resolve(root, file));
        const human = JSON.parse(readFileSync(resolve(root, 'art/approved.json'), 'utf8'));
        for (const key of human.approved) copyFileSync(resolve(ROOT, `assets/creatures/${key}.webp`), resolve(root, `assets/creatures/${key}.webp`));
        writeFileSync(resolve(root, 'art/raw/pipeline-state.json'), JSON.stringify(ctx().state));
        const approvalHash = sha256File(resolve(root, 'art/approved.json'));
        server.listen(0, '127.0.0.1'); await once(server, 'listening');
        const options = { arm: 'no_reference', server: `http://127.0.0.1:${server.address().port}` };
        await assert.rejects(runDiagnostic(root, options), e => classifyError(e) === 'API_INTERRUPTED');
        await assert.rejects(runDiagnostic(root, options), e => e.kind === 'SUBMISSION_AMBIGUOUS');
        published = true;
        await assert.rejects(runDiagnostic(root, options), e => classifyError(e) === 'CUDA_OOM');
        await assert.rejects(runDiagnostic(root, options), /already failed/);
        assert.equal(submissions, 1);
        const state = JSON.parse(readFileSync(resolve(root, 'art/raw/comfy-experiments/round3-controlled-white-v1/state.json'), 'utf8'));
        assert.equal(Object.keys(state.records).length, 1);
        assert.equal(state.records['no_reference-1'].promptId, 'receipt');
        assert.equal(state.records['no_reference-1'].failure.kind, 'CUDA_OOM');
        assert.equal(state.records['no_reference-1'].phase, 'failed');
        assert.equal(sha256File(resolve(root, 'art/approved.json')), approvalHash);
        assert.deepEqual(JSON.parse(readFileSync(resolve(root, 'art/candidates.json'), 'utf8')).candidates, []);
    } finally {
        if (server.listening) await new Promise(done => server.close(done));
        rmSync(root, { recursive: true, force: true });
    }
});

test('a stopped reference experiment does not relabel old rejected pixels as new production evidence', () => {
    const root = sandbox();
    try {
        mkdirSync(resolve(root, 'assets/creatures'));
        mkdirSync(resolve(root, 'art/raw/comfy-experiments/round3-controlled-white-v1'), { recursive: true });
        for (const key of ['land-02_adult', 'land-02_young']) copyFileSync(resolve(ROOT, `assets/creatures/${key}.webp`), resolve(root, `assets/creatures/${key}.webp`));
        const state = ctx().state;
        state.items['land-03_adult'] = { ...state.items['land-03_adult'], status: 'rejected', attempt: 1, comfy: { seconds: 11.79, qc: { technical_status: 'qc_pass' } } };
        writeFileSync(resolve(root, 'art/raw/pipeline-state.json'), JSON.stringify(state));
        writeFileSync(resolve(root, 'art/raw/comfy-experiments/round3-controlled-white-v1/state.json'), JSON.stringify({ records: {}, fixedSeed: 72785233836267, configSha256: 'a'.repeat(64), result: 'STOPPED_NO_FEASIBLE_METHOD' }));
        const code = `
import importlib.util,sys,json
from pathlib import Path
s=importlib.util.spec_from_file_location('images','scripts/art-comfy-images.py')
m=importlib.util.module_from_spec(s);s.loader.exec_module(m);m.ROOT=Path(sys.argv[1]);m.round3_sheets(batch=True)
r=json.loads((m.ROOT/'assets/candidates/round3-land-adults.json').read_text())
assert r['result']=='STOPPED_NO_FEASIBLE_METHOD' and len(r['entries'])==6
for e in r['entries']:
    assert e['status']=='NOT_VERIFIED' and e['qc']=='NOT_VERIFIED'
    assert e['seconds'] is None and e['webp'] is None and e['attempt']==0
print('PASS stopped-round evidence remains ungenerated')
`;
        assert.match(execFileSync(process.env.FHES_PYTHON || 'python', ['-c', code, root], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }), /PASS stopped-round/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('white connected matte preserves enclosed white highlights and pale colored foreground', () => {
    const code = `
import importlib.util
from PIL import Image,ImageDraw
s=importlib.util.spec_from_file_location('qc','scripts/art-qc.py')
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
im=Image.new('RGB',(100,100),'white');d=ImageDraw.Draw(im)
d.rectangle((15,15,85,85),fill=(170,100,50))
d.rectangle((30,30,45,45),fill='white')
d.rectangle((55,30,70,45),fill=(252,245,222))
d.rectangle((30,60,45,75),fill=(80,130,230))
before=im.tobytes();old=m.remove_bg(im,(255,255,255));new=m.remove_bg_white_connected(im,(255,255,255))
assert old.getpixel((37,37))[3]==0
for xy in [(37,37),(62,37),(37,67)]:assert new.getpixel(xy)==(*im.getpixel(xy),255)
assert new.getpixel((0,0))[3]==0 and new.getpixel((50,50))[3]==255
assert im.tobytes()==before
try:m.remove_bg_white_connected(im,(0,255,0));raise AssertionError('colored plate accepted')
except ValueError as e:assert 'neutral_white_plate' in str(e)
print('PASS white details retained; background removed; original immutable')
`;
    assert.match(execFileSync(process.env.FHES_PYTHON || 'python', ['-c', code], { cwd: ROOT, encoding: 'utf8' }), /PASS white details/);
});

test('white connected matte removes neutral ground contact shadow and leg-gap pocket while preserving upper pale cheeks', () => {
    const code = `
import importlib.util
from PIL import Image,ImageDraw
s=importlib.util.spec_from_file_location('qc','scripts/art-qc.py')
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
im=Image.new('RGB',(120,120),(254,255,255));d=ImageDraw.Draw(im)
# Upper pale cheek (neutral light gray in upper half, must survive)
d.rectangle((25,20,95,70),fill=(165,110,70))
d.rectangle((25,28,36,42),fill=(226,226,226))
# Enclosed white eye highlight (must survive)
d.rectangle((48,32,56,40),fill=(255,255,255))
# Two legs framing a pure-white gap (x=48..72, y=70..95) sealed by a neutral ground shadow (y=94..104)
d.rectangle((32,70,46,96),fill=(120,75,45))
d.rectangle((74,70,88,96),fill=(120,75,45))
d.rectangle((28,96,92,104),fill=(195,195,195))
out=m.remove_bg_white_connected(im,(254,255,255))
assert out.getpixel((60,100))[3]==0, 'ground shadow removed'
assert out.getpixel((60,82))[3]==0, 'white leg gap behind shadow bridge removed'
assert out.getpixel((52,36))[3]==255, 'enclosed white eye preserved'
assert out.getpixel((30,35))[3]==255, 'upper pale cheek preserved'
assert out.getpixel((39,85))[3]==255 and out.getpixel((81,85))[3]==255, 'legs preserved'
print('PASS ground shadow cleanup')
`;
    assert.match(execFileSync(process.env.FHES_PYTHON || 'python', ['-c', code], { cwd: ROOT, encoding: 'utf8' }), /PASS ground shadow cleanup/);
});

test('a complete model .part file survives a crash before rename without another download', () => {
    const code = `
import hashlib, importlib.util, tempfile
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('models','scripts/art-models.py')
models=importlib.util.module_from_spec(spec)
spec.loader.exec_module(models)
data=b'synthetic model artifact'
item={'destination':'vae/test.safetensors','repo':'synthetic/test','revision':'test','path':'test.safetensors','size':len(data),'sha256':hashlib.sha256(data).hexdigest()}
with tempfile.TemporaryDirectory(dir='art/raw') as folder:
    base=Path(folder).resolve()
    target=base/item['destination']
    target.parent.mkdir(parents=True)
    target.with_suffix('.safetensors.part').write_bytes(data)
    with patch('urllib.request.urlopen',side_effect=AssertionError('network must not be used')):
        models.download(item,base)
        models.download(item,base)
    assert target.read_bytes()==data
    assert not target.with_suffix('.safetensors.part').exists()
print('PASS complete partial recovery')
`;
    const output = execFileSync(process.env.FHES_PYTHON || 'python', ['-c', code], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
    assert.match(output, /PASS complete partial recovery/);
});
