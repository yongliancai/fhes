# FHES v6.2 本機 ComfyUI 美術管線

第 3 輪最新結果（2026-12-04）：**STOPPED_NO_FEASIBLE_METHOD**。核准背景升格與 `b962547` 的 CI 全綠已完成。固定原 prompt／seed／共同白底文字，A 無參考、B 背景參考各一次，都出現混合綠白背景與直立大頭短尾，原 QC 與工程物種判斷均失敗。C 無原生強度參數而跳過。新增推論 2、正式量產 0、候審 0；不產其餘五隻、不換模型、不開下一批、不新增核准。詳細對照、SHA、時間與限制見 QA 最新節；下方前置與第 2 輪紀錄保留為歷史。

第 3 輪（2026-12-03）：使用者已核准 `f2373aa` 的 bg-land，已升格成正式背景並由工具重建 manifest；學生園區背景／SVG fallback 與桌機手機證據驗證中。這次明確授權重新開始 land-03～08，先做最多六次固定原 prompt／seed 的水豚對照實驗。三組共用另存白底校準文字；只有找到物種與風格都可行的方案才進第一批，全部仍候審，不開下一批。以下第 2 輪停輪紀錄保留為歷史，不代表本輪禁止執行已新授權的實驗。

第 3 輪受控實驗：`art/workflows/round3-controlled.json` 保留固定 seed 72785233836267、共同白底校準及方法；A 無圖、B 已核准背景，各先一次（最多各兩次、總上限六次）。實機原生 ReferenceLatent 只有 conditioning / latent，沒有強度參數，C 低強度狗圖因此 SKIPPED，不用 CFG／解析度假裝強度。兩組的原 prompt、額外文字、模型、seed、採樣與後製完全相同，只差參考圖。官方規格連結見設定檔。

白底後製另存為 `white-connected`：沿用角落自動取色及原始所有 QC 門檻，只移除與外框相連的中性白底。舊距離取色會同時挖空封閉的白色眼睛反光；合成白底／白眼／奶油色／藍色對照回歸證明新法保留這些前景、外底透明且不改 PNG。此共同後製套用所有實驗組，沒有修改 QC 驗收門檻；實際毛邊／物種／風格仍需逐圖視覺檢查。

命令：`node scripts/art-comfy-experiment.mjs run --arm no_reference --server http://127.0.0.1:8189`（或 non_animal_background / dog_lower_strength）。每次只送一張，所有 intent／收據／失敗／固定參數存在 ignored 實驗 ledger；不確定送出收據不重送。`review` 僅記錄工程視覺判斷，非使用者核准。只有技術 QC 與物種／風格均成功才 `adopt` 重用同一張水豚，接既有 `--reprocess --cutout-method white-connected` 入候審，不重生水豚。選定方法與設定 SHA 固定後其餘五項一張一張送出，每張 verify／check-diff，任一 OOM／載入失敗／風格漂移即停。

以下兩段是**第 2 輪歷史狀態**（當時背景尚未核准），不代表目前核准清單。

本輪量產結果：在 `92eab14` 的 CI 全綠後，第一張水豚出現狗身份漂移，依規則 **STOPPED_STYLE_DRIFT**。新增推論 **1**、新合格候審 **0**；其他五張未生成，不開下一批。失敗圖只留本機，公開對照只顯示狀態與核准基準。兩狗升格仍有效，`bg-land` 未核准。完整原因及未執行的下一輪校準提案見 QA／ART-007；下方六圖位是原定清單，未代表完成。

2026-12-03 本輪狀態：使用者明確核准 `84f974d` 的成年狗與幼犬；升格、學生園區桌機／手機截圖與本機驗收完成（verify 294/294、三瀏覽器各 55/55）。`bg-land` 仍候審。分支 `feat/v6.2-art`，沿用 Draft PR #3，不合併、不部署。以下 12 月 1–2 日試作結果保留為歷史紀錄。

本輪第一批依使用者最新指示優先處理陸地其他成年圖，**只限** `land-03_adult` 水豚、`land-04_adult` 狐獴、`land-05_adult` 樹懶、`land-06_adult` 小貓熊、`land-07_adult` 穿山甲、`land-08_adult` 耳廓狐。最多六張，逐張視覺檢查；OOM、模型載入失敗或風格漂移即停輪，未交付人工審核前不開下一批。

模型指令另存 `art/workflows/approved-dogs-v1.json`，原 185 項 prompt／物種／ID／世界／稀有度完全不變。兩張已核准狗的正式 WebP 在核對人工紀錄及 SHA 後，合成中性灰參考底板；第一張成年比例為主，幼犬只提供材質連續性，禁止把狗的物種特徵複製到新角色。記錄 profile／workflow／參考圖 SHA。穿山甲依原 prompt 使用洋紅底，不改成綠底。

```powershell
node scripts/art-comfy.mjs export --style-profile approved-dogs-v1 --server http://127.0.0.1:8189
# 每次只送一張，檢視完原 PNG 與透明 WebP 才能處理同一批的下一項。
node scripts/art-comfy.mjs run --keys land-03_adult --budget 1 --style-profile approved-dogs-v1 --cutout-method chroma --server http://127.0.0.1:8189
```

`export --style-profile` 只更新成年 API／UI 範本，不提交生成工作。沒有 profile 的 export 仍匯出三種工作流。正式幼年參考一律使用同角色已核准的後製 WebP，中性灰合成後輸入，避免重新引入原 PNG 的綠反光。自動候審 guard 仍禁止修改核准清單、正式資產與 manifest；本輪兩狗升格是使用者明確核准的獨立人工步驟，不放寬生成器權限。

2026-12-02 追加狗狗修版：成年／幼犬兩圖已更換為 v5 候審，背景保留原圖。本輪 3 次推論（1 次遭 QC 擋下），累計 9 次；對照圖、近似頭身比例與去溢色限制見 `docs/ART-QA-REPORT.md` 最新段落，完整參數見 `pilot-evidence.json`。下列 P3 的六次推論表為首輪歷史。

新版 `calibrate --keys land-02_adult,land-02_young --revision <unique-id> --reason <user-request>` 僅供明確要求的狗狗修版：先存 state／候選／CSV 快照，保留生命週期累計 attempt，每圖本修版最多兩次推論；重複同一 revision 不會重置額度，未完成提交不可開新修版。幼犬仍需 `--paired-test`，正式幼年仍須成年已核准。`--cutout-method chroma-warm` 限兩個狗狗圖位，去背與暖色去溢色可 `--reprocess` 重做，不重新生圖；原 QC 門檻保留。

## P0：現況與硬體

- 原清單共 185 項：72 成年、72 幼年、6 背景、35 道具。每個 prompt 都存在 `PROMPTS.md`；原始清單、物種、收藏 ID、世界與稀有度未修改。
- 原核准圖位為 `land-01_adult`、`ocean-07_adult`、`tech-10_adult`。Git 內只有它們的 WebP；舊原始 PNG、checkpoint、CSV 及 QA 報告沒有提交。本次沒有假造這些原圖或歷史日期。
- 參考使用已核准 WebP 解碼並合成綠底的 PNG 複本；來源與衍生檔 SHA 都有紀錄，原圖不變。
- Windows 11、RTX 5070 Laptop（8151 MiB）、16GB RAM、驅動 591.44；開始時 C 槽約 145GiB 可用。Python 3.12.13、PyTorch 2.14.1+cu130、CUDA runtime 13.0、Node 22.23.1、Git 2.51。
- 沿用官方 ComfyUI v0.46.4 與既有隔離 Python。FHES 另開 loopback `8189`，input/output/user 置於 `art/raw/comfy-*`；原 `8188` 與 SD 1.5 checkpoint 保留。

## P1：模型選擇

| 選項 | 官方依據與限制 | 本次 |
|---|---|---|
| FLUX.2 Klein 4B | [BFL](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) 一般用法約 13GB VRAM；[Comfy 指引](https://docs.comfy.org/tutorials/flux/flux-2-klein) 有 distilled FP8 及多參考編輯。8GB 需以卸載配置實測。 | 官方 FP8 DiT、Comfy-Org mixed FP8 Qwen3 4B、BFL Klein VAE，共約 9.87GB，六次真實推論成功。 |
| SDXL 1.0 base | [原生範例](https://github.com/comfyanonymous/ComfyUI_examples/tree/master/sdxl)、[模型／條款](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0)。Checkpoint 可含編碼器／VAE，多參考 ReVision 另需 CLIP Vision；官方未給所有配置通用的最低 VRAM。 | 備案，未下載或實測。 |
| Qwen-Image-Edit-2511 | [Comfy 指引](https://docs.comfy.org/tutorials/image/qwen/qwen-image-edit-2511) 列出 DiT、Qwen2.5-VL 編碼器與 VAE；[官方模型](https://huggingface.co/Qwen/Qwen-Image-Edit-2511) 為 Apache-2.0。大型組合不適合直接搬到 8GB GPU／16GB RAM；官方沒有此完整工作流的通用最低值。 | 僅後續評估，沒有下載或購買雲端 GPU。 |

實際三個權重的固定 revision、大小、SHA 與授權連結在 `art/workflows/models.lock.json`。下載器只取這三個檔，先 `.part` 續傳、核對長度及 SHA，再改正式檔名；既有同名檔不符時停止。

實測配置停用 pinned memory／節點快取，預留 0.6GiB 顯存，使用動態 VRAM／CPU offload。最高取樣值 7398MiB 包含其他 GPU 程序，不是精確 CUDA high-water mark；未保證所有物種、更多參考圖或更高解析度都不會 OOM。

## P2：工作流

| 類別 | 人員可開啟 | API 格式 |
|---|---|---|
| 成年／道具 | `art/workflows/fhes-character.json` | `art/workflows/fhes-character.api.json` |
| 幼年 | `art/workflows/fhes-young.json` | `art/workflows/fhes-young.api.json` |
| 背景 | `art/workflows/fhes-background.json` | `art/workflows/fhes-background.api.json` |

介面圖為平面 LiteGraph，不依賴子圖版本。使用實際存在的 `UNETLoader`、`CLIPLoader(type=flux2)`、`VAELoader`、`ReferenceLatent`、`Flux2Scheduler`、`SamplerCustomAdvanced`、`SaveImage` 等原生節點。執行前檢查 live `/object_info` 的輸入、接線及模型選項。

三份 UI 圖已放入隔離伺服器的工作流目錄，`/userdata` 可列出；JSON 接線與 widgets 通過測試，API 圖已實際推論。**UI 直接開檔尚未驗證**：瀏覽器自動導覽收到 HTTP 403（疑似來源檢查），電腦操作工具接著因無法可靠辨識瀏覽器網址而中止。一般本機 HTTP 首頁回應為 200，未關閉來源／安全檢查來繞過。可由人員使用本機啟動器進入介面後檢查。

- 成年／道具用三張核准風格圖，幼年用同角色成年圖。
- 英文原 prompt 完整保留，額外替換主體／風格／dog pilot 校準指令另外記錄。
- 角色 1024×1024 PNG → 512×512 透明 WebP；道具沿用保留比例的後製，但本輪未生成道具。
- 背景 2048×1152（16:9）PNG → 1920×864（20:9）WebP，裁切前後都看圖。
- ComfyUI 圖只負責生成。QC、透明 WebP、候審及 Git 驗證由外部管線執行，沒有偽裝成不存在的節點。

## P3：效能與品質

| 圖位 | 提交到 PNG 的時間 | 取樣 VRAM 峰值 | WebP bytes | 狀態 |
|---|---:|---:|---:|---|
| `land-02_adult` | 13.23 秒 | 7398MiB | 121236 | 候審，第 3 次嘗試 |
| `land-02_young` | 10.21 秒 | 7240MiB | 132792 | 配對實驗，第 2 次嘗試 |
| `bg-land` | 18.58 秒 | 7176MiB | 43910 | 候審，第 1 次嘗試 |

以上不含後製／驗證。均為 distilled 4 steps、euler、CFG 1。完整參數、seed、SHA、參考來源及裁切框見 `art/workflows/pilot-evidence.json`。

首張成年圖複製貓身份而遭拒；第二張狗圖的原距離去背造成局部透明及綠邊；第一張幼年圖複製成年站姿。最後校準成短尾垂耳成年狗與坐姿抬掌幼犬。六次推論後停止；重跑相同 pilot 不新增任務。

同一張第 2 次成年 PNG 的比較：原法 55016 bytes、3 個半透明綠邊像素；色度 matte、正確 alpha 合成、縮圖後去溢色及無損 WebP 為 125484 bytes、綠邊 0，身體較完整。原距離法仍為預設；試作明確選 `--cutout-method chroma`，尺寸、背景偏差及邊界門檻沒有放寬，另加深色中性身體保留測試。

成年頭部仍比嚴格的三分之一比例偏大，淺色口鼻／胸部仍有內部綠色反光；這些需要人工決定，不能用「綠邊像素 0」宣稱完全無色偏。幼犬仍須檢查成幼連續性與比例。背景未見人物或動物，20:9 裁切後前景活動區保留。所有輸出都不是人工核准。

## P4：操作與恢復

在隔離美術 checkout 執行。`$Python` 為既有隔離 ComfyUI Python，`$ComfyRoot` 為官方 checkout；本機路徑不要寫入 Git。

```powershell
$env:FHES_PYTHON = $Python
& $Python scripts/art-models.py --comfy-root $ComfyRoot
powershell -NoProfile -File scripts/start-art-comfy.ps1 -ComfyRoot $ComfyRoot -Python $Python
node scripts/art-comfy.mjs export --server http://127.0.0.1:8189
node scripts/art-comfy.mjs dry-run --pilot --paired-test --budget 3
node scripts/art-comfy.mjs run --keys bg-land --budget 1 --server http://127.0.0.1:8189
```

Windows 啟動器以隱藏背景程序執行。macOS/Linux 可用既有 Python 執行 `main.py --listen 127.0.0.1 --port 8189 --offline`，指定隔離的 input/output/user 目錄；未實測 MPS/ROCm 推論。

QC 可另建 venv，只安裝 `scripts/requirements-art.txt`。GPU 套件留在 ComfyUI 隔離環境，沒有全域 pip 修改。

- **續跑**：重跑同一個明確清單。候審者跳過；已提交工作先查 queue/history，不自動重送。舊流程已存的原圖也不默默覆蓋。
- **回應遺失**：以 metadata runId 查找 receipt；無法證明是否接受時停於 `SUBMISSION_AMBIGUOUS`，不猜測重送。
- **checkpoint**：`node scripts/art-comfy.mjs recover` 重播 transaction intent；CSV／候選 upsert 冪等。state 有 previous 副本，檔案以 fsync、tmp、rename 寫入。
- **只修後製**：`--reprocess --cutout-method chroma` 使用既存嘗試 PNG，不重新推論或換 seed。
- **確定失敗後重試**：檢查紀錄後用 `--retry-failed`；未完成提交必須先對帳，每圖最多三次生成嘗試。
- **視覺拒絕**：`reject --key <key> --reason <reason>` 保存失敗嘗試並移除候選登錄，不會核准或覆蓋已核准素材。
- **排他性**：loopback port 共用程序鎖，存活程序不因鎖超時而被搶走；送出前再確認 queue 為空。
- **分類**：OOM、模型載入、API 中斷、receipt 不明、技術 QC、去背 QC、驗證失敗及伺服器忙碌各自記錄。基礎設施錯誤停輪，不損壞其他圖位。

每次嘗試的 API/UI graph、原 PNG、metadata、QC 在 `art/raw/comfy-runs/<key>/<runId>/`。原 checkpoint 有 185 項；CSV 是本次三圖位最新結果，不冒充遺失的歷史。整個 `art/raw/` 維持 gitignore。

## P5：驗收與候審

本機 verify 通過 147 項：原 132 項，以及原 prompt 不變、schema、成年依賴、鎖、斷線、OOM 錯誤回應、損毀 checkpoint 重播、完整模型 partial 恢復、候選 SHA、去背、junction 越界與 SVG fallback。OOM／部分寫入是受控故障測試，沒有刻意耗盡 GPU。六次真實推論沒有 OOM 或模型載入失敗。

完整程式提交 `4080305` 已通過 [Actions 46627725801](https://github.com/yongliancai/fhes/actions/runs/46627725801)：Windows/Linux/macOS verify 各 147/147，Chrome/Firefox/WebKit 各 40/40，零略過。原 CI 缺 Pillow 已重現並修復；WebKit 舊執行器的失敗、無效的軟體渲染實驗及升級至 Playwright 1.65.1 後的結果均保留於 `docs/VERIFICATION.md`／ART-002。歷史崩潰根因未完全證實，維持追蹤。

真實 zoo 相容性預覽只在隔離測試 context 透過路由顯示候選，不改正式 manifest；一般使用者仍看到 SVG。截圖在 `test-results/art-candidates-*.png`。

`art/approved.json`、`assets/creatures/`、`src/data/art-manifest.js`、catalog 及原 prompts 均不改。PR 與現行 main 在受保護 manifest 有既有 add/add 衝突，本次沒有為此改檔、合併或部署。

## 阻斷級重修重算（2026-12-08）

11 件阻斷級重修（`promotionReprocessChecklist`）的處理步驟記在 `art/workflows/reprocess-blocking-20261208.json`（每件的 matte、ops、raw 座標方框與雜湊）。重算：

```
python scripts/art-reprocess.py --art-root <含 art/raw 原圖的目錄>        # 全部 11 件，只驗證不寫檔
python scripts/art-reprocess.py sky-11_young --art-root <dir> --out-dir assets/candidates/reprocess
```

流程：先用 `art-qc.py` 從 raw.png 重建原 matte（必須與審核過的 QC WebP 位元組相同，否則停止），再依序套用 ops，最後用 art-qc 的裁切與無損 WebP。結果須與 `assets/creatures/` 的上線檔像素、位元組都相同。工具不會寫入 `assets/creatures`、`art/approved.json` 或 manifest。WebP 位元組依 Pillow／libwebp 版本而定（上線檔以 Pillow 12.2.0 產生）。

## 後續 182 項未核准素材（首輪歷史計畫）

2026-12-03 更新：兩張狗經使用者核准後，未核准總數為 **180**（含尚未核准的 `bg-land`）。本輪先做上方指定的陸地成年清單，後續批次仍等人工審核；六世界背景、其他成年、道具與成年先核准才做幼年的原則繼續有效。下列 182／179 數字為首輪當時的盤點，並非本輪完成量。

185 項中原有 3 項核准，仍有 **182 項未核准**：本輪 3 個候審／配對實驗圖位，另有 **179 個完全未試作圖位**。不能把候審計作新增核准。

1. 先人工決定狗狗風格、頭身及色偏；幼犬只評估配對能力，不升格正式幼年圖。
2. 依原 batch1 次序補六世界背景及成年角色，以六世界 round-robin、每輪至多六張逐張候審。
3. 肢體複雜、科技、史前及奇幻物種先各測代表，漂移時調整另存的模型指令，不改原 prompt。
4. 道具先測綠／洋紅各一代表，再依原 35 項清單執行；本輪沒有先生成。
5. 成年圖人工核准後才產正式幼年候選；每輪重新做 QC、校驗、verify、diff。
6. 本輪速度不等於 182 項保證工期，須另算後製、驗證、重試與人工審查。OOM／品質漂移即停輪保存，不自動購買雲端 GPU。
