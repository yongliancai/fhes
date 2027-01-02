# three.js r188（批次 E1 收錄）

- 來源：three.js r188 官方發行檔（`build/three.module.js`、`build/three.core.js`、`examples/jsm/` 中 5 個檔），MIT，見 `LICENSE`。
- 唯一修改：`examples/jsm/*/*.js` 的 `from 'three'` 改成相對路徑 `../../../build/three.module.js`，因為本專案沒有 import map 與建置步驟。
- 只收錄用到的檔案：GLTFLoader、SkeletonUtils、BufferGeometryUtils（GLTFLoader 依賴）、OrbitControls、RoomEnvironment。
- meshopt 解碼器在 `src/vendor/meshoptimizer/`（meshoptimizer 1.3，MIT），需要 WebAssembly。
