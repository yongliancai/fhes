# 3D 角色與配件素材（批次 E0，2027-01-02）

這裡只有素材與明細，**還沒有任何程式載入它們**（載入、掛骨、換色在批次 E1）。

| 資料夾 | 內容 | 來源 |
|---|---|---|
| `char/char-b-base.glb` | 角色光頭底（1.0 m，21 根骨頭，待機／走路），約 3.3 萬面 | Media（A1） |
| `char/char-b-lod1.glb` | 角色 LOD1，11,754 面（任一髮型加上仍 ≤15,000） | Media（A4） |
| `char/char-b-lod2.glb` | 角色 LOD2，5,000 面 | 本 repo `scripts/build-3d-lod.mjs`（由光頭底減面） |
| `char/char-b-color-mask.png` | 512 px 換色遮罩：R=皮膚、G=上衣、B=褲子（NoColorSpace、flipY=false），三級共用 UV | Media（A2） |
| `hair/hair-0?.glb` | 4 款髮型，掛 `Head` 骨，2,500–2,840 面（原版與 LOD1 共用） | Media（A1） |
| `hair/hair-0?-lod2.glb` | 髮型 LOD2，≤800 面 | 本 repo 腳本 |
| `acc/<id>.glb` | 20 件配件原版（位元組與主人收下版相同） | 主人已收下 |
| `acc/<id>-lod1.glb` | 20 件 LOD1，2,499–2,800 面 | Media（A3） |
| `acc/(head|back)-0?-lod2.glb` | 頭部與背部 8 件 LOD2，800 面（遠處只顯示這兩個部位） | 本 repo 腳本 |
| `manifest.json` | 配件 id、部位、稀有度、掛載骨頭與座標、髮型、膚色 4／上衣 8／褲子 4、座標換算規則 | 由 Media A5 與實測合併 |

- 兩件 LOD2 減不到 800 面：`acc-head-02` 毛線帽 1,880 面（絨球是很多獨立小塊）、`acc-back-03` 噴射背包 892 面；明細 `accLod2Exceptions` 有記錄。
- 腳邊夥伴的 `fitPos` 已加上偏移（外移 12 cm、後移 10 cm，Blender 座標），原始值在 `fitPosSource`（BUG-043）。
- 換色 shader 參考 Media 驗收頁 `outputs\fhes-3d-character-20261221\batchE-assets\verify-batchE.html` 的 `applyColorMaskShader`。
- 所有 GLB 用 `EXT_meshopt_compression` 與 `EXT_texture_webp`，瀏覽器端需要 meshopt 解碼器（WebAssembly）。
- 還沒有：配件合併貼圖（A7，選做）。
- 檢查：`tests/assets-3d.test.mjs`。
