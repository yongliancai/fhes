import { createHash } from 'node:crypto';

export const WORKFLOW_VERSION = 'fhes-flux2-klein-reference-v5';
export const MODEL_NAMES = Object.freeze({
    diffusion: 'flux-2-klein-4b-fp8.safetensors',
    encoder: 'qwen_3_4b_fp8_mixed.safetensors',
    vae: 'flux2-klein-vae.safetensors',
});
export const STYLE_INSTRUCTIONS = Object.freeze({
    character: 'The reference images show only the shared FHES collectible figure art direction: matte soft vinyl, soft upper-left studio light, sculpted detail, expressive eyes, and three-quarter left-facing camera. Transfer that art direction to the single subject described above. Do not reproduce the reference species, robot, accessories, or multiple figures. Follow the original subject, colors, age, pose, and flat key background specified above.',
    young: 'Use the adult reference only to preserve this same individual species, colors, markings and facial identity as described above. Rebuild the silhouette as a visibly younger, smaller, rounder baby with a head near half its total height and age-appropriate proportions for that species. Choose a different natural pose. Do not trace, shrink, or copy the adult pose. Retain the requested left-facing three-quarter camera and flat key background.',
    background: 'The reference figures define material rendering and soft lighting only. Generate only the empty miniature environment described above. Do not place any reference subject, character, animal, creature, robot, person, statue, toy figure, text, or logo anywhere in the scene. Keep the specified ground activity area open and unobstructed across the center and lower scene, including after the wide crop.',
    prop: 'The reference figures define the shared matte vinyl material, sculpted detail and soft upper-left lighting only. Generate exactly the single prop described above, with no reference figure, character, creature or text. Keep the entire object visible and follow the original flat key background.',
});
// Pilot calibration is separate from the immutable catalogue prompts.
export const PILOT_CALIBRATION = Object.freeze({
    'land-02_adult': 'This is a fully GROWN dog, not a puppy. Deliberately rebuild adult anatomy: a SMALLER head, crown-to-chin about 30-33 percent of the complete crown-to-paws height, a substantial longer torso, deeper adult chest and sturdy longer legs. The body and legs together occupy about TWO THIRDS of total height. Do not use the oversized baby head or enormous baby eyes of the style references. Keep expressive friendly eyes, floppy ears, warm brown fur, a cream muzzle and chest, and a genuinely SHORT stub tail. Calm standing pose with all four anatomically correct dog legs visible. Color and lighting: warm brown fur and warm ivory cream (#F5E1B8), neutral WHITE studio illumination only. The green background is a separately composited UNLIT key plate: absolutely no green bounce light, no green reflections, no lime/yellow-green tint in the muzzle, chest, eyes, paws or shadows. Matte vinyl, no colored floor, no floor shadow.',
    'land-02_young': 'Preserve the referenced dog identity but rebuild the baby proportions precisely: crown-to-chin head height about 45-50 percent of total seated crown-to-paws height, compact ROUND torso, short stubby legs, floppy ears and a SHORT stub tail. The head must be clearly larger relative to its body than the new adult head, without consuming more than half the figure height. Different pose: puppy SITS on its haunches with one front paw playfully lifted and the other front paw down. Four anatomically correct limbs. Warm brown fur, warm ivory cream muzzle and chest (#F5E1B8), neutral WHITE studio illumination only. Treat the green background as a separate UNLIT composited key plate: no green bounce, green reflection or lime/yellow-green discoloration anywhere on the dog. Matte vinyl, no floor shadow.',
});
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function makeWorkflow(item, references, seed, { width, height, steps = 4, styleProfile } = {}) {
    const controlled = ['round3-white-none', 'round3-white-background'].includes(styleProfile?.id);
    if (references.length < 1 && !(controlled && styleProfile.id === 'round3-white-none')) throw new Error('A real reference image is required');
    const kind = item.type === 'backdrop' ? 'background' : item.stage === 'young' ? 'young' : item.type === 'prop' ? 'prop' : 'character';
    const w = width ?? (kind === 'background' ? 2048 : 1024);
    const h = height ?? (kind === 'background' ? 1152 : 1024);
    if (!Number.isSafeInteger(seed) || seed < 0) throw new Error('Invalid seed');
    if (![w, h].every(n => Number.isInteger(n) && n >= 1024 && n % 16 === 0)) throw new Error('Output must be at least 1024px and divisible by 16');
    if (kind !== 'background' && w !== h) throw new Error('Characters and props require square generation');
    const target = item.prompt.split('. ')[0];
    const guided = item.id === 'land-02' && ((kind === 'character' && references.length === 4) || (kind === 'young' && references.length === 2));
    const task = guided
        ? `The FIRST reference is a proportional layout guide for this exact requested dog. Preserve its head SIZE relative to its body, its silhouette and pose. Re-render it seamlessly as one coherent matte vinyl figure, repairing the neck transition. Do NOT enlarge the head. ${kind === 'young' ? 'The SECOND reference is the same individual adult dog: preserve that adult identity, brown fur and cream markings, while retaining the FIRST reference BABY proportions and seated pose.' : 'The other three images provide MATERIAL STYLE ONLY, not anatomy, identity or head size.'} Requested subject: ${target}.`
        : kind === 'young'
        ? `Transform the referenced adult into its BABY form, preserving identity but changing proportions and pose. Requested subject: ${target}.`
        : kind === 'background'
            ? `Create a completely EMPTY environment. Remove and exclude ALL reference figures. Requested environment: ${target}.`
            : `Replace ALL reference subjects with exactly ONE newly designed requested subject. Do not retain the cat, turtle or robot from the style references. Requested subject: ${target}.`;
    const key = item.type === 'character' ? `${item.id}_${item.stage}` : item.id;
    if (styleProfile && ((!controlled && styleProfile.id !== 'approved-dogs-v1') || !styleProfile.allowedKeys.includes(key) || references.length !== styleProfile.references.length)) throw new Error('Style profile does not permit this key or reference count');
    const instruction = styleProfile ? `${styleProfile.instruction} Requested subject: ${target}.` : [task, PILOT_CALIBRATION[key], STYLE_INSTRUCTIONS[kind]].filter(Boolean).join(' ');
    const nodes = {
        '1': { class_type: 'UNETLoader', inputs: { unet_name: MODEL_NAMES.diffusion, weight_dtype: 'default' } },
        '2': { class_type: 'CLIPLoader', inputs: { clip_name: MODEL_NAMES.encoder, type: 'flux2', device: 'default' } },
        '3': { class_type: 'VAELoader', inputs: { vae_name: MODEL_NAMES.vae } },
        '4': { class_type: 'CLIPTextEncode', inputs: { text: controlled ? `Original FHES prompt (unchanged):\n${item.prompt}\n\nShared controlled style/background instruction (separate from original):\n${instruction}` : `FHES style-reference instruction:\n${instruction}\n\nOriginal FHES prompt (unchanged):\n${item.prompt}`, clip: ['2', 0] } },
        '5': { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['4', 0] } },
        '6': { class_type: 'EmptyFlux2LatentImage', inputs: { width: w, height: h, batch_size: 1 } },
        '7': { class_type: 'Flux2Scheduler', inputs: { steps, width: w, height: h } },
        '8': { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
        '9': { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
    };
    let positive = ['4', 0];
    let negative = ['5', 0];
    references.forEach((image, index) => {
        const base = 20 + index * 5;
        const add = (offset, class_type, inputs) => {
            const id = String(base + offset);
            nodes[id] = { class_type, inputs };
            return [id, 0];
        };
        const loaded = add(0, 'LoadImage', { image });
        const scaled = add(1, 'ImageScaleToTotalPixels', { image: loaded, upscale_method: 'lanczos', megapixels: styleProfile ? styleProfile.references[index].megapixels : guided && kind === 'character' && index > 0 ? 0.125 : 0.25, resolution_steps: 16 });
        const latent = add(2, 'VAEEncode', { pixels: scaled, vae: ['3', 0] });
        positive = add(3, 'ReferenceLatent', { conditioning: positive, latent });
        negative = add(4, 'ReferenceLatent', { conditioning: negative, latent });
    });
    nodes['10'] = { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive, negative, cfg: 1 } };
    nodes['11'] = { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['9', 0], guider: ['10', 0], sampler: ['8', 0], sigmas: ['7', 0], latent_image: ['6', 0] } };
    nodes['12'] = { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } };
    nodes['13'] = { class_type: 'SaveImage', inputs: { images: ['12', 0], filename_prefix: 'fhes/candidate' } };
    return { api: nodes, instruction, originalPrompt: item.prompt, width: w, height: h, steps, version: styleProfile ? `${WORKFLOW_VERSION}-${styleProfile.id}` : WORKFLOW_VERSION };
}

const connection = (value) => Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && Number.isInteger(value[1]);

export function validateWorkflow(api, schemas, { checkChoices = true } = {}) {
    for (const [id, node] of Object.entries(api)) {
        const schema = schemas[node.class_type];
        if (!schema) throw new Error(`Missing ComfyUI node: ${node.class_type}`);
        const required = schema.input.required || {};
        const fields = { ...required, ...schema.input.optional };
        for (const name of Object.keys(required)) {
            if (!(name in node.inputs)) throw new Error(`Missing ${node.class_type}.${name}`);
        }
        for (const [name, value] of Object.entries(node.inputs)) {
            if (!(name in fields)) throw new Error(`Unknown ${node.class_type}.${name}`);
            if (connection(value)) {
                const source = api[value[0]];
                if (!source) throw new Error(`Broken connection ${id}.${name}`);
                const actual = schemas[source.class_type]?.output[value[1]];
                const expected = fields[name][0];
                if (!actual || (typeof expected === 'string' && expected !== actual && expected !== '*')) throw new Error(`Connection type mismatch ${id}.${name}`);
            } else if (checkChoices) {
                const [type, options] = fields[name];
                const choices = Array.isArray(type) ? type : type === 'COMBO' ? options?.options : null;
                if (choices && !choices.includes(value)) throw new Error(`Unavailable ${node.class_type}.${name}: ${value}`);
            }
        }
    }
    if (!Object.values(api).some(n => schemas[n.class_type]?.output_node)) throw new Error('No output node');
}

// Flat LiteGraph UI graphs avoid subgraph-version dependencies and keep the API graph inspectable.
export function toUIWorkflow(api, schemas, { version = WORKFLOW_VERSION } = {}) {
    validateWorkflow(api, schemas, { checkChoices: false });
    const nodes = {};
    const links = [];
    const ids = Object.keys(api);
    ids.forEach((id, index) => {
        const n = api[id];
        const s = schemas[n.class_type];
        const fields = { ...s.input.required, ...s.input.optional };
        const order = [...(s.input_order?.required || Object.keys(s.input.required || {})), ...(s.input_order?.optional || Object.keys(s.input.optional || {}))];
        const inputs = [];
        const widgets = [];
        for (const name of order) {
            if (!(name in n.inputs)) continue;
            const value = n.inputs[name];
            if (connection(value)) inputs.push({ name, type: fields[name][0], link: null });
            else {
                widgets.push(value);
                if (n.class_type === 'RandomNoise' && name === 'noise_seed') widgets.push('randomize');
            }
        }
        if (n.class_type === 'LoadImage') widgets.push('image');
        nodes[id] = {
            id: Number(id), type: n.class_type, pos: [Math.floor(index / 5) * 410, (index % 5) * 360],
            size: [380, n.class_type === 'CLIPTextEncode' ? 330 : 300], flags: {}, order: index, mode: 0,
            inputs, outputs: s.output.map((type, slot) => ({ name: s.output_name?.[slot] || type, type, links: [], slot_index: slot })),
            properties: { 'Node name for S&R': n.class_type }, widgets_values: widgets,
        };
    });
    for (const [id, n] of Object.entries(api)) {
        for (const [slot, input] of nodes[id].inputs.entries()) {
            const [sourceId, sourceSlot] = n.inputs[input.name];
            const source = nodes[sourceId].outputs[sourceSlot];
            const linkId = links.length + 1;
            input.link = linkId;
            source.links.push(linkId);
            links.push([linkId, Number(sourceId), sourceSlot, Number(id), slot, source.type]);
        }
    }
    return {
        last_node_id: Math.max(...ids.map(Number)), last_link_id: links.length, nodes: Object.values(nodes), links,
        groups: [], config: {}, version: 0.4,
        extra: { fhes: { workflowVersion: version, review: 'technical QC is not human approval', postprocessing: 'scripts/art-qc.py; background crop requires before/after visual review' } },
    };
}
