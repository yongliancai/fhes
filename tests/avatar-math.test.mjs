// 批次 E1：Blender → three.js 掛載座標換算，用 three.js 本身交叉驗證
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../src/vendor/three/build/three.module.js';
import { blenderPosToThree, blenderEulerToThreeQuat, mountTransform, threeBoneName } from '../src/core/avatar-math.js';

const manifest = JSON.parse(readFileSync(new URL('../assets/3d/manifest.json', import.meta.url), 'utf8'));
const close = (a, b, eps = 1e-12) => a.every((v, i) => Math.abs(v - b[i]) < eps);
/** 參考做法（2027-01-02 實測頁）：three 的 'ZYX' 歐拉＝Blender XYZ，再換軸 */
const reference = (deg) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...deg.map(d => d * Math.PI / 180), 'ZYX'));
    return [q.x, q.z, -q.y, q.w];
};

test('position: Blender (x, y, z) → three (x, z, -y); head-01 sits at 0.875 m', () => {
    assert.deepEqual(blenderPosToThree([0.1, -0.025, 0.875]), [0.1, 0.875, 0.025]);
});

test('rotation: matches three.js for every manifest item and for odd angles', () => {
    for (const it of manifest.items) assert.ok(close(blenderEulerToThreeQuat(it.fitRotDeg), reference(it.fitRotDeg)), it.id);
    for (const deg of [[90, 0, 0], [0, 90, 0], [0, 0, 90], [12, -15, 15], [42, -12, 22], [-170, 33, 71]]) {
        assert.ok(close(blenderEulerToThreeQuat(deg), reference(deg)), JSON.stringify(deg));
    }
});

test('rotation: the axis swap maps a Blender rotation onto the same physical rotation', () => {
    // 在 Blender 空間轉一個向量，再換軸；應等於先換軸再用換算後的四元數轉
    const deg = [28, -20, 18];
    const v = [0.3, -0.2, 0.7];
    const qb = new THREE.Quaternion().setFromEuler(new THREE.Euler(...deg.map(d => d * Math.PI / 180), 'ZYX'));
    const inBlender = new THREE.Vector3(...v).applyQuaternion(qb);
    const viaThree = new THREE.Vector3(...blenderPosToThree(v)).applyQuaternion(new THREE.Quaternion(...blenderEulerToThreeQuat(deg)));
    assert.ok(close(viaThree.toArray(), blenderPosToThree(inBlender.toArray()), 1e-12));
});

test('mountTransform and bone names as three.js sanitises them', () => {
    const t = mountTransform({ fitPos: [0, 0, 0], fitRotDeg: [0, 0, 0] });
    assert.deepEqual(t.position, [0, 0, -0]);
    assert.ok(close(t.quaternion, [0, 0, 0, 1]));
    assert.equal(threeBoneName('Hand.L'), THREE.PropertyBinding.sanitizeNodeName('Hand.L'));
    assert.equal(threeBoneName('Upper Arm.R'), THREE.PropertyBinding.sanitizeNodeName('Upper Arm.R'));
});
