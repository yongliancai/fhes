// 批次 E1：3D 角色共用元件（載入、掛骨、換色、LOD）。頁面還沒有正式使用，先由 avatar-lab.html 測試。
//
// 掛法（2027-01-02 網頁實測確認，見 src/core/avatar-math.js）：
//   外層 Group 放 fitPos / fitRotDeg（Blender → three 換軸），GLB 場景原樣放內層（保留它自帶的根節點變換），
//   再以角色 rest pose 算出相對骨頭的局部矩陣，掛在骨頭底下，之後由動畫帶動。
//   用「未動過的原始場景」算 rest pose，所以角色正在播動畫時也能換配件。
import * as THREE from '../vendor/three/build/three.module.js';
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from '../vendor/three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from '../vendor/meshoptimizer/meshopt_decoder.module.js';
import { mountTransform, threeBoneName } from '../core/avatar-math.js';
import { AVATAR_SLOTS } from '../data/avatar-catalog.js';

export { THREE };
export const DEFAULT_ASSET_BASE = 'assets/3d/';

/** 這台裝置能不能畫 WebGL（不能就退回 2D） */
export const webglAvailable = () => {
    try {
        const c = document.createElement('canvas');
        return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch { return false; }
};

let loader = null;
const getLoader = () => {
    if (!loader) { loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); }
    return loader;
};
const glbCache = new Map();
/** 同一個檔案只下載、解壓一次；回傳的場景不可直接動，要 clone */
export const loadGLB = (url) => {
    if (!glbCache.has(url)) glbCache.set(url, getLoader().loadAsync(url).then((g) => { g.scene.updateMatrixWorld(true); return g; }));
    return glbCache.get(url);
};
export const clearAvatarCache = () => glbCache.clear();

// 長快取：versions.json 有每個檔案的內容碼，網址加 ?v=<碼>（主機只在碼相符時給 1 年快取）；讀不到就照舊
let versions = {};
export const assetUrl = (base, file) => base + file + (versions[file] ? `?v=${versions[file]}` : '');
export const loadManifest = async (base = DEFAULT_ASSET_BASE) => {
    const [r, v] = await Promise.all([fetch(base + 'manifest.json'), fetch(base + 'versions.json').catch(() => null)]);
    if (!r.ok) throw new Error(`manifest ${r.status}`);
    try { versions = v?.ok ? (await v.json()).files || {} : {}; } catch { versions = {}; }
    return r.json();
};

let maskPromise = null;
const loadMask = (base, manifest) => {
    if (!maskPromise) {
        maskPromise = new THREE.TextureLoader().loadAsync(assetUrl(base, manifest.character.colorMask.file)).then((t) => {
            t.colorSpace = THREE.NoColorSpace;
            t.flipY = manifest.character.colorMask.flipY === true;
            t.needsUpdate = true;
            return t;
        });
    }
    return maskPromise;
};

const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const hexOf = (list, id) => (list.find(x => x.id === id) || list.find(x => x.default) || list[0]).hex;

/**
 * 換色 shader（Media A2 驗收頁 applyColorMaskShader 的做法）：遮罩 R=皮膚、G=上衣、B=褲子，
 * 依原本貼圖的明暗把新顏色乘上去，眼睛、鞋子等遮罩外的地方不變。
 */
export const applyColorMask = (material, maskTex, spec, colors) => {
    const ch = spec.channels;
    const refTop = new THREE.Color(ch.G.refHex), refBot = new THREE.Color(ch.B.refHex);
    const u = {
        uMaskMap: { value: maskTex },
        uRefSkin: { value: new THREE.Color(ch.R.refHex) },
        uRefTopLum: { value: lum(refTop) },
        uRefBotLum: { value: lum(refBot) },
        uSkinColor: { value: new THREE.Color(colors.skin) },
        uTopColor: { value: new THREE.Color(colors.top) },
        uBotColor: { value: new THREE.Color(colors.bottom) },
    };
    material.userData.recolor = u;
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, u);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
uniform sampler2D uMaskMap; uniform vec3 uRefSkin; uniform float uRefTopLum; uniform float uRefBotLum;
uniform vec3 uSkinColor; uniform vec3 uTopColor; uniform vec3 uBotColor;`)
            .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 m = texture2D(uMaskMap, vMapUv).rgb;
  float wSum = m.r + m.g + m.b;
  if (wSum > 0.001) {
    float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 skin = uSkinColor * clamp(diffuseColor.rgb / max(uRefSkin, vec3(0.05)), 0.55, 1.35);
    vec3 top = uTopColor * clamp(l / max(uRefTopLum, 0.02), 0.55, 1.35);
    vec3 bot = uBotColor * clamp(0.76 + 0.24 * (l / max(uRefBotLum, 0.01)), 0.65, 1.25);
    vec3 recol = (m.r * skin + m.g * top + m.b * bot) / max(wSum, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, recol, clamp(wSum, 0.0, 1.0));
  }
}`);
    };
    material.customProgramCacheKey = () => 'fhes-avatar-color-mask-v1';
    material.needsUpdate = true;
    return u;
};

let blobTex = null;
/** 腳下圓形假陰影（平板級別關掉即時陰影後用） */
const blobShadow = () => {
    if (!blobTex) {
        const c = document.createElement('canvas'); c.width = c.height = 64;
        const g = c.getContext('2d');
        const grd = g.createRadialGradient(32, 32, 4, 32, 32, 30);
        grd.addColorStop(0, 'rgba(0,0,0,0.42)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
        blobTex = new THREE.CanvasTexture(c);
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.003; m.name = 'blob-shadow'; m.renderOrder = -1;
    return m;
};

/** 在 rest pose 下，把一件東西的外層 Group 換算成骨頭的局部變換後掛上去 */
const mountOn = (avatarRoot, pristineRoot, gltfScene, meta) => {
    const inner = gltfScene.clone(true);
    const w = new THREE.Group();
    w.add(inner);
    const { position, quaternion } = mountTransform(meta);
    const inRoot = new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion(...quaternion), new THREE.Vector3(1, 1, 1));
    if (meta.attachBone === 'Root') {
        inRoot.decompose(w.position, w.quaternion, w.scale);
        avatarRoot.add(w);
    } else {
        const name = threeBoneName(meta.attachBone);
        const restBone = pristineRoot.getObjectByName(name);
        const bone = avatarRoot.getObjectByName(name);
        if (!restBone || !bone) throw new Error(`bone ${meta.attachBone} not found`);
        const restInRoot = new THREE.Matrix4().copy(pristineRoot.matrixWorld).invert().multiply(restBone.matrixWorld);
        new THREE.Matrix4().copy(restInRoot).invert().multiply(inRoot).decompose(w.position, w.quaternion, w.scale);
        bone.add(w);
    }
    w.userData.mountMeta = meta;
    return w;
};

const fileFor = (files, lod) => files[lod] ?? null;

/**
 * 建一個角色
 * @param {{ manifest, base?: string, lod?: 'full'|'lod1'|'lod2', appearance, equipped?: Record<string,string|null>,
 *           slots?: string[]|null, shadows?: boolean, blob?: boolean }} p slots＝只顯示這些部位的配件（遠處用）
 */
export const createAvatar = async ({ manifest, base = DEFAULT_ASSET_BASE, lod = 'lod1', appearance, equipped = {}, slots = null, shadows = false, blob = false }) => {
    const charFile = fileFor(manifest.character.files, lod);
    const [gltf, mask] = await Promise.all([loadGLB(assetUrl(base, charFile)), loadMask(base, manifest)]);
    const pristine = gltf.scene;
    const root = cloneSkinned(pristine);
    root.name = 'avatar';
    let skinned = null;
    root.traverse((o) => {
        if (o.isSkinnedMesh) { skinned = o; o.frustumCulled = false; o.material = o.material.clone(); }
        if (o.isMesh) { o.castShadow = shadows; o.receiveShadow = false; }
    });
    const colors = {
        skin: hexOf(manifest.skinColors, appearance?.skin), top: hexOf(manifest.topColors, appearance?.top), bottom: hexOf(manifest.bottomColors, appearance?.bottom),
    };
    const uniforms = applyColorMask(skinned.material, mask, manifest.character.colorMask, colors);

    const mounts = {};
    const mountFile = async (key, meta, file) => {
        if (!file) return;
        const g = await loadGLB(assetUrl(base, file));
        const w = mountOn(root, pristine, g.scene, meta);
        w.name = key;
        w.traverse((o) => { if (o.isMesh) o.castShadow = shadows; });
        mounts[key] = w;
    };
    const jobs = [];
    const hair = manifest.hairstyles.find(h => h.id === appearance?.hair);
    if (hair) jobs.push(mountFile('hair', hair, fileFor(hair.files, lod)));
    for (const s of AVATAR_SLOTS) {
        const id = equipped?.[s];
        if (!id || (slots && !slots.includes(s))) continue;
        const it = manifest.items.find(x => x.id === id && x.slot === s);
        if (it) jobs.push(mountFile(s, it, fileFor(it.files, lod)));
    }
    await Promise.all(jobs);
    if (blob) root.add(blobShadow());

    const mixer = new THREE.AnimationMixer(root);
    const clips = Object.fromEntries(gltf.animations.map(c => [c.name, c]));
    let action = null;
    return {
        root, skinned, mixer, mounts, lod, clips,
        play(name, offsetSec = 0) {
            if (action) action.stop();
            const clip = clips[name] || gltf.animations[0];
            action = mixer.clipAction(clip); action.play();
            mixer.setTime(offsetSec % clip.duration);
        },
        setColors(a) {
            uniforms.uSkinColor.value.set(hexOf(manifest.skinColors, a.skin));
            uniforms.uTopColor.value.set(hexOf(manifest.topColors, a.top));
            uniforms.uBotColor.value.set(hexOf(manifest.bottomColors, a.bottom));
        },
        /** 配件相對所掛骨頭的矩陣（測試用：動畫中應該完全不變） */
        mountMatrices() {
            root.updateMatrixWorld(true);
            return Object.fromEntries(Object.entries(mounts).map(([k, w]) => [k, new THREE.Matrix4().copy(w.parent.matrixWorld).invert().multiply(w.matrixWorld).elements.slice()]));
        },
        dispose() {
            mixer.stopAllAction();
            root.removeFromParent();
            skinned.material.dispose();
        },
    };
};

/** 三角形數（three 的 renderer.info 也有，這個只算一個角色） */
export const countTriangles = (obj) => {
    let n = 0;
    obj.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        const g = o.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3;
    });
    return n;
};
