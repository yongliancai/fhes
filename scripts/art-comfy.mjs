import { execFileSync } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CATALOG } from '../src/data/catalog.js';
import { acquireLock, assertWithinDir, buildBatchPlan, executeRecord, keyOf, reconcileState, releaseLock, ROOT, sha256File, upsertCandidateJson, writeJsonAtomic, writeTextAtomic } from './art-pipeline.mjs';
import { makeWorkflow, MODEL_NAMES, sha256, toUIWorkflow, validateWorkflow, WORKFLOW_VERSION } from './art-comfy-workflow.mjs';

export const PILOT_KEYS = Object.freeze(['land-02_adult', 'land-02_young', 'bg-land']);
const readJson = (path, fallback) => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback;
const sleep = (ms) => new Promise(resolveSleep => setTimeout(resolveSleep, ms));
const python = () => process.env.FHES_PYTHON || 'python';
const runPython = (root, args) => execFileSync(python(), args, { cwd: root, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' }, maxBuffer: 4 * 1024 * 1024 });

export function localServer(value = 'http://127.0.0.1:8189') {
    const url = new URL(value);
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Only a local ComfyUI HTTP origin is allowed');
    return url.origin;
}

export function classifyError(error) {
    const text = `${error.kind || ''} ${error.message || ''} ${error.stack || ''}`;
    if (/out.of.memory|OutOfMemory|CUDA_OOM/i.test(text)) return 'CUDA_OOM';
    if (/model.*(?:load|missing)|load.*model|size mismatch|safetensor|Unavailable .*?(?:unet_name|clip_name|vae_name)/i.test(text)) return 'MODEL_LOAD_ERROR';
    if (/API_INTERRUPTED|fetch failed|ECONN|ETIMEDOUT|TimeoutError|AbortError|network/i.test(text)) return 'API_INTERRUPTED';
    return error.kind || 'EXECUTION_ERROR';
}

export function acquireGenerationLock(path) {
    if (existsSync(path)) {
        const owner = readJson(path, {});
        if (owner.hostname !== hostname() || !Number.isInteger(owner.pid)) throw new Error('Generation lock cannot be safely reclaimed');
        let live = true;
        try { process.kill(owner.pid, 0); } catch (error) { if (error.code === 'ESRCH') live = false; else throw error; }
        if (live) throw new Error(`Another generation is active (pid=${owner.pid})`);
        unlinkSync(path);
    }
    acquireLock(path);
    writeJsonAtomic(path, { pid: process.pid, hostname: hostname(), startedAt: new Date().toISOString() });
}

export async function apiRequest(server, path, options = {}, parse = true) {
    let response;
    try { response = await fetch(`${server}${path}`, { ...options, signal: AbortSignal.timeout(60_000) }); }
    catch (error) { throw Object.assign(new Error(`API_INTERRUPTED: ${path}: ${error.message}`), { kind: 'API_INTERRUPTED' }); }
    if (!response.ok) throw Object.assign(new Error(`ComfyUI HTTP ${response.status}: ${await response.text()}`), { kind: response.status === 400 ? 'VALIDATION_ERROR' : 'API_ERROR' });
    return parse ? response.json() : response;
}

function context(root) {
    const prompts = readJson(resolve(root, 'art/prompts/prompts.json')).items;
    const approved = readJson(resolve(root, 'art/approved.json')).approved;
    const candidates = readJson(resolve(root, 'art/candidates.json'), { candidates: [] }).candidates;
    const raw = resolve(root, 'art/raw');
    const statePath = resolve(raw, 'pipeline-state.json');
    const plan = buildBatchPlan(CATALOG, prompts, approved, candidates.map(c => typeof c === 'string' ? c : c.key));
    const { state } = reconcileState(readJson(statePath, {}), plan, raw, approved, candidates.map(c => typeof c === 'string' ? c : c.key));
    return { prompts, approved, candidates, raw, statePath, plan, state };
}

export function selectKeys(ctx, requested, { budget = 6, pairedTest = false, retryFailed = false, reprocess = false } = {}) {
    if (retryFailed && reprocess) throw new Error('Choose reprocess or retry-failed, not both');
    if (!Number.isInteger(budget) || budget < 1 || budget > 6) throw new Error('Budget must be an integer between 1 and 6');
    const keys = requested?.length ? requested : ctx.plan.all.map(slot => slot.key);
    if (new Set(keys).size !== keys.length) throw new Error('Duplicate requested keys');
    const selected = [];
    for (const key of keys) {
        const item = ctx.prompts.find(p => keyOf(p) === key);
        if (!item) throw new Error(`Unknown catalogue key: ${key}`);
        if (ctx.approved.includes(key)) {
            if (requested?.length) throw new Error(`Approved original is protected: ${key}`);
            continue;
        }
        const entry = ctx.state.items[key];
        const candidate = ctx.candidates.find(c => c.key === key);
        if (candidate && !candidate.experimental) continue;
        if (!entry?.comfy && ['generated', 'qc_pass', 'processed', 'review_pending', 'pushed', 'rejected'].includes(entry?.status) && !retryFailed) continue;
        const resumable = entry?.comfy && ['prepared', 'submitted', 'generated'].includes(entry.comfy.phase);
        const calibrationUsed = entry?.attempt - (entry?.comfy?.calibrationStartAttempt || 0);
        if (calibrationUsed >= (entry?.comfy?.calibrationBudget || 3) && !resumable && !reprocess) continue;
        if (entry?.failureKind && !retryFailed && !reprocess && !resumable) continue;
        if (item.stage === 'young' && !ctx.approved.includes(`${item.id}_adult`)) {
            if (!(pairedTest && key === 'land-02_young')) {
                if (requested?.length) throw new Error(`Adult approval required: ${item.id}_adult`);
                continue;
            }
        }
        if (candidate?.experimental && !ctx.approved.includes(`${item.id}_adult`) && entry?.comfy?.phase === 'done') continue;
        if (retryFailed && resumable) throw new Error(`Reconcile the existing submission before retrying: ${key}`);
        selected.push(key);
        if (selected.length === budget) break;
    }
    return selected;
}

// Intent is persisted before the legacy record updates CSV, state and candidates. Replaying
// the same intent converges after a crash between any two writes (upserts are idempotent).
export function commitOutcome(root, opts, metadata, { now = new Date().toISOString(), afterRecord } = {}) {
    if (readJson(resolve(root, 'art/approved.json'), { approved: [] }).approved.includes(opts.key)) throw new Error('Approved original in art/approved.json is protected');
    const raw = resolve(root, 'art/raw');
    const journal = resolve(raw, 'comfy-transaction.json');
    writeJsonAtomic(journal, { version: 1, opts, metadata, now });
    const statePath = resolve(raw, 'pipeline-state.json');
    if (existsSync(statePath)) writeTextAtomic(`${statePath}.previous`, readFileSync(statePath, 'utf8'));
    else writeJsonAtomic(`${statePath}.previous`, {});
    const result = executeRecord(root, opts, now);
    afterRecord?.();
    const state = readJson(statePath);
    state.items[opts.key].comfy = metadata;
    writeJsonAtomic(statePath, state);
    if (opts.promoteCandidate) {
        const path = resolve(root, 'art/candidates.json');
        const candidate = readJson(path).candidates.find(c => c.key === opts.key);
        upsertCandidateJson(path, { ...candidate, experimental: Boolean(metadata.experimental), useRestriction: metadata.experimental ? 'paired_test_only_not_production' : 'human_review_required', provenance: { model: metadata.model, workflowVersion: metadata.workflowVersion, styleProfile: metadata.styleProfile, seed: metadata.seed, generatedAt: metadata.generatedAt, seconds: metadata.seconds, width: metadata.width, height: metadata.height, promptSha256: metadata.promptSha256, workflowSha256: metadata.workflowSha256, modelHashes: metadata.modelHashes, referenceHashes: metadata.referenceHashes, rawSha256: metadata.rawSha256, webpSha256: metadata.webpSha256, sampledPeakVramMiB: metadata.sampledPeakVramMiB, attempt: metadata.attempt, calibrationId: metadata.calibrationId }, validation: metadata.validation }, now);
    }
    unlinkSync(journal);
    return result;
}

export function recoverTransaction(root) {
    const raw = resolve(root, 'art/raw');
    const journal = resolve(raw, 'comfy-transaction.json');
    if (!existsSync(journal)) return false;
    const transaction = readJson(journal);
    const statePath = resolve(raw, 'pipeline-state.json');
    try { readJson(statePath); } catch {
        JSON.parse(readFileSync(`${statePath}.previous`, 'utf8'));
        renameSync(statePath, `${statePath}.corrupt-${Date.now()}`);
        writeTextAtomic(statePath, readFileSync(`${statePath}.previous`, 'utf8'));
    }
    commitOutcome(root, transaction.opts, transaction.metadata, { now: transaction.now });
    return true;
}

export function validationChecks(root) {
    const logs = resolve(root, 'art/raw/validation');
    mkdirSync(logs, { recursive: true });
    const results = {};
    for (const name of ['verify', 'check-diff']) {
        try {
            const command = name === 'check-diff'
                ? [process.execPath, ['scripts/art-pipeline.mjs', 'check-diff']]
                : process.platform === 'win32'
                    ? [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm run verify']]
                    : ['npm', ['run', 'verify']];
            const output = execFileSync(command[0], command[1], { cwd: root, encoding: 'utf8', env: { ...process.env, FHES_PYTHON: python(), PYTHONUTF8: '1' }, maxBuffer: 8 * 1024 * 1024 });
            writeTextAtomic(resolve(logs, `${name}.log`), output);
            results[name] = 'PASS';
        } catch (error) {
            writeTextAtomic(resolve(logs, `${name}.log`), `${error.stdout || ''}\n${error.stderr || ''}`);
            results[name] = 'FAIL';
        }
    }
    return results;
}

async function uploadImage(root, server, file) {
    const path = assertWithinDir(file, root);
    const hash = sha256File(path);
    const form = new FormData();
    form.append('image', new Blob([readFileSync(path)], { type: 'image/png' }), `fhes-${hash}.png`);
    form.append('overwrite', 'false');
    const result = await apiRequest(server, '/upload/image', { method: 'POST', body: form });
    return { image: `${result.subfolder ? `${result.subfolder}/` : ''}${result.name}`, sha256: hash, source: file };
}

export function readStyleProfile(root, id, key) {
    if (!id) return undefined;
    const controlled = ['round3-white-none', 'round3-white-background'].includes(id);
    if (id !== 'approved-dogs-v1' && !controlled) throw new Error('Unknown style profile');
    const path = resolve(root, controlled ? 'art/workflows/round3-controlled.json' : `art/workflows/${id}.json`);
    const data = readJson(path);
    const profile = controlled ? { id, instruction: data.commonInstruction, references: data.profiles[id].references, allowedKeys: data.allowedKeys, arm: data.profiles[id].arm } : data;
    if (profile.id !== id || !profile.allowedKeys.includes(key)) throw new Error('Style profile does not permit this key');
    const approvals = readJson(resolve(root, 'art/approved.json'));
    for (const ref of profile.references) {
        if (!approvals.approved.includes(ref.key) || approvals.approvals?.[ref.key]?.approvedBy !== 'user') throw new Error(`Human-approved style reference required: ${ref.key}`);
        if (sha256File(resolve(root, `assets/creatures/${ref.key}.webp`)) !== ref.webpSha256 || approvals.approvals[ref.key].webpSha256 !== ref.webpSha256) throw new Error(`Style reference SHA-256 mismatch: ${ref.key}`);
    }
    return { ...profile, sha256: sha256File(path) };
}

export function validateProductionSelection(root, profile) {
    if (!profile?.id.startsWith('round3-white-')) return;
    const selected = readJson(resolve(root, 'art/raw/comfy-experiments/round3-controlled-white-v1/state.json'), {}).selection;
    if (selected?.status !== 'FEASIBLE' || selected.profileId !== profile.id || selected.configSha256 !== profile.sha256) throw new Error('Production requires the successful, visually checked diagnostic method');
}

export async function referencesFor(root, server, item, approved, pairedTest, styleProfile) {
    if (item.stage === 'young') {
        const key = `${item.id}_adult`;
        if (!approved.includes(key) && !(pairedTest && key === 'land-02_adult')) throw new Error(`Adult approval required: ${key}`);
        if (!approved.includes(key)) {
            const ref = JSON.parse(runPython(root, ['scripts/art-comfy-images.py', 'paired-reference']));
            const adult = { ...await uploadImage(root, server, ref.file), pairedTestSource: ref.source, pairedTestSourceSha256: ref.sourceSha256, referenceMatte: ref.referenceMatte, experimental: true };
            if (context(root).state.items[`${item.id}_young`]?.comfy?.calibrationId) {
                const guide = JSON.parse(runPython(root, ['scripts/art-comfy-images.py', 'proportion-guide', `${item.id}_young`]));
                return [{ ...await uploadImage(root, server, guide.file), guideSource: guide.source, guideSourceSha256: guide.sourceSha256, transform: guide.transform, guideOnly: true }, adult];
            }
            return [adult];
        }
        const webp = `assets/creatures/${key}.webp`;
        // Reference the exact reviewed color/matte, even when an older green-lit raw PNG exists.
        if (!existsSync(resolve(root, webp))) throw new Error(`Missing adult reference: ${key}`);
        const derived = `art/raw/style-references/${key}-approved.png`;
        runPython(root, ['-c', 'from PIL import Image;import sys;from pathlib import Path;p=Path(sys.argv[2]);p.parent.mkdir(parents=True,exist_ok=True);im=Image.open(sys.argv[1]).convert("RGBA");bg=Image.new("RGBA",im.size,(217,217,217,255));bg.alpha_composite(im);bg.convert("RGB").save(p)', webp, derived]);
        return [{ ...await uploadImage(root, server, derived), approvedSource: webp, approvedSourceSha256: sha256File(resolve(root, webp)), referenceMatte: '#D9D9D9' }];
    }
    const refs = JSON.parse(runPython(root, ['scripts/art-comfy-images.py', 'references', ...(styleProfile ? ['--style-profile', styleProfile.id] : [])]));
    const uploaded = [];
    if (item.id === 'land-02' && context(root).state.items['land-02_adult']?.comfy?.calibrationId) {
        const guide = JSON.parse(runPython(root, ['scripts/art-comfy-images.py', 'proportion-guide', 'land-02_adult']));
        uploaded.push({ ...await uploadImage(root, server, guide.file), guideSource: guide.source, guideSourceSha256: guide.sourceSha256, transform: guide.transform, guideOnly: true });
    }
    for (const ref of refs) uploaded.push({ ...await uploadImage(root, server, ref.file), approvedSource: ref.source, approvedSourceSha256: ref.sourceSha256, referenceMatte: ref.referenceMatte });
    return uploaded;
}

export function findSubmission(queue, history, runId) {
    const match = (entry) => entry?.[3]?.extra_pnginfo?.fhes?.runId === runId;
    const queued = [...(queue.queue_running || []), ...(queue.queue_pending || [])].find(match);
    if (queued) return queued[1];
    for (const [id, result] of Object.entries(history)) if (match(result.prompt)) return id;
    return null;
}

export async function waitForJob(server, promptId, timeoutMs, sample) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        sample();
        const history = await apiRequest(server, `/history/${encodeURIComponent(promptId)}`);
        const result = history[promptId];
        if (result?.status?.status_str === 'error' || result?.status?.completed) {
            if (result.status.status_str !== 'success') {
                const event = result.status.messages?.find(m => ['execution_error', 'execution_interrupted'].includes(m[0]));
                throw Object.assign(new Error(JSON.stringify(event || result.status)), { kind: 'EXECUTION_ERROR' });
            }
            return result;
        }
        await sleep(1000);
    }
    throw Object.assign(new Error('API_INTERRUPTED: job timeout; checkpoint retains promptId for resume'), { kind: 'API_INTERRUPTED' });
}

async function produce(root, server, key, { pairedTest, timeoutMs, retryFailed, reprocess, cutoutMethod = 'distance', styleProfile: profileId }, schemas) {
    const ctx = context(root);
    const item = ctx.prompts.find(p => keyOf(p) === key);
    if (ctx.approved.includes(key)) throw new Error(`Approved original is protected: ${key}`);
    const previous = ctx.state.items[key];
    const activeProfile = profileId || previous.comfy?.styleProfile?.id;
    if (activeProfile?.startsWith('round3-white-')) validateProductionSelection(root, readStyleProfile(root, activeProfile, key));
    let metadata = previous.comfy;
    const resume = metadata && (['prepared', 'submitted', 'generated'].includes(metadata.phase) || reprocess) && !retryFailed;
    let attempt = previous.attempt;
    let peak = metadata?.sampledPeakVramMiB ?? null;
    const sample = () => {
        try {
            const result = Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits', '-i', '0'], { encoding: 'utf8', timeout: 5000 }).trim());
            if (Number.isFinite(result)) peak = Math.max(peak ?? 0, result);
        } catch { /* Non-NVIDIA systems record no NVIDIA measurement. */ }
    };
    try {
        if (reprocess && (!metadata?.folder || !existsSync(resolve(root, metadata.folder, 'raw.png')))) throw Object.assign(new Error('Reprocessing requires an archived raw PNG'), { kind: 'MISSING_RAW' });
        if (!resume) {
            metadata = null;
            const queue = await apiRequest(server, '/queue');
            if (queue.queue_running.length || queue.queue_pending.length) throw Object.assign(new Error('ComfyUI queue is busy'), { kind: 'SERVER_BUSY' });
            attempt += 1;
            const styleProfile = readStyleProfile(root, profileId, key);
            const refs = await referencesFor(root, server, item, ctx.approved, pairedTest, styleProfile);
            schemas.LoadImage = (await apiRequest(server, '/object_info/LoadImage')).LoadImage;
            const seed = randomInt(2 ** 48 - 1);
            const graph = makeWorkflow(item, refs.map(r => r.image), seed, { styleProfile });
            const runId = randomUUID();
            graph.api['13'].inputs.filename_prefix = `fhes/${key}/${runId}`;
            validateWorkflow(graph.api, schemas);
            const folder = `art/raw/comfy-runs/${key}/${runId}`;
            const modelLock = readJson(resolve(root, 'art/workflows/models.lock.json'));
            metadata = {
                version: 1, phase: 'prepared', runId, promptId: null, seed,
                model: modelLock.profile, modelHashes: Object.fromEntries(modelLock.files.map(f => [f.destination, f.sha256])),
                workflowVersion: graph.version, workflowSha256: sha256(JSON.stringify(graph.api)),
                styleProfile: styleProfile ? { id: styleProfile.id, sha256: styleProfile.sha256 } : undefined,
                originalPrompt: item.prompt, promptSha256: sha256(item.prompt), styleInstruction: graph.instruction,
                referenceHashes: refs, generatedAt: new Date().toISOString(),
                width: graph.width, height: graph.height, steps: graph.steps, folder,
                experimental: item.stage === 'young' && !ctx.approved.includes(`${item.id}_adult`),
                attempt, calibrationId: previous.comfy?.calibrationId,
                calibrationStartAttempt: previous.comfy?.calibrationStartAttempt,
                calibrationBudget: previous.comfy?.calibrationBudget,
            };
            writeJsonAtomic(resolve(root, folder, 'workflow.api.json'), graph.api);
            writeJsonAtomic(resolve(root, folder, 'workflow.json'), toUIWorkflow(graph.api, schemas, { version: graph.version }));
            writeJsonAtomic(resolve(root, folder, 'metadata.json'), metadata);
            commitOutcome(root, { key, status: 'generating', attempt, model: metadata.model, failureKind: null }, metadata);
        }
        const graph = readJson(resolve(root, metadata.folder, 'workflow.api.json'));
        if (metadata.phase === 'prepared' && !metadata.promptId) {
            if (resume) {
                const queue = await apiRequest(server, '/queue');
                const history = await apiRequest(server, '/history?max_items=500');
                metadata.promptId = findSubmission(queue, history, metadata.runId);
                if (!metadata.promptId) throw Object.assign(new Error('Submission receipt missing; cannot prove whether the server accepted it. Manual reconciliation required, no automatic resubmit.'), { kind: 'SUBMISSION_AMBIGUOUS' });
            } else {
                const ui = readJson(resolve(root, metadata.folder, 'workflow.json'));
                const result = await apiRequest(server, '/prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: graph, client_id: metadata.runId, extra_data: { extra_pnginfo: { workflow: ui, fhes: { runId: metadata.runId, key, workflowVersion: metadata.workflowVersion } } } }) });
                metadata.promptId = result.prompt_id;
            }
            metadata.phase = 'submitted';
            commitOutcome(root, { key, status: 'generating', attempt, model: metadata.model, failureKind: null }, metadata);
        }
        if (!existsSync(resolve(root, metadata.folder, 'raw.png'))) {
            const history = await waitForJob(server, metadata.promptId, timeoutMs, sample);
            const image = history.outputs['13']?.images?.[0];
            if (!image) throw new Error('No SaveImage output');
            const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '', type: image.type || 'output' });
            const response = await apiRequest(server, `/view?${query}`, {}, false);
            const png = Buffer.from(await response.arrayBuffer());
            if (!png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('Output is not a PNG');
            writeTextAtomic(resolve(root, metadata.folder, 'raw.png'), png);
        }
        const rawFile = resolve(root, metadata.folder, 'raw.png');
        if (readJson(resolve(root, 'art/approved.json')).approved.includes(key)) throw new Error('Approved original is protected');
        writeTextAtomic(resolve(root, item.file), readFileSync(rawFile));
        metadata.rawSha256 = sha256File(rawFile);
        metadata.seconds ??= Math.round((Date.now() - Date.parse(metadata.generatedAt)) / 10) / 100;
        metadata.sampledPeakVramMiB = peak;
        metadata.phase = 'generated';
        commitOutcome(root, { key, status: 'generated', attempt, model: metadata.model, failureKind: null }, metadata);
        let qc;
        metadata.qcScriptSha256 = sha256File(resolve(root, 'scripts/art-qc.py'));
        metadata.cutoutMethod = cutoutMethod;
        try { qc = JSON.parse(runPython(root, ['scripts/art-qc.py', key, '--cutout-method', cutoutMethod])); }
        catch (error) { qc = JSON.parse(String(error.stdout || '{}')); }
        const qcPath = `${metadata.folder}/qc.json`;
        writeJsonAtomic(resolve(root, qcPath), qc);
        metadata.qc = qc;
        metadata.validation = validationChecks(root);
        if (qc.technical_status !== 'qc_pass') throw Object.assign(new Error(JSON.stringify(qc.issues)), { kind: 'QC_FAIL' });
        if (metadata.validation.verify !== 'PASS' || metadata.validation['check-diff'] !== 'PASS') throw Object.assign(new Error('Candidate cannot be promoted until verify and check-diff pass'), { kind: 'VALIDATION_CHECK_FAILED' });
        const inspection = JSON.parse(runPython(root, ['scripts/art-comfy-images.py', 'inspect', qc.webp_path]));
        metadata.inspection = inspection;
        if (item.type !== 'backdrop' && (!inspection.transparentFraction || inspection.greenFringePixels > 0)) throw Object.assign(new Error('Transparent candidate has visible green fringe or no transparency'), { kind: 'CUTOUT_QC_FAIL' });
        metadata.webpSha256 = inspection.sha256;
        if (metadata.failure) {
            metadata.recoveredFailures = [...(metadata.recoveredFailures || []), metadata.failure];
            delete metadata.failure;
        }
        metadata.phase = 'done';
        writeJsonAtomic(resolve(root, metadata.folder, 'metadata.json'), metadata);
        commitOutcome(root, { key, status: 'review_pending', attempt, model: metadata.model, qcJsonPath: qcPath, promoteCandidate: true }, metadata);
        return { key, status: 'review_pending', experimental: metadata.experimental, seconds: metadata.seconds, sampledPeakVramMiB: peak, webp: qc.webp_path };
    } catch (error) {
        const kind = classifyError(error);
        const rejectedWebp = resolve(root, `assets/candidates/${key}.webp`);
        if (metadata?.folder && existsSync(rejectedWebp) && !context(root).candidates.some(c => c.key === key)) {
            renameSync(rejectedWebp, resolve(root, metadata.folder, 'candidate-rejected.webp'));
        }
        if (metadata?.folder) {
            metadata.failure = { kind, message: error.message, at: new Date().toISOString() };
            metadata.sampledPeakVramMiB = peak;
            writeJsonAtomic(resolve(root, metadata.folder, 'metadata.json'), metadata);
            const waiting = ['API_INTERRUPTED', 'SUBMISSION_AMBIGUOUS'].includes(kind);
            if (!waiting) metadata.phase = 'failed';
            commitOutcome(root, { key, status: kind.endsWith('QC_FAIL') || kind === 'QC_FAIL' ? 'qc_fail' : 'pending', attempt, model: metadata.model, failureKind: kind, error: error.message }, metadata);
        } else {
            const model = 'flux2-klein-4b-fp8-reference';
            commitOutcome(root, { key, status: 'pending', attempt, model, failureKind: kind, error: error.message }, { phase: 'failed', model, workflowVersion: WORKFLOW_VERSION, originalPrompt: item.prompt, promptSha256: sha256(item.prompt), failure: { kind, message: error.message } });
        }
        return { key, status: 'failed', failureKind: kind, error: error.message };
    }
}

export async function exportWorkflows(root, server, profileId) {
    const ctx = context(root);
    const schemas = await apiRequest(server, '/object_info');
    const targets = profileId ? [['character', 'land-03_adult']] : [['character', 'land-02_adult'], ['background', 'bg-land'], ['young', 'land-02_young']];
    for (const [kind, key] of targets) {
        const item = ctx.prompts.find(p => keyOf(p) === key);
        // The young graph is exported after the adult trial exists; it is clearly marked experimental.
        if (kind === 'young' && !existsSync(resolve(root, 'art/raw/land-02_adult.png'))) continue;
        const styleProfile = readStyleProfile(root, profileId, key);
        const refs = await referencesFor(root, server, item, ctx.approved, kind === 'young', styleProfile);
        schemas.LoadImage = (await apiRequest(server, '/object_info/LoadImage')).LoadImage;
        const graph = makeWorkflow(item, refs.map(r => r.image), 6202601, { styleProfile });
        validateWorkflow(graph.api, schemas);
        writeJsonAtomic(resolve(root, `art/workflows/fhes-${kind}.api.json`), graph.api);
        writeJsonAtomic(resolve(root, `art/workflows/fhes-${kind}.json`), toUIWorkflow(graph.api, schemas, { version: graph.version }));
    }
}

export async function runRound(root, options = {}) {
    const server = localServer(options.server);
    const globalLock = resolve(tmpdir(), `fhes-comfy-generation-${new URL(server).port || 80}.lock`);
    acquireGenerationLock(globalLock);
    try {
        runPython(root, ['-c', 'from PIL import features; import PIL; assert PIL.__version__ == "13.0.0", "Install scripts/requirements-art.txt"; assert features.check("webp"), "Pillow requires WebP support"']);
        recoverTransaction(root);
        const ctx = context(root);
        const selected = selectKeys(ctx, options.keys, options);
        const schemas = await apiRequest(server, '/object_info');
        const results = [];
        for (const key of selected) {
            const result = await produce(root, server, key, { timeoutMs: 30 * 60_000, ...options }, schemas);
            results.push(result);
            console.log(JSON.stringify(result));
            if (['CUDA_OOM', 'MODEL_LOAD_ERROR', 'API_INTERRUPTED', 'SUBMISSION_AMBIGUOUS', 'VALIDATION_CHECK_FAILED', 'SERVER_BUSY'].includes(result.failureKind)) break;
        }
        writeJsonAtomic(resolve(root, 'art/raw/comfy-last-round.json'), { at: new Date().toISOString(), results });
        return results;
    } finally { releaseLock(globalLock); }
}

export function rejectCandidate(root, key, reason) {
    const ctx = context(root);
    if (ctx.approved.includes(key)) throw new Error('Approved original is protected');
    const entry = ctx.state.items[key];
    if (!entry?.comfy?.folder) throw new Error('No ComfyUI attempt to reject');
    const path = resolve(root, 'art/candidates.json');
    const doc = readJson(path);
    writeJsonAtomic(path, { ...doc, candidates: doc.candidates.filter(c => c.key !== key), updatedAt: new Date().toISOString() });
    const webp = resolve(root, `assets/candidates/${key}.webp`);
    if (existsSync(webp)) renameSync(webp, assertWithinDir(`${entry.comfy.folder}/visual-rejected.webp`, root));
    const metadata = { ...entry.comfy, phase: 'failed', failure: { kind: 'VISUAL_QC_FAIL', message: reason, at: new Date().toISOString() } };
    writeJsonAtomic(resolve(root, metadata.folder, 'metadata.json'), metadata);
    commitOutcome(root, { key, status: 'rejected', attempt: entry.attempt, model: metadata.model, failureKind: 'VISUAL_QC_FAIL', error: reason }, metadata);
}

// Explicit user-requested revision: preserve lifetime attempts and immutable old runs.
// Never automatically renew a quota or re-use an old calibration id to obtain retries.
export function beginCalibration(root, keys, revision, reason) {
    if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(revision || '') || !reason?.trim()) throw new Error('Calibration requires a unique revision and reason');
    if (!keys?.length || keys.length > 2 || new Set(keys).size !== keys.length || keys.some(k => !['land-02_adult', 'land-02_young'].includes(k))) throw new Error('Calibration is limited to the two dog pilot keys');
    recoverTransaction(root);
    const ctx = context(root);
    for (const key of keys) {
        if (ctx.approved.includes(key)) throw new Error('Approved original is protected');
        if (['prepared', 'submitted', 'generated'].includes(ctx.state.items[key]?.comfy?.phase)) throw new Error(`Reconcile the existing submission before calibration: ${key}`);
    }
    const snapshot = resolve(root, `art/raw/comfy-calibrations/${revision}/initial.json`);
    if (!existsSync(snapshot)) writeJsonAtomic(snapshot, { revision, reason, at: new Date().toISOString(), keys, state: ctx.state, candidates: readJson(resolve(root, 'art/candidates.json')), csv: existsSync(resolve(root, 'art/raw/generation-log.csv')) ? readFileSync(resolve(root, 'art/raw/generation-log.csv'), 'utf8') : '' });
    const original = readJson(snapshot);
    if (JSON.stringify(original.keys) !== JSON.stringify(keys)) throw new Error('Calibration id is already bound to a different key list');
    for (const key of keys) {
        let current = context(root);
        if (current.state.items[key].comfy?.calibrationId === revision) continue;
        if (current.state.items[key].attempt !== original.state.items[key].attempt) throw new Error('Old calibration id cannot renew an attempt quota');
        if (current.candidates.some(c => c.key === key)) rejectCandidate(root, key, reason);
        current = context(root);
        const entry = current.state.items[key];
        commitOutcome(root, { key, status: 'pending', attempt: entry.attempt, model: entry.comfy?.model, failureKind: null }, {
            phase: 'calibration_ready', calibrationId: revision, calibrationStartAttempt: entry.attempt,
            calibrationBudget: 2, previousRunId: entry.comfy?.runId, reason,
        });
    }
}

async function main() {
    const command = process.argv[2] || 'dry-run';
    const args = process.argv.slice(3);
    const flag = (name) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
    const options = {
        server: localServer(flag('--server')), budget: Number(flag('--budget') || 6),
        keys: args.includes('--pilot') ? PILOT_KEYS : flag('--keys')?.split(','),
        pairedTest: args.includes('--paired-test'), retryFailed: args.includes('--retry-failed'),
        reprocess: args.includes('--reprocess'), cutoutMethod: flag('--cutout-method') || 'distance', styleProfile: flag('--style-profile'),
    };
    if (command === 'dry-run') console.log(JSON.stringify({ selected: selectKeys(context(ROOT), options.keys, options), models: MODEL_NAMES, workflowVersion: WORKFLOW_VERSION }, null, 2));
    else if (command === 'export') await exportWorkflows(ROOT, options.server, options.styleProfile);
    else if (command === 'run') {
        if (!options.keys?.length) throw new Error('Specify --pilot or --keys explicitly; whole-catalogue generation is never implicit');
        const results = await runRound(ROOT, options);
        if (results.some(r => r.status === 'failed')) process.exitCode = 1;
    } else if (command === 'recover') recoverTransaction(ROOT);
    else if (command === 'calibrate') {
        const lock = resolve(tmpdir(), `fhes-comfy-generation-${new URL(options.server).port || 80}.lock`);
        acquireGenerationLock(lock);
        try { beginCalibration(ROOT, options.keys, flag('--revision'), flag('--reason')); } finally { releaseLock(lock); }
    }
    else if (command === 'reject') {
        if (!flag('--key') || !flag('--reason')) throw new Error('reject requires --key and --reason');
        const lock = resolve(tmpdir(), `fhes-comfy-generation-${new URL(options.server).port || 80}.lock`);
        acquireGenerationLock(lock);
        try { rejectCandidate(ROOT, flag('--key'), flag('--reason')); } finally { releaseLock(lock); }
    }
    else throw new Error(`Unknown command: ${command}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main().catch(error => { console.error(JSON.stringify({ ok: false, failureKind: classifyError(error), error: error.message })); process.exitCode = 1; });
}
