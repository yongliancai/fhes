// 批次 E1：3D 角色測試頁（avatar-lab.html，不連結到任何正式頁面）。
//   ?mode=single                 單人試衣（髮型、顏色、5 部位配件）
//   ?mode=crowd&count=30&tier=…  全班壓力測試；tier=auto|high|standard|smooth|lite（auto 依裝置決定並自動降級）
//   其他：device=chromebook|ipad|desktop（覆寫偵測）、anim=Walk|Idle
// 量測結果放在 window.__AVATAR_LAB__（e2e 與 scripts/avatar-bench.mjs 讀取）。
import { THREE, createAvatar, loadManifest, webglAvailable, countTriangles, DEFAULT_ASSET_BASE } from './avatar3d.js';
import { OrbitControls } from '../vendor/three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from '../vendor/three/examples/jsm/environments/RoomEnvironment.js';
import { TIERS, detectDeviceClass, initialTier, createGovernor, planCrowd } from '../core/perf-tier.js';
import { AVATAR_SLOTS, SLOT_NAMES, ACCESSORIES, HAIRSTYLES, SKIN_COLORS, TOP_COLORS, BOTTOM_COLORS, defaultAppearance } from '../data/avatar-catalog.js';

const P = new URLSearchParams(location.search);
const MODE = P.get('mode') === 'crowd' ? 'crowd' : 'single';
const COUNT = Math.max(1, Math.min(40, Number(P.get('count') || 30)));
const ANIM = P.get('anim') === 'Idle' ? 'Idle' : 'Walk';
const deviceClass = P.get('device') || detectDeviceClass({ userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints });
const tierParam = P.get('tier') || 'auto';
const statsEl = document.getElementById('lab-stats');
const hud = document.getElementById('lab-hud');
const state = { ready: false, mode: MODE, deviceClass, tier: null, auto: tierParam === 'auto', tierChanges: [], loadMs: 0, error: null };
window.__AVATAR_LAB__ = state;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

if (!webglAvailable()) {
    hud.append(el('p', { className: 'lab-warn', textContent: '這台裝置不能顯示 3D，會改用 2D 圖片。' }));
    state.webgl = false; state.ready = true;
} else {
    state.webgl = true;
    await main();
}

async function main() {

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: P.get('shot') === '1' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    document.getElementById('lab-canvas').append(renderer.domElement);
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    state.gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x5f6b82);
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.7;
    scene.add(new THREE.HemisphereLight(0xfff7ea, 0x3b4962, 0.9));
    const sun = new THREE.DirectionalLight(0xfff4e2, 1.6);
    sun.position.set(3, 8, 5); sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 20 });
    scene.add(sun);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(MODE === 'crowd' ? 7 : 1.6, 48), new THREE.MeshStandardMaterial({ color: 0x8794ad, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

    const camera = new THREE.PerspectiveCamera(MODE === 'crowd' ? 45 : 35, 1, 0.05, 60);
    const controls = new OrbitControls(camera, renderer.domElement);
    if (MODE === 'crowd') camera.position.set(0, 5.4, 8.6); else camera.position.set(0.4, 0.8, 2.4);
    controls.target.set(0, MODE === 'crowd' ? 0.5 : 0.55, 0); controls.update();

    const applyTierToRenderer = (t) => {
        renderer.shadowMap.enabled = t.shadows; sun.castShadow = t.shadows;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, t.maxDpr));
        resize();
    };
    function resize() {
        renderer.setSize(innerWidth, innerHeight);
        camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    }
    addEventListener('resize', resize);

    const manifest = await loadManifest(DEFAULT_ASSET_BASE);

    /** 全班用：每人不同的組合（固定規則，方便重現） */
    const lookFor = (i) => ({
        appearance: { v: 1, hair: HAIRSTYLES[i % 4].id, skin: SKIN_COLORS[i % 4].id, top: TOP_COLORS[i % 8].id, bottom: BOTTOM_COLORS[(i >> 1) % 4].id },
        equipped: Object.fromEntries(AVATAR_SLOTS.map((s, k) => [s, `acc-${s}-0${((i + k) % 4) + 1}`])),
    });

    let avatars = [];   // { av, hz, acc }
    const clearAvatars = () => { for (const a of avatars) a.av.dispose(); avatars = []; };

    async function buildCrowd(tierId) {
        const t0 = performance.now();
        clearAvatars();
        const t = TIERS[tierId];
        applyTierToRenderer(t);
        const cols = Math.ceil(Math.sqrt(COUNT * 1.45));
        const spots = Array.from({ length: COUNT }, (_, i) => {
            const r = Math.floor(i / cols), c = i % cols;
            return new THREE.Vector3((c - (cols - 1) / 2) * 1.15, 0, r * 1.2 - 2.5);
        });
        const plan = planCrowd(spots.map(p => p.distanceTo(camera.position)), tierId);
        avatars = await Promise.all(spots.map(async (p, i) => {
            const { appearance, equipped } = lookFor(i);
            const av = await createAvatar({ manifest, lod: plan[i].lod, appearance, equipped, slots: plan[i].slots, shadows: t.shadows, blob: t.blobShadow });
            av.root.position.copy(p);
            av.root.rotation.y = Math.sin(i * 1.7) * 0.28;
            scene.add(av.root);
            av.play(plan[i].walking ? ANIM : 'Idle', i * 0.13);
            av.mixer.update(0);
            return { av, hz: plan[i].animHz, acc: 0 };
        }));
        state.tier = tierId;
        state.loadMs = Math.round(performance.now() - t0);
        state.plan = plan.reduce((m, x) => { const k = `${x.lod}${x.slots ? '-' + x.slots.join('+') : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {});
    }

    async function buildSingle() {
        const t0 = performance.now();
        const t = TIERS[initialTier({ deviceClass, scene: 'single', forced: TIERS[tierParam] ? tierParam : null })];
        applyTierToRenderer(t);
        const appearance = { ...defaultAppearance(), ...Object.fromEntries(['hair', 'skin', 'top', 'bottom'].filter(k => P.get(k)).map(k => [k, P.get(k)])) };
        const equipped = Object.fromEntries(AVATAR_SLOTS.map(s => [s, P.has(s) ? (P.get(s) || null) : `acc-${s}-01`]));
        const lod = P.get('lod') || t.lod;
        const rebuild = async () => {
            clearAvatars();
            const av = await createAvatar({ manifest, lod, appearance, equipped, shadows: t.shadows, blob: t.blobShadow });
            scene.add(av.root); av.play(ANIM); av.mixer.update(0);
            avatars = [{ av, hz: t.animHz, acc: 0 }];
            state.current = { appearance: { ...appearance }, equipped: { ...equipped }, lod };
        };
        await rebuild();
        state.tier = t.id;
        state.loadMs = Math.round(performance.now() - t0);
        // 試衣控制：外觀換色即時生效；髮型與配件重新組裝
        const select = (label, options, value, onChange) => {
            const s = el('select', { ariaLabel: label });
            for (const [v, text] of options) s.append(el('option', { value: v, textContent: text }));
            s.value = value ?? '';
            s.addEventListener('change', () => onChange(s.value || null));
            return el('label', { className: 'lab-field' }, label + ' ', s);
        };
        const colorOpts = (list) => list.map(c => [c.id, c.name]);
        hud.append(el('div', { className: 'lab-row' },
            select('髮型', HAIRSTYLES.map(h => [h.id, h.name]), appearance.hair, async (v) => { appearance.hair = v; await rebuild(); }),
            select('膚色', colorOpts(SKIN_COLORS), appearance.skin, (v) => { appearance.skin = v; avatars[0].av.setColors(appearance); state.current.appearance = { ...appearance }; }),
            select('上衣', colorOpts(TOP_COLORS), appearance.top, (v) => { appearance.top = v; avatars[0].av.setColors(appearance); state.current.appearance = { ...appearance }; }),
            select('褲子', colorOpts(BOTTOM_COLORS), appearance.bottom, (v) => { appearance.bottom = v; avatars[0].av.setColors(appearance); state.current.appearance = { ...appearance }; })));
        hud.append(el('div', { className: 'lab-row' }, ...AVATAR_SLOTS.map(s => select(SLOT_NAMES[s], [['', '（不戴）'], ...ACCESSORIES.filter(a => a.slot === s).map(a => [a.id, a.name])], equipped[s],
            async (v) => { equipped[s] = v; await rebuild(); }))));
    }

    try {
        if (MODE === 'crowd') {
            const start = initialTier({ deviceClass, scene: 'class', forced: TIERS[tierParam] ? tierParam : null });
            await buildCrowd(start);
            if (state.auto) state.governor = createGovernor({ tier: start, startMs: performance.now() });
        } else await buildSingle();
    } catch (e) { state.error = String(e?.message || e); throw e; }

    /** 測試用：動畫 frames 幀中，第一個角色的配件相對骨頭的最大漂移 */
    state.audit = (frames = 16) => {
        const { av } = avatars[0];
        const base = av.mountMatrices();
        let drift = 0;
        for (const name of Object.keys(av.clips)) {
            av.play(name);
            const d = av.clips[name].duration;
            for (let f = 0; f < frames; f++) {
                av.mixer.setTime(d * f / frames);
                const now = av.mountMatrices();
                for (const k of Object.keys(base)) now[k].forEach((v, i) => { drift = Math.max(drift, Math.abs(v - base[k][i])); });
            }
        }
        av.play(ANIM);
        return { drift, mounts: Object.keys(base), triangles: countTriangles(av.root) };
    };
    state.setTime = (sec) => { for (const a of avatars) a.av.mixer.setTime(sec); renderer.render(scene, camera); };
    state.pause = (p = true) => { state.paused = p; };

    // ---- 畫面迴圈與量測 ----
    const frames = [];
    let last = performance.now();
    let rebuilding = false;
    renderer.setAnimationLoop(() => {
        const now = performance.now();
        const dtMs = now - last; last = now;
        const dt = Math.min(dtMs, 100) / 1000;
        if (!state.paused) for (const a of avatars) {
            if (a.hz === 0) continue;
            a.acc += dt;
            if (a.acc >= 1 / a.hz - 1e-4) { a.av.mixer.update(a.acc); a.acc = 0; }
        }
        controls.update();
        renderer.render(scene, camera);
        if (!state.loadMs) return;
        frames.push(dtMs); if (frames.length > 240) frames.shift();
        if (state.governor && !rebuilding) {
            const r = state.governor.sample(dtMs, now);
            if (r.changed) {
                rebuilding = true;
                state.tierChanges.push({ to: r.tier, reason: r.reason, fps: Math.round(r.fps), atMs: Math.round(now) });
                frames.length = 0;
                buildCrowd(r.tier).finally(() => { rebuilding = false; });
            }
        }
        if (frames.length % 30 === 0 && frames.length) {
            const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
            const worst = [...frames].sort((a, b) => b - a).slice(0, Math.max(1, Math.floor(frames.length / 100)));
            const info = renderer.info;
            Object.assign(state, {
                ready: frames.length >= 120, avgFps: +(1000 / avg).toFixed(1), low1Fps: +(1000 / (worst.reduce((a, b) => a + b, 0) / worst.length)).toFixed(1),
                triangles: info.render.triangles, drawCalls: info.render.calls, geometries: info.memory.geometries, textures: info.memory.textures,
                heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null, count: avatars.length,
                viewport: [innerWidth, innerHeight], dpr: renderer.getPixelRatio(),
            });
            statsEl.textContent = `級別 ${TIERS[state.tier].name}（${state.tier}${state.auto ? '，自動' : ''}）　裝置 ${deviceClass}\n`
                + `FPS 平均 / 1%低：${state.avgFps} / ${state.low1Fps}\n角色 ${state.count}　組裝 ${state.loadMs} ms\n`
                + `面數 ${state.triangles}　繪製 ${state.drawCalls}\n${state.gpu}`;
        }
    });
}
