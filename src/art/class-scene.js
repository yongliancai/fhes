// 批次 E6：全班場景（老師大螢幕與學生平板共用；第 7 節 D5）。
// 全班 25–40 人在廣場上走動；四級畫質（高／標準／流暢／精簡）＋距離 LOD（0.5 m 緩衝）＋自動降級；
// 精簡級的遠處同學改成一次算好的看板（不算骨架）；畫面外的人不算動畫；頁面隱藏就停；
// 沒有人走動（減少動態）時降到 15 FPS。頭上只有座號（D4）；點角色會在 onPick 回報座號。
import { THREE, createAvatar, loadManifest, DEFAULT_ASSET_BASE } from './avatar3d.js';
import { TIERS, createGovernor, planScene } from '../core/perf-tier.js';

const AREA = Object.freeze({ x0: -7, x1: 7, z0: -5, z1: 3.5 });
const SPEED = 0.6;
const REPLAN_MS = 1000;
const BILLBOARD_PX = 128;
const rand = (a, b) => a + Math.random() * (b - a);

/** 起始位置：格子排開（每排 8 人），再加一點亂數 */
export const gridPositions = (n, cols = 8) => Array.from({ length: n }, (_, i) => {
    const rows = Math.ceil(n / cols);
    const c = i % cols; const r = Math.floor(i / cols);
    return {
        x: AREA.x0 + 0.8 + (c + 0.5) * ((AREA.x1 - AREA.x0 - 1.6) / cols) + rand(-0.25, 0.25),
        z: AREA.z0 + 0.8 + (r + 0.5) * ((AREA.z1 - AREA.z0 - 1.6) / Math.max(rows, 1)) + rand(-0.25, 0.25),
    };
});

/**
 * @param {HTMLElement} container 場景外框（position: relative；高度由 CSS 決定）
 * @param {{ members: { seat: number|null, group?: number|null, me?: boolean, appearance: object, equipped: object }[],
 *           myGroup?: number|null, startTier: string, forcedTier?: string|null, base?: string, reducedMotion?: boolean,
 *           onPick?: (member: object|null) => void, onTier?: (tierId: string, reason?: string) => void }} opts
 */
export const createClassScene = async (container, opts) => {
    const { members, myGroup = null, base = DEFAULT_ASSET_BASE, reducedMotion = false, onPick = () => {}, onTier = () => {} } = opts;
    let startTier = opts.forcedTier || opts.startTier;
    let governor = createGovernor({ tier: startTier, forced: !!opts.forcedTier, startMs: performance.now() });
    let tier = TIERS[startTier];

    const renderer = new THREE.WebGLRenderer({ antialias: tier.id === 'high', powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.maxDpr));
    renderer.shadowMap.enabled = tier.shadows;
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.className = 'class-scene-canvas';
    const labels = document.createElement('div');
    labels.className = 'class-scene-labels';
    labels.setAttribute('aria-hidden', 'true');
    container.append(renderer.domElement, labels);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xcfe8f3);
    scene.fog = new THREE.Fog(0xcfe8f3, 22, 40);
    scene.add(new THREE.HemisphereLight(0xfff9ef, 0x88a58f, 1.6));
    const sun = new THREE.DirectionalLight(0xfff4e2, 1.7);
    sun.position.set(6, 12, 8);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(16, 64), new THREE.MeshStandardMaterial({ color: 0xa9d18e, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    scene.add(ground);
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(6.5, 48), new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 1 }));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.005; plaza.receiveShadow = true;
    scene.add(plaza);

    const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.3, 60);
    camera.position.set(0, 7.5, 14);
    camera.lookAt(0, 0.2, -0.6);

    const resize = () => {
        const w = Math.max(240, container.clientWidth || 640);
        const hgt = Math.max(160, container.clientHeight || Math.round(w * 9 / 16));
        renderer.setSize(w, hgt, false);
        renderer.domElement.style.cssText = 'width:100%;height:100%';
        camera.aspect = w / hgt; camera.updateProjectionMatrix();
    };
    resize();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    const manifest = await loadManifest(base);

    // 看板：把遠處角色用 LOD2 正面畫一次到小貼圖（每人 128 px），之後只畫一張面片
    const bbScene = new THREE.Scene();
    bbScene.add(new THREE.HemisphereLight(0xfff9ef, 0x88a58f, 1.8));
    const bbSun = new THREE.DirectionalLight(0xfff4e2, 1.4); bbSun.position.set(1, 3, 4); bbScene.add(bbSun);
    // 正交鏡頭的上下界是相對鏡頭位置：鏡頭在 y=0.65，看 y = -0.05 … 1.35（腳到頭頂，含帽子）
    const bbCam = new THREE.OrthographicCamera(-0.55, 0.55, 0.7, -0.7, 0.1, 10);
    bbCam.position.set(0, 0.65, 3); bbCam.lookAt(0, 0.65, 0);
    const makeBillboard = async (m) => {
        const av = await createAvatar({ manifest, base, lod: 'lod2', appearance: m.appearance, equipped: m.equipped, slots: TIERS.lite.farSlots });
        av.play('Idle'); av.mixer.update(0);
        bbScene.add(av.root);
        const rt = new THREE.WebGLRenderTarget(BILLBOARD_PX, Math.round(BILLBOARD_PX * 1.27));
        rt.texture.colorSpace = THREE.SRGBColorSpace;
        renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(bbScene, bbCam);
        renderer.setRenderTarget(null);
        av.dispose();
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: rt.texture, transparent: true, alphaTest: 0.05 }));
        sprite.scale.set(1.1, 1.4, 1); sprite.center.set(0.5, 0.035);
        sprite.userData.dispose = () => { rt.dispose(); sprite.material.dispose(); };
        return sprite;
    };

    const starts = gridPositions(members.length);
    const actors = members.map((m, i) => {
        const holder = new THREE.Group();
        holder.position.set(starts[i].x, 0, starts[i].z);
        holder.rotation.y = rand(-0.5, 0.5);
        holder.userData.index = i;
        scene.add(holder);
        const tag = document.createElement('span');
        tag.className = `class-seat-tag${m.me ? ' me' : ''}`;
        tag.textContent = m.seat != null ? `${m.seat}號` : '？';
        labels.append(tag);
        return { m, i, holder, tag, av: null, sprite: null, key: '', target: null, wait: rand(0.3, 3), walking: false, animAcc: 0, building: 0 };
    });
    const favour = new Set(myGroup != null ? actors.filter(a => a.m.group === myGroup || a.m.me).map(a => a.i) : []);
    let plan = [];
    let prevNear = new Set();

    const keyOf = (p) => (p.billboard ? 'bb' : `${p.lod}|${p.slots ? p.slots.join('+') : 'all'}|${tier.shadows ? 's' : ''}`);
    const build = async (a, p) => {
        const key = keyOf(p);
        if (a.key === key) return;
        const my = ++a.building;
        let av = null; let sprite = null;
        if (p.billboard) sprite = await makeBillboard(a.m);
        else av = await createAvatar({ manifest, base, lod: p.lod, appearance: a.m.appearance, equipped: a.m.equipped, slots: p.slots, shadows: tier.shadows, blob: tier.blobShadow });
        if (my !== a.building || stopped) { av?.dispose(); sprite?.userData.dispose(); return; }
        a.av?.dispose(); a.sprite?.userData.dispose(); a.sprite?.removeFromParent();
        a.av = av; a.sprite = sprite; a.key = key;
        if (av) { a.holder.add(av.root); av.play(a.walking ? 'Walk' : 'Idle', Math.random() * 2); av.mixer.update(0); }
        if (sprite) a.holder.add(sprite);
    };
    const replan = () => {
        const dist = actors.map(a => a.holder.position.distanceTo(camera.position));
        plan = planScene(dist, tier.id, { prevNear, favour });
        prevNear = new Set(plan.flatMap((p, i) => (p.near ? [i] : [])));
        return Promise.all(actors.map((a, i) => build(a, plan[i])));
    };

    let stopped = false;
    const stats = { fps: 0, frames: 0, since: performance.now() };
    const updateData = () => {
        container.dataset.tier = tier.id;
        container.dataset.count = String(actors.length);
        container.dataset.billboards = String(actors.filter(a => a.sprite).length);
        container.dataset.walking = String(plan.filter(p => p.walking).length);
    };
    await replan();
    updateData();
    container.dataset.forced = opts.forcedTier ? '1' : '0';

    const step = (a, p, dt) => {
        if (reducedMotion || !p.walking || !a.av) {
            if (a.walking) { a.walking = false; a.target = null; a.av?.play('Idle', Math.random()); }
            return;
        }
        if (!a.target) {
            a.wait -= dt;
            if (a.wait > 0) return;
            a.target = new THREE.Vector3(rand(AREA.x0, AREA.x1), 0, rand(AREA.z0, AREA.z1)); a.walking = true; a.av.play('Walk', Math.random());
        }
        const pos = a.holder.position;
        const dx = a.target.x - pos.x; const dz = a.target.z - pos.z; const dist = Math.hypot(dx, dz);
        if (dist < 0.05) { a.target = null; a.wait = rand(1.5, 5); a.walking = false; a.av.play('Idle', Math.random()); return; }
        const mv = Math.min(dist, SPEED * dt);
        pos.x += dx / dist * mv; pos.z += dz / dist * mv;
        let diff = Math.atan2(dx, dz) - a.holder.rotation.y;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        a.holder.rotation.y += diff * Math.min(1, dt * 6);
    };

    const frustum = new THREE.Frustum(); const pv = new THREE.Matrix4(); const head = new THREE.Vector3(); const probe = new THREE.Sphere(new THREE.Vector3(), 1);
    // 小螢幕（平板直拿、手機）30 個座號會疊在一起：只顯示自己、自己的小組和點到的人
    let pickedActor = null;
    const placeLabels = () => {
        const w = renderer.domElement.clientWidth; const hgt = renderer.domElement.clientHeight;
        const compact = w < 640;
        container.dataset.labels = compact ? 'compact' : 'all';
        for (const a of actors) {
            if (compact && !(a.m.me || favour.has(a.i) || a === pickedActor)) { a.tag.style.cssText = 'display:none'; continue; }
            head.copy(a.holder.position); head.y += 1.45; head.project(camera);
            const off = head.z > 1 || Math.abs(head.x) > 1.05 || Math.abs(head.y) > 1.05;
            a.tag.style.cssText = off ? 'display:none' : `transform:translate(${Math.round((head.x + 1) / 2 * w)}px,${Math.round((1 - head.y) / 2 * hgt)}px) translate(-50%,-100%)`;
        }
    };

    let last = performance.now(); let renderAcc = 0; let replanAt = last + REPLAN_MS; let replanning = false;
    const frame = () => {
        if (stopped) return;
        if (!container.isConnected) { api.dispose(); return; }
        requestAnimationFrame(frame);
        const t = performance.now();
        const dt = Math.min((t - last) / 1000, 0.1); last = t;
        if (document.hidden) return;
        const g = governor.sample(dt * 1000, t);
        if (g.changed) setTierNow(g.tier, g.reason);
        const anyWalking = actors.some(a => a.walking);
        const hz = !anyWalking ? 15 : tier.animHz;            // 場景靜止時 15 FPS
        renderAcc += dt;
        if (hz < 60 && renderAcc < 1 / hz - 0.004) return;
        const fdt = renderAcc; renderAcc = 0;
        camera.updateMatrixWorld(); pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv);
        actors.forEach((a, i) => {
            const p = plan[i]; if (!p) return;
            step(a, p, fdt);
            probe.center.copy(a.holder.position); probe.center.y = 0.7;
            const visible = frustum.intersectsSphere(probe);
            a.holder.visible = visible;                           // 畫面外：不畫、不算動畫
            if (!visible || !a.av || reducedMotion || p.animHz === 0) return;
            a.animAcc += fdt;
            if (a.animAcc >= 1 / p.animHz - 0.004) { a.av.mixer.update(a.animAcc); a.animAcc = 0; }
        });
        renderer.render(scene, camera);
        placeLabels();
        stats.frames++;
        if (t - stats.since >= 1000) { stats.fps = Math.round(stats.frames * 1000 / (t - stats.since)); stats.frames = 0; stats.since = t; container.dataset.fps = String(stats.fps); container.dataset.triangles = String(renderer.info.render.triangles); }
        if (t >= replanAt && !replanning) { replanAt = t + REPLAN_MS; replanning = true; replan().finally(() => { replanning = false; updateData(); }); }
    };

    const setTierNow = (id, reason) => {
        tier = TIERS[id];
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.maxDpr));
        renderer.shadowMap.enabled = tier.shadows;
        resize();
        replanning = true;
        replan().finally(() => { replanning = false; updateData(); });
        updateData();
        onTier(id, reason);
    };

    // 點角色 → 座號（不用等下一次重畫；射線只測角色的包圍球，很快）
    const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2(); const sphere = new THREE.Sphere();
    const pick = (ev) => {
        const r = renderer.domElement.getBoundingClientRect();
        ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        let best = null; let bestD = Infinity;
        for (const a of actors) {
            if (!a.holder.visible) continue;
            sphere.center.copy(a.holder.position); sphere.center.y = 0.65; sphere.radius = 0.5;
            const hit = ray.ray.intersectSphere(sphere, head);
            if (hit) { const d = hit.distanceTo(camera.position); if (d < bestD) { bestD = d; best = a; } }
        }
        pickedActor = best;
        actors.forEach(a => a.tag.classList.toggle('picked', a === best));
        placeLabels();
        onPick(best ? best.m : null);
    };
    renderer.domElement.addEventListener('pointerdown', pick);

    const api = {
        get tier() { return tier.id; },
        get actors() { return actors; },
        stats: () => ({ tier: tier.id, fps: stats.fps, triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, count: actors.length, billboards: actors.filter(a => a.sprite).length }),
        /** 'auto'＝自動（從 base 級別開始）；其他＝強制這一級 */
        setTier(id, auto = TIERS[startTier] ? startTier : 'standard') {
            const forced = id !== 'auto';
            const next = forced ? id : auto;
            startTier = next;
            governor = createGovernor({ tier: next, forced, startMs: performance.now() });
            container.dataset.forced = forced ? '1' : '0';
            setTierNow(next, forced ? 'manual' : 'auto');
        },
        dispose() {
            if (stopped) return;
            stopped = true;
            ro?.disconnect();
            renderer.domElement.removeEventListener('pointerdown', pick);
            actors.forEach(a => { a.av?.dispose(); a.sprite?.userData.dispose(); });
            renderer.dispose();
            renderer.forceContextLoss?.();
            renderer.domElement.remove(); labels.remove();
        },
    };
    renderer.render(scene, camera);
    placeLabels();
    requestAnimationFrame(frame);
    return api;
};
