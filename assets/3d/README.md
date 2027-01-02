# 3D 角色與配件素材（批次 E0，2027-01-02）

這裡只有素材與明細，**還沒有任何程式載入它們**（載入、掛骨、換色在批次 E1）。

| 資料夾 | 內容 |
|---|---|
| `char/` | 角色 `char-b`（B 大頭公仔，1.0 m 高，21 根骨頭，待機／走路動畫）：原版 4.5 萬面、LOD1 1.5 萬面、LOD2 5 千面 |
| `acc/` | 20 件配件（頭、臉、手、背、腳邊各 4 件）：原版 1.1–1.35 萬面、LOD1 3 千面；頭部與背部另有 LOD2 800 面（遠處只顯示這兩個部位） |
| `manifest.json` | 配件 id（`acc-head-01`…）、部位、稀有度、檔名、掛載骨頭、掛載座標與座標換算規則 |

- 原版檔案與主人收下的版本位元組相同（`outputs\fhes-3d-character-20261221\models\web\char-b.glb`、`…\accessories\final-glb\*.glb`）。
- LOD 由 `scripts/build-3d-lod.mjs` 產生（meshoptimizer 減面、WebP 貼圖縮小、Meshopt 壓縮）。兩件 LOD2 減不到 800 面：`acc-head-02` 毛線帽 1,880 面（絨球是很多獨立小塊）、`acc-back-03` 噴射背包 892 面；明細的 `accLod2Exceptions` 有記錄。
- 腳邊夥伴的 `fitPos` 已加上偏移（外移 12 cm、後移 10 cm，Blender 座標），原始值在 `fitPosSource`。沒有偏移時，走路擺手的手持物會穿過夥伴（16 組有 14 組）。
- 所有 GLB 用 `EXT_meshopt_compression` 與 `EXT_texture_webp`，瀏覽器端需要 meshopt 解碼器（WebAssembly）。
- 還沒有的素材（要 Media 製作）：4 款髮型拆件（A1）、膚色／上衣／褲子換色遮罩（A2）、配件合併貼圖（A7，選做）。
- 檢查：`tests/assets-3d.test.mjs`（檔案、骨頭名稱、面數上限、腳邊偏移、總大小）。
