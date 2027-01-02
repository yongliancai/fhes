// 批次 E5：小組園區的 3D 角色層（疊在原本的 2D 園區場景上，背景透明、不接收點擊，動物照樣可以按）。
// 同組同學在地面上走動，腳邊夥伴（feet 配件）跟著主人走；頭上只顯示座號（D4）。
// 畫質：平板「標準」（LOD1、假陰影、30 Hz、DPR 1），電腦「高」；FPS 不足自動降級（第 7.2 節），
// 降級只調動畫頻率、走動人數與 DPR，不重新載入模型（小組最多 12 人，重建反而卡）。
// 省電：頁面隱藏就停；容器離開畫面（換分頁）就釋放 WebGL。
import { THREE, createAvatar, loadManifest, DEFAULT_ASSET_BASE } from './avatar3d.js';
import { TIERS, initialTier, detectDeviceClass, createGovernor, planCrowd } from '../core/perf-tier.js';

// 地面上可以走的範圍（three 座標；鏡頭從前上方看過來）
const AREA = Object.freeze({ x0: -3.1, x1: 3.1, z0: -0.9, z1: 1.3 });
const SPEED = 0.55;                 // 公尺／秒
const rand = (a, b) => a + Math.random() * (b - a);
const pickTarget = () => new THREE.Vector3(rand(AREA.x0, AREA.x1), 0, rand(AREA.z0, AREA.z1));

/** 起始位置：沿著 x 平均排開，避免一開始疊在一起 */
export const startPositions = (n) => Array.from({ length: n }, (_, i) => ({
    x: n === 1 ? 0 : AREA.x0 + 0.4 + (i * (AREA.x1 - AREA.x0 - 0.8)) / (n - 1),
    z: i % 2 ? AREA.z0 + 0.6 : AREA.z1 - 0.5,
}));

/**
 * @param {HTMLElement} container 需為 position: relative 的場景外框
 * @param {{ members: { seat: number|null, me: boolean, appearance: object, equipped: object }[],
 *           base?: string, reducedMotion?: boolean, forcedTier?: string|null }} opts
 */
export const createGroupScene = async (container, { members, base = DEFAULT_ASSET_BASE, reducedMotion = false, forcedTier = null }) => {
    const deviceClass = detectDeviceClass({ userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints });
    const startTier = initialTier({ deviceClass, scene: 'group', forced: forcedTier });
    const governor = createGovernor({ tier: startTier, forced: !!forcedTier, startMs: performance.now() });
    let tier = TIERS[startTier];

    const layer = document.createElement('div');
    layer.className = 'stu-scene3d';
    layer.setAttribute('aria-hidden', 'true');       // 座號另外在場景下方用文字列出
    const renderer = new THREE.WebGLRenderer({ antialias: tier.id === 'high', alpha: true, powerPreference: 'default' });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.maxDpr));
    layer.append(renderer.domElement);
    const labels = document.createElement('div');
    labels.className = 'stu-scene3d-labels';
    layer.append(labels);
    container.append(layer);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfff9ef, 0x9fb5a4, 1.7));
    const sun = new THREE.DirectionalLight(0xfff4e2, 1.6);
    sun.position.set(2, 5, 4);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(30, 800 / 360, 0.1, 40);
    camera.position.set(0, 2.4, 8.2);
    camera.lookAt(0, 0.45, 0.2);

    const resize = () => {
        const w = Math.max(160, container.clientWidth || 320);
        const hgt = Math.max(80, container.clientHeight || Math.round(w * 360 / 800));
        renderer.setSize(w, hgt, false);
        renderer.domElement.style.cssText = 'width:100%;height:100%';
        camera.aspect = w / hgt; camera.updateProjectionMatrix();
    };
    resize();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    const manifest = await loadManifest(base);
    const starts = startPositions(members.length);
    const actors = await Promise.all(members.map(async (m, i) => {
        // 座號標籤先依座號順序放好（角色載入快慢不一）
        const tag = document.createElement('span');
        tag.className = `stu-seat-tag${m.me ? ' me' : ''}`;
        tag.textContent = m.seat != null ? `${m.seat}號` : '？';
        labels.append(tag);
        const av = await createAvatar({ manifest, base, lod: tier.lod, appearance: m.appearance, equipped: m.equipped, shadows: false, blob: true });
        av.root.position.set(starts[i].x, 0, starts[i].z);
        av.root.rotation.y = rand(-0.6, 0.6);
        scene.add(av.root);
        av.play('Idle', i * 0.37); av.mixer.update(0);
        return { m, av, tag, target: null, wait: rand(0.5, 2.5), walking: false, animAcc: 0 };
    }));
    container.dataset.members = String(actors.length);
    container.dataset.mounts = actors.map(a => Object.keys(a.av.mounts).sort().join('+') || '-').join(',');
    container.dataset.tier = tier.id;

    let plan = planCrowd(actors.map(a => a.av.root.position.distanceTo(camera.position)), tier.id);
    const head = new THREE.Vector3();
    const placeLabels = () => {
        const w = renderer.domElement.clientWidth; const hgt = renderer.domElement.clientHeight;
        for (const a of actors) {
            head.copy(a.av.root.position); head.y += 1.32;
            head.project(camera);
            a.tag.style.cssText = `transform:translate(${Math.round((head.x + 1) / 2 * w)}px,${Math.round((1 - head.y) / 2 * hgt)}px) translate(-50%,-100%)`;
        }
    };

    const step = (a, i, dt) => {
        const p = plan[i];
        if (reducedMotion || !p.walking) { if (a.walking) { a.walking = false; a.av.play('Idle'); } return; }
        if (!a.target) {
            a.wait -= dt;
            if (a.wait > 0) return;
            a.target = pickTarget(); a.walking = true; a.av.play('Walk', Math.random());
        }
        const pos = a.av.root.position;
        const dx = a.target.x - pos.x; const dz = a.target.z - pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.05) { a.target = null; a.wait = rand(1.5, 4); a.walking = false; a.av.play('Idle', Math.random()); return; }
        const move = Math.min(dist, SPEED * dt);
        pos.x += dx / dist * move; pos.z += dz / dist * move;
        const want = Math.atan2(dx, dz);
        let diff = want - a.av.root.rotation.y;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        a.av.root.rotation.y += diff * Math.min(1, dt * 6);
    };

    let stopped = false;
    let last = performance.now();
    let renderAcc = 0;
    const frame = () => {
        if (stopped) return;
        if (!container.isConnected) { api.dispose(); return; }
        requestAnimationFrame(frame);
        const t = performance.now();
        const dt = Math.min((t - last) / 1000, 0.1); last = t;
        if (document.hidden) return;
        // 自動降級看的是瀏覽器每幀的間隔（GPU 或主執行緒太忙時 rAF 會變慢），不是我們刻意隔幀畫的間隔
        const g = governor.sample(dt * 1000, t);
        if (g.changed) {
            tier = TIERS[g.tier];
            container.dataset.tier = tier.id;
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.maxDpr));
            resize();
            plan = planCrowd(actors.map(a => a.av.root.position.distanceTo(camera.position)), tier.id);
        }
        // 30 Hz 級別：隔一幀才畫（省電）
        renderAcc += dt;
        if (tier.animHz < 60 && renderAcc < 1 / tier.animHz - 0.004) return;
        const frameDt = renderAcc; renderAcc = 0;
        actors.forEach((a, i) => {
            step(a, i, frameDt);
            const hz = plan[i].animHz;
            if (reducedMotion || hz === 0) return;
            a.animAcc += frameDt;
            if (a.animAcc >= 1 / hz - 0.004) { a.av.mixer.update(a.animAcc); a.animAcc = 0; }
        });
        renderer.render(scene, camera);
        placeLabels();
    };

    const api = {
        actors,
        get tier() { return tier.id; },
        dispose() {
            if (stopped) return;
            stopped = true;
            ro?.disconnect();
            actors.forEach(a => a.av.dispose());
            renderer.dispose();
            renderer.forceContextLoss?.();
            layer.remove();
        },
    };
    renderer.render(scene, camera);
    placeLabels();
    requestAnimationFrame(frame);
    return api;
};
