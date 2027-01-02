// 批次 E：配件掛載座標換算（純函式，不依賴 three.js；tests/avatar-math.test.mjs 用 three.js 交叉驗證）
//
// 明細（assets/3d/manifest.json）的 fitPos / fitRotDeg 是 Blender 世界座標（Z 朝上、-Y 朝前，公尺），
// three.js / glTF 是 Y 朝上、+Z 朝前。2027-01-02 網頁實測確認的換法：
//   位置  (x, y, z) → (x, z, -y)
//   旋轉  Blender XYZ 歐拉角（矩陣 Rz·Ry·Rx）→ 四元數 → 同樣換軸 (qx, qy, qz, w) → (qx, qz, -qy, w)

const D2R = Math.PI / 180;

/** Blender 位置 → three.js 位置 */
export const blenderPosToThree = ([x, y, z]) => [x, z, -y];

/** 四元數相乘 a·b（[x, y, z, w]） */
export const quatMultiply = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
];

const axisQuat = (axis, rad) => {
    const s = Math.sin(rad / 2), c = Math.cos(rad / 2);
    return axis === 'x' ? [s, 0, 0, c] : axis === 'y' ? [0, s, 0, c] : [0, 0, s, c];
};

/** Blender XYZ 歐拉角（度）→ Blender 空間四元數（= Rz·Ry·Rx） */
export const blenderEulerToQuat = ([rx, ry, rz]) =>
    quatMultiply(quatMultiply(axisQuat('z', rz * D2R), axisQuat('y', ry * D2R)), axisQuat('x', rx * D2R));

/** Blender XYZ 歐拉角（度）→ three.js 空間四元數 [x, y, z, w] */
export const blenderEulerToThreeQuat = (deg) => {
    const [x, y, z, w] = blenderEulerToQuat(deg);
    return [x, z, -y, w];
};

/** 一件配件（或髮型）的外層掛載變換 */
export const mountTransform = ({ fitPos, fitRotDeg }) => ({ position: blenderPosToThree(fitPos), quaternion: blenderEulerToThreeQuat(fitRotDeg) });

/** three.js 會把節點名稱中的 "." 拿掉（GLTFLoader 的 sanitizeNodeName），"Hand.L" → "HandL" */
export const threeBoneName = (name) => name.replace(/\s/g, '_').replace(/[[\].:/]/g, '');
