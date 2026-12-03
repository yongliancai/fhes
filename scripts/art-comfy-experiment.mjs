// Explicit, resumable round-three reference experiment. No automatic loop or candidate approval.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { acquireGenerationLock, apiRequest, classifyError, commitOutcome, findSubmission, localServer, readStyleProfile, referencesFor, validationChecks, waitForJob } from './art-comfy.mjs';
import { assertWithinDir, releaseLock, ROOT, sha256File, writeJsonAtomic, writeTextAtomic } from './art-pipeline.mjs';
import { makeWorkflow, sha256, toUIWorkflow, validateWorkflow } from './art-comfy-workflow.mjs';

const CONFIG = 'art/workflows/round3-controlled.json';
const SESSION = 'art/raw/comfy-experiments/round3-controlled-white-v1';
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const py = (root, args) => execFileSync(process.env.FHES_PYTHON || 'python', args, { cwd: root, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' }, maxBuffer: 8 * 1024 * 1024 });

export function diagnosticSlot(config, state, arm, repetition = 1) {
    if (arm === 'dog_lower_strength') return { skipped: true, reason: config.thirdArm.reason };
    const profileId = Object.keys(config.profiles).find(id => config.profiles[id].arm === arm);
    if (!profileId) throw new Error('Unknown diagnostic arm');
    if (!Number.isInteger(repetition) || repetition < 1 || repetition > config.maxPerArm) throw new Error('Each arm permits at most two repetitions');
    const slot = `${arm}-${repetition}`;
    if (state.records[slot]) return { slot, profileId, resume: true, seed: config.fixedSeed };
    if (Object.keys(state.records).length >= config.maxTotalInferences) throw new Error('Diagnostic six-inference cap reached');
    if (repetition > 1 && !state.records[`${arm}-1`]) throw new Error('Complete the first repetition before requesting the second');
    return { slot, profileId, resume: false, seed: config.fixedSeed };
}

export async function runDiagnostic(root, { arm, repetition = 1, server: input } = {}) {
    const server = localServer(input);
    const lock = resolve(tmpdir(), `fhes-comfy-generation-${new URL(server).port || 80}.lock`);
    acquireGenerationLock(lock);
    let meta;
    let state;
    let stateFile;
    const persist = () => {
        writeJsonAtomic(resolve(root, meta.folder, 'metadata.json'), meta);
        state.records[meta.slot] = meta;
        writeJsonAtomic(stateFile, state);
    };
    try {
        const config = read(resolve(root, CONFIG));
        stateFile = resolve(root, SESSION, 'state.json');
        const protectedFiles = ['art/approved.json', 'src/data/art-manifest.js', 'src/data/catalog.js', 'art/prompts/prompts.json', 'art/prompts/PROMPTS.md', ...read(resolve(root, 'art/approved.json')).approved.map(key => `assets/creatures/${key}.webp`)];
        state = existsSync(stateFile) ? read(stateFile) : { configSha256: sha256File(resolve(root, CONFIG)), fixedSeed: config.fixedSeed, baselineItemAttempt: read(resolve(root, 'art/raw/pipeline-state.json')).items[config.diagnosticKey].attempt,
            historyBefore: Object.keys(await apiRequest(server, '/history?max_items=500')),
            protectedHashes: Object.fromEntries(protectedFiles.map(path => [path, sha256File(resolve(root, path))])), records: {}, skipped: {} };
        if (state.configSha256 !== sha256File(resolve(root, CONFIG)) || state.fixedSeed !== config.fixedSeed) throw new Error('Existing diagnostic controls are immutable; do not renew a quota by editing the preset');
        const request = diagnosticSlot(config, state, arm, repetition);
        if (request.skipped) {
            const schema = (await apiRequest(server, '/object_info/ReferenceLatent')).ReferenceLatent;
            const inputs = { ...schema.input.required, ...schema.input.optional };
            if ('strength' in inputs || 'weight' in inputs) throw new Error('Reference schema changed; review the protocol before using an unverified control');
            state.skipped[arm] = { status: 'SKIPPED / NOT_VERIFIED', reason: request.reason, actualInputs: Object.keys(inputs), schema };
            writeJsonAtomic(stateFile, state);
            return state.skipped[arm];
        }
        const approved = read(resolve(root, 'art/approved.json')).approved;
        if (!approved.includes('bg-land')) throw new Error('Promote the human-approved land backdrop before diagnostics');
        const item = read(resolve(root, 'art/prompts/prompts.json')).items.find(p => `${p.id}_${p.stage}` === config.diagnosticKey);
        const schemas = await apiRequest(server, '/object_info');
        if (request.resume) {
            meta = read(resolve(root, state.records[request.slot].folder, 'metadata.json'));
            if (meta.phase === 'complete') return meta;
            if (meta.phase === 'failed') throw new Error('This attempt already failed; inspect it before explicitly requesting the other allowed repetition');
        } else {
            const queue = await apiRequest(server, '/queue');
            if (queue.queue_running.length || queue.queue_pending.length) throw Object.assign(new Error('ComfyUI queue is busy'), { kind: 'SERVER_BUSY' });
            const profile = readStyleProfile(root, request.profileId, config.diagnosticKey);
            const refs = await referencesFor(root, server, item, approved, false, profile);
            schemas.LoadImage = (await apiRequest(server, '/object_info/LoadImage')).LoadImage;
            const graph = makeWorkflow(item, refs.map(r => r.image), config.fixedSeed, { styleProfile: profile });
            const runId = randomUUID();
            graph.api['13'].inputs.filename_prefix = `fhes/experiments/${request.slot}/${runId}`;
            validateWorkflow(graph.api, schemas);
            const model = read(resolve(root, 'art/workflows/models.lock.json'));
            meta = { version: 1, phase: 'prepared', slot: request.slot, arm, profileId: request.profileId,
                runId, promptId: null, key: config.diagnosticKey, seed: config.fixedSeed,
                folder: `${SESSION}/${request.slot}/${runId}`, generatedAt: new Date().toISOString(),
                originalPrompt: item.prompt, promptSha256: sha256(item.prompt), styleInstruction: graph.instruction,
                conditioningTextSha256: sha256(graph.api['4'].inputs.text), workflowSha256: sha256(JSON.stringify(graph.api)), workflowVersion: graph.version,
                styleProfile: { id: profile.id, sha256: profile.sha256 }, referenceHashes: refs,
                model: model.profile, modelHashes: Object.fromEntries(model.files.map(f => [f.destination, f.sha256])),
                width: graph.width, height: graph.height, steps: graph.steps, experimental: true, manualApproval: false };
            writeJsonAtomic(resolve(root, meta.folder, 'workflow.api.json'), graph.api);
            writeJsonAtomic(resolve(root, meta.folder, 'workflow.json'), toUIWorkflow(graph.api, schemas, { version: graph.version }));
            persist(); // Intent reaches disk before submission; an uncertain receipt is never blindly resubmitted.
        }
        if (!meta.promptId) {
            if (request.resume) {
                meta.promptId = findSubmission(await apiRequest(server, '/queue'), await apiRequest(server, '/history?max_items=500'), meta.runId);
                if (!meta.promptId) throw Object.assign(new Error('Uncertain diagnostic submission; manual reconciliation required'), { kind: 'SUBMISSION_AMBIGUOUS' });
            } else {
                const result = await apiRequest(server, '/prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
                    prompt: read(resolve(root, meta.folder, 'workflow.api.json')), client_id: meta.runId,
                    extra_data: { extra_pnginfo: { workflow: read(resolve(root, meta.folder, 'workflow.json')), fhes: { runId: meta.runId, key: meta.key, experiment: 'round3', arm, seed: meta.seed } } },
                }) });
                meta.promptId = result.prompt_id;
            }
            meta.phase = 'submitted'; persist();
        }
        const raw = resolve(root, meta.folder, 'raw.png');
        if (!existsSync(raw)) {
            const history = await waitForJob(server, meta.promptId, 30 * 60_000, () => {
                try { const value = Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits', '-i', '0'], { encoding: 'utf8', timeout: 5000 }).trim()); if (Number.isFinite(value)) meta.sampledPeakVramMiB = Math.max(meta.sampledPeakVramMiB || 0, value); } catch { /* Optional on other GPUs. */ }
            });
            const output = history.outputs['13'].images[0];
            const query = new URLSearchParams({ filename: output.filename, subfolder: output.subfolder || '', type: output.type || 'output' });
            const bytes = Buffer.from(await (await apiRequest(server, `/view?${query}`, {}, false)).arrayBuffer());
            if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('Diagnostic output is not PNG');
            writeTextAtomic(raw, bytes);
        }
        meta.seconds ??= Math.round((Date.now() - Date.parse(meta.generatedAt)) / 10) / 100;
        meta.rawSha256 = sha256File(raw); meta.phase = 'generated'; persist();
        meta.cutoutMethod = config.cutoutMethod;
        try { meta.qc = JSON.parse(py(root, ['scripts/art-qc.py', meta.key, '--raw', `${meta.folder}/raw.png`, '--out-dir', `${meta.folder}/qc`, '--cutout-method', config.cutoutMethod])); }
        catch (error) { meta.qc = JSON.parse(String(error.stdout || '{}')); }
        writeJsonAtomic(resolve(root, meta.folder, 'qc.json'), meta.qc);
        if (meta.qc.technical_status === 'qc_pass') meta.inspection = JSON.parse(py(root, ['scripts/art-comfy-images.py', 'inspect', meta.qc.webp_path]));
        meta.validation = validationChecks(root);
        if (Object.values(meta.validation).some(v => v !== 'PASS')) throw Object.assign(new Error('Diagnostic admission checks failed'), { kind: 'VALIDATION_CHECK_FAILED' });
        meta.phase = 'complete'; meta.engineeringReview = { status: 'NOT_VERIFIED', finalHumanApproval: false }; persist();
        return meta;
    } catch (error) {
        if (meta && meta.phase !== 'failed') { meta.failure = { kind: classifyError(error), message: error.message, at: new Date().toISOString() }; if (!['API_INTERRUPTED', 'SUBMISSION_AMBIGUOUS'].includes(meta.failure.kind)) meta.phase = 'failed'; persist(); }
        throw error;
    } finally { releaseLock(lock); }
}

export function recordEngineeringReview(root, slot, pass, reason) {
    const path = resolve(root, SESSION, 'state.json'); const state = read(path); const meta = state.records[slot];
    if (!meta || meta.phase !== 'complete') throw new Error('Completed experiment required');
    meta.engineeringReview = { status: pass ? 'SPECIES_STYLE_PASS' : 'SPECIES_OR_STYLE_FAIL', reviewer: 'assistant_visual_inspection', reason, finalHumanApproval: false };
    writeJsonAtomic(resolve(root, meta.folder, 'metadata.json'), meta); state.records[slot] = meta; writeJsonAtomic(path, state);
    return meta.engineeringReview;
}

export function adoptDiagnostic(root, slot) {
    const state = read(resolve(root, SESSION, 'state.json')); const source = state.records[slot];
    if (!source || source.phase !== 'complete' || source.qc?.technical_status !== 'qc_pass' || source.engineeringReview?.status !== 'SPECIES_STYLE_PASS') throw new Error('A technically and visually successful diagnostic is required');
    if (Object.values(state.records).some(m => m.phase !== 'complete')) throw new Error('Reconcile all diagnostic submissions before selecting a production method');
    if (state.selection && state.selection.runId !== source.runId) throw new Error('Production method already selected; do not silently switch it midway through a batch');
    if (read(resolve(root, 'art/approved.json')).approved.includes(source.key)) throw new Error('Approved original is protected');
    const pipeline = read(resolve(root, 'art/raw/pipeline-state.json')); const previous = pipeline.items[source.key];
    if (previous.comfy?.sourceExperiment?.runId === source.runId) return { alreadyAdopted: true };
    const original = read(resolve(root, 'art/prompts/prompts.json')).items.find(p => `${p.id}_${p.stage}` === source.key);
    if (source.originalPrompt !== original.prompt || sha256File(assertWithinDir(`${source.folder}/raw.png`, root)) !== source.rawSha256) throw new Error('Diagnostic source fingerprint mismatch');
    const folder = `art/raw/comfy-runs/${source.key}/adopt-${source.runId}`;
    for (const file of ['raw.png', 'workflow.api.json', 'workflow.json']) writeTextAtomic(resolve(root, folder, file), readFileSync(resolve(root, source.folder, file)));
    writeTextAtomic(assertWithinDir(original.file, root), readFileSync(resolve(root, source.folder, 'raw.png')));
    state.selection = { status: 'FEASIBLE', profileId: source.profileId, configSha256: state.configSha256, runId: source.runId, slot, engineeringReviewer: 'assistant_visual_inspection', finalHumanApproval: false };
    writeJsonAtomic(resolve(root, SESSION, 'state.json'), state);
    const meta = { ...source, folder, phase: 'generated', experimental: false, sourceExperiment: { slot, runId: source.runId, folder: source.folder }, attempt: state.baselineItemAttempt + Object.keys(state.records).length };
    delete meta.failure;
    writeJsonAtomic(resolve(root, folder, 'metadata.json'), meta);
    commitOutcome(root, { key: source.key, status: 'generated', attempt: meta.attempt, model: meta.model, failureKind: null }, meta);
    return { key: source.key, sourceExperiment: slot, newInference: false, action: 'run existing --reprocess to admit as review_pending; no human approval is implied' };
}

async function main() {
    const [command, ...args] = process.argv.slice(2); const flag = name => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
    const allowed = command === 'run' ? ['--arm', '--repetition', '--server'] : command === 'review' ? ['--slot', '--verdict', '--reason'] : ['--slot'];
    for (let i = 0; i < args.length; i += 2) if (!allowed.includes(args[i]) || args[i + 1] === undefined) throw new Error('Unknown or incomplete command option; diagnostic seed/settings are fixed');
    let result;
    if (command === 'run') result = await runDiagnostic(ROOT, { arm: flag('--arm'), repetition: Number(flag('--repetition') || 1), server: flag('--server') });
    else if (command === 'review') result = recordEngineeringReview(ROOT, flag('--slot'), flag('--verdict') === 'pass', flag('--reason'));
    else if (command === 'adopt') result = adoptDiagnostic(ROOT, flag('--slot'));
    else throw new Error('Use run --arm, review --slot --verdict --reason, or adopt --slot');
    console.log(JSON.stringify(result));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(JSON.stringify({ failureKind: classifyError(error), error: error.message })); process.exitCode = 1; });
