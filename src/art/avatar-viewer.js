// 批次 E4：學生頁「我的角色」的單人 3D 預覽（畫質「高」：單人、原版模型、DPR ≤ 2；第 7.2 節）。
// 由 src/student/avatar-room.js 動態載入：沒打開這個分頁就不下載 three.js 與模型。
// 省電：容器離開畫面（換分頁、換班）或頁面隱藏就停；離開後自動釋放 WebGL。
import { THREE, createAvatar, loadManifest, countTriangles, DEFAULT_ASSET_BASE } from './avatar3d.js';
import { OrbitControls } from '../vendor/three/examples/jsm/controls/OrbitControls.js';
import { TIERS } from '../core/perf-tier.js';

/**
 * @param {HTMLElement} container
 * @param {{ base?: string, height?: number, reducedMotion?: boolean }} opts
 */
export const createViewer = async (container, { base = DEFAULT_ASSET_BASE, height = 300, reducedMotion = false } = {}) => {
    const tier = TIERS.high;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.maxDpr));
    renderer.domElement.setAttribute('aria-hidden', 'true');
    container.append(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe8f3ea);
    scene.add(new THREE.HemisphereLight(0xfff9ef, 0x9fb5a4, 1.6));
    const sun = new THREE.DirectionalLight(0xfff4e2, 1.8);
    sun.position.set(2, 5, 4);
    scene.add(sun);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 48), new THREE.MeshStandardMaterial({ color: 0xc9dccd, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 20);
    camera.position.set(0.5, 0.85, 2.5);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.55, 0);
    Object.assign(controls, { enablePan: false, enableZoom: false, minPolarAngle: 0.9, maxPolarAngle: 1.75 });
    controls.update();

    const resize = () => {
        const w = Math.max(200, container.clientWidth || 300);
        renderer.setSize(w, height);
        camera.aspect = w / height; camera.updateProjectionMatrix();
    };
    resize();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    const manifest = await loadManifest(base);
    let current = null;
    let token = 0;
    let stopped = false;
    const clock = new THREE.Clock();
    const frame = () => {
        if (stopped) return;
        if (!container.isConnected) { viewer.dispose(); return; }
        requestAnimationFrame(frame);
        if (document.hidden) return;
        const dt = Math.min(clock.getDelta(), 0.1);
        if (current && !reducedMotion) current.mixer.update(dt);
        controls.update();
        renderer.render(scene, camera);
    };

    const viewer = {
        /** 換髮型或配件：重新組裝（比較慢）；只換顏色用 setColors */
        async show(appearance, equipped) {
            const my = ++token;
            const av = await createAvatar({ manifest, base, lod: tier.lod, appearance, equipped, shadows: false, blob: true });
            if (my !== token || stopped) { av.dispose(); return; }
            current?.dispose();
            current = av;
            scene.add(av.root);
            av.play('Idle'); av.mixer.update(0);
            container.dataset.mounts = Object.keys(av.mounts).sort().join(',');
            container.dataset.triangles = String(Math.round(countTriangles(av.root)));
        },
        setColors(appearance) { current?.setColors(appearance); },
        dispose() {
            if (stopped) return;
            stopped = true;
            ro?.disconnect();
            current?.dispose();
            controls.dispose();
            renderer.dispose();
            renderer.forceContextLoss?.();
            renderer.domElement.remove();
        },
    };
    requestAnimationFrame(frame);
    return viewer;
};
