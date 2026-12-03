# FHES ComfyUI 試作 QA — 2026-12-01

## 第 3 輪結案：背景已升格；無可行水豚方法，停止量產（2026-12-04）

報告提交 `eaa80ab` 的 PR CI **47149556149**／push **47149542454** 因 GitHub macOS ARM 容量不足，排隊約 15 分鐘仍未取得 runner 而失敗；Linux／Windows 各 309/309 通過，macOS 與下游瀏覽器不得視為已驗證。ART-013 保留三平台全部檢查，改用同 macOS 26 主版本的官方標準 Intel pool；新提交當前 ARM 執行仍標 NOT_VERIFIED，不重跑舊失敗執行、不再生圖。最終新 CI 結果見 PR／本輪回報。

**STOPPED_NO_FEASIBLE_METHOD**。`bg-land` 已依使用者 2026-12-03 核准升格。修正提交 `b962547` 的 [PR CI 47143101275](https://github.com/yongliancai/fhes/actions/runs/47143101275) 與 [push CI 47143084685](https://github.com/yongliancai/fhes/actions/runs/47143084685) 全綠後才送出實驗。PR 暫存測試合併版本 `796d870` 包含工作中較新的 main `e339a05`（v6.4），三平台 verify 各 **308/308**，三瀏覽器各 **58/58**；WebKit reduced-motion 對照 **58/58**、回應速度診斷通過。本機分支 verify **302/302**、完整瀏覽器各 **57/57**，數量差異為 main 新增測試。PR 保持 Draft，沒有實際合併或部署。

實驗僅 **2 次新推論**（A/B 各一次，總上限六次／每組上限兩次），不做無變數的相同 seed 重複抽樣。兩組保留完全相同的原始水豚 prompt、seed **72785233836267**、另存白底文字、3 個固定模型、1024²、4 steps、Euler、CFG 1、共同白底後製。原 prompt SHA `4c5691319b15d301d9802d059b7bfc7e58685db0d85e18300ef857252b5e0e6b`；實際 conditioning text SHA `64df283a355e1e54ac730f2f29f4aa4bad087cb6266307b75a9b3757ba61438f`。API history 與存檔 workflow 逐項相同；排除參考鏈與輸出檔名前綴後，兩圖實際模型輸入 deep-equal，唯一模型變數確實是參考圖。

| 方法 | 參考 | 技術 QC／視覺 | 推論耗時 | GPU 顯存取樣峰值 | PNG bytes |
|---|---|---|---:|---:|---:|
| A | 無圖 | FAIL：角落偏差 231.4 > 45；綠白兩塊背景、地面陰影；直立、大頭、可見短尾，不符合成年水豚規格 | 10.52s | 7208 MiB | 1002456 |
| B | 已核准 bg-land，0.25MP | FAIL：角落偏差 243.28 > 45；同樣混合綠白、陰影、直立大頭短尾 | 9.77s | 7240 MiB | 875987 |
| C | 低強度狗圖 | **SKIPPED / NOT_VERIFIED**：實機 ReferenceLatent 只有 conditioning／latent，無 strength／weight；不拿 CFG 或解析度假冒強度 | — | — | — |

顯存是 `nvidia-smi` 全卡取樣值（含其他程序），不是 CUDA allocator 精確峰值；每組 n=1，不宣稱普遍速度差異。兩組未再複製狗，材質接近霧面公仔，但這不代表物種／比例成功。兩張被白底遮罩視為前景的綠板延伸到畫框，造成貼邊 QC；不能把這說成水豚身體本身被裁切。沒有輸出或登錄透明 WebP 候選，沒有調低門檻。

[三方法＋已核准狗對照](../assets/candidates/round3-capybara-controls.webp) 與 [完整測量／SHA](../assets/candidates/round3-capybara-controls.json)。對照中的 A/B 僅為明確標示 QC FAIL 的縮圖證據，原 PNG 留本機；C 沒有假造圖片。已目視原圖與整張對照。第一批 [亮底狀態](../assets/candidates/round3-land-adults-light.webp)、[深底狀態](../assets/candidates/round3-land-adults-dark.webp) 顯示 0/6 新候審，空位清楚標示未量產，不拿上一輪拒絕圖或耗時冒充本輪結果。

| 第一批 key | 物種 | 世界 | 稀有度 | 正式量產 QC／耗時 |
|---|---|---|---|---|
| land-03_adult | 水豚 | land | common | NOT_VERIFIED；只有上述兩次失敗診斷，未產候選 |
| land-04_adult | 狐獴 | land | common | NOT_VERIFIED／未生成 |
| land-05_adult | 樹懶 | land | common | NOT_VERIFIED／未生成 |
| land-06_adult | 小貓熊 | land | rare | NOT_VERIFIED／未生成 |
| land-07_adult | 穿山甲 | land | rare | NOT_VERIFIED／未生成 |
| land-08_adult | 耳廓狐 | land | rare | NOT_VERIFIED／未生成 |

兩張每次生成後 verify／check-diff 都 **PASS**；[稽核](../assets/candidates/round3-audit.json) 證明 history 10→12、11 個受保護檔案 SHA 不變、queue 為空、正式生成 0、候選 0。拒絕圖 `adopt` 負面驗收確實失敗，無成功 selection，量產 gate 保持關閉。獨立實驗 ledger 保存原 prompt、校準、實際圖引用、API/UI graph、seed、時間、模型 SHA、輸出 SHA、QC、失敗與工程視覺判斷；既有 pipeline-state／generation-log 指向它，上一輪拒絕原圖與 checkpoint 不冒充新候選。所有待核准素材維持 SVG fallback；六張既有核准資產不變。

**結論／建議**：這次觀察到 A/B 都未再照搬狗，但也都無法同時通過水豚物種、比例與白底。低強度狗組未執行，不能量化狗參考的因果或強度效果。沒有成功方法，不選擇量產方案，也不自行換模型。原綠底敘述與白底校準互相競爭是合理待測假說；本輪未改這個變數，不能宣稱已證實唯一因果。下一輪建議獨立處理背景指令衝突，再驗證成年水豚四足／無可見尾巴與頭身比例；這個新實驗 **NOT_VERIFIED／尚未執行**，原始 prompt 檔仍不得改寫。最終報告提交的 CI 狀態見 VERIFICATION。

## 第 3 輪：bg-land 人工核准與升格（2026-12-03）

**使用者於 2026-12-03 核准** `f2373aa` 的陸地背景。既有 QC 重新裁切後與已審 WebP 的 SHA 完全相同；透過 `art-process.py --promote-candidates bg-land` 核對人工紀錄、PNG/WebP SHA 及 1920×864 RGB，再直接複製審過位元組，由工具產生 BACKDROPS 清單。沒有手改 manifest，五張已核准角色 SHA 不變。角色仍檢查 512² RGBA，背景採獨立規格，沒有降低 QC 門檻。

補上學生園區讀取核准背景的缺口：背景在原 SVG 棲地下方保留 fallback、圖片在動物與裝飾前插入，不覆蓋角色互動。沒有核准背景的世界仍用 SVG；圖片載入失敗時原 SVG 地面仍保留。真實學生頁使用合成 API/帳號，檢查背景 HTTP SHA、1920×864 解碼、圖層順序、20:9 顯示與成年／幼犬約 33.3%／24.7% 場景高度。桌機與手機截圖已目視確認狗站在前景草地，沒有額外裁切或站到池塘。

定向 E2E **2/2 PASS**（含未核准世界與載入失敗 fallback）；完整 verify **296/296 PASS**；Chrome、Firefox、WebKit 各 **56/56 PASS**，零略過。CI **NOT_VERIFIED（待推送）**。截圖：`test-results/approved-bg-land-{adult,young}-{desktop,phone}-{chromium,firefox,webkit}.png`；公開 WebP：`assets/candidates/bg-land-student-{adult,young}-{desktop,phone}-round3.webp`，四種尺寸／階段皆已目視確認。下一階段水豚實驗尚未送出。

實驗控制已由使用者確認：各組沿用原水豚 prompt 與 seed，使用同一份另存白底校準文字，只改參考圖。官方原生 ReferenceLatent 的本機 schema 只有 conditioning／latent，沒有參考強度欄位；第三組不以解析度或 CFG 充當參考強度，若工作流維持此介面即 SKIPPED。

升格提交 `bab645d` 的 CI **47129624968 FAIL**：WebKit 正式 E2E 56/57，稀有度文字仍在淡入中時被量到對比 3.77（門檻 4.5）；其他必要工作通過。後續 reduced-motion 57/57 僅診斷，不算驗收。ART-009 改為等待有限的實際畫面動畫完成，不延長 timeout、不重試或放寬斷言；刻意拉長原淡入的回歸與原 axe 測試 2/2 PASS。修正 CI 全綠前維持本輪零次生圖。

三組共同白底後製：角落自動取色＋外框相連中性白底去除。合成圖對照證明舊距離取色會挖掉白色眼睛反光，新法保留白眼／奶油色／藍色，外底仍透明，原始像素不改。原尺寸、角落偏差、貼邊、透明度及綠邊等檢查保留。實際生成效果目前 NOT_VERIFIED。

修正前置檢查：verify **302/302 PASS**；Chromium／Firefox 完整各 **57/57 PASS**，修正的登出競態案例再各 **1/1 PASS**；WebKit 修正後完整 **57/57 PASS**（481.51s），零略過。WebKit 另一個 P3 Google 測試曾 56/57 失敗：一般 Google 按鈕 selector 誤把尚未登出帳號頁的重設密碼按鈕當成登入按鈕。ART-011 以暫停合成登出請求確實重現，保留原斷言並等待真正登入表單。ART-010 另修復模擬收據遺失／OOM 後再看失敗紀錄會覆寫分類的問題。以上均未用新增真實生圖測試。

## 2026-12-03：首批量產遇物種漂移，第一張即停輪

在升格修正提交 `92eab14` 的 [CI 47047417057](https://github.com/yongliancai/fhes/actions/runs/47047417057) 全綠後才送出第一張。**本輪只新增 1 次推論、0 張合格候審**；原有 9 次歷史變成 10 次。水豚被生成成狗，依使用者的「風格漂移即停輪」規則停止，其餘五張未送出。沒有追加校準、重試、下一批或新人工核准。

| key | 物種 | 世界 | 稀有度 | QC／狀態 | 生成耗時 | 失敗原因 |
|---|---|---|---|---|---:|---|
| land-03_adult | 水豚 | land | common | 技術 PASS；視覺 FAIL／rejected | 11.79s | VISUAL_QC_FAIL / STYLE_DRIFT：照搬狗身份 |
| land-04_adult | 狐獴 | land | common | NOT_GENERATED / NOT_VERIFIED | — | 前項漂移停輪 |
| land-05_adult | 樹懶 | land | common | NOT_GENERATED / NOT_VERIFIED | — | 同上 |
| land-06_adult | 小貓熊 | land | rare | NOT_GENERATED / NOT_VERIFIED | — | 同上 |
| land-07_adult | 穿山甲 | land | rare | NOT_GENERATED / NOT_VERIFIED | — | 同上；洋紅底未實測 |
| land-08_adult | 耳廓狐 | land | rare | NOT_GENERATED / NOT_VERIFIED | — | 同上 |

實際 API graph 與保存版本逐項相同；原英文 capybara prompt、seed `72785233836267` 與輸出檔名已核對。原 prompt 與 185 項主資料不變。觀察到本次雙狗 ReferenceLatent 條件保留了參考身份，未達成跨物種材質遷移。**參考強度／順序的因果消融為 NOT_VERIFIED**；本輪依停輪規則不再推論，不能宣稱已解決。

取樣顯存最高 **6952MiB**（含其他程序，非 CUDA 精確峰值）；PNG **1024×1024、886077 bytes**；WebP **512×512 RGBA、102870 bytes**，半透明綠邊 0、背景角落偏差 7.55；技術 QC、生成後 verify、check-diff 均 PASS。物種仍錯，已移除候審登錄並將 WebP 移到本機 run 的 `visual-rejected.webp`，正式圖鑑保持 SVG。錯誤物種的耗時不能作合格素材吞吐估計；沒有 OOM、模型載入失敗或 API 中斷。

公開六圖位亮／深底狀態圖：`assets/candidates/land-adults-20261203-{light,dark}.webp`；逐圖 prompt／seed／SHA／QC：`land-adults-20261203-review.json`。**失敗圖不提交 Git**；本機含失敗圖的並排診斷為 `art/raw/round2-style-drift-{light,dark}.webp`；PNG、API/UI workflow、metadata、QC 及失敗 WebP 在 `art/raw/comfy-runs/land-03_adult/ceb2fa73-ec94-4e67-b8cd-e6bc2b4c9c82/`。state、CSV 保留一次嘗試與視覺拒絕原因；11 個受保護檔案 SHA 未變，queue 為空，`bg-land` 繼續候審。

後續先討論跨物種身份隔離：例如既有水豚輪廓作主要解剖引導，兩狗只供較低解析度的材質參考。方案 **NOT_VERIFIED、未執行**；不改原 prompt、不下載新權重，先單一水豚少量校準，物種／比例／色偏通過後才重新排第一批，仍逐批人工審核。

## 2026-12-03：使用者核准狗圖，完成本機升格驗收

**使用者於 2026-12-03 核准** `84f974d` 的 `land-02_adult` 與 `land-02_young`：成年頭高約 35%、幼犬約 48%，採已審過的去綠色反光版本。這項明確核准取代下方歷史紀錄的候審／配對實驗限制，只限這兩個確切雜湊。`bg-land` 仍是 `review_pending`，不得加入正式背景清單。

升格前以既有 QC 重新後製，兩張均 PASS，輸出 SHA 與已核准候選逐位元組相同。`art-process.py --promote-candidates` 核對人工核准紀錄、原 PNG、已驗證候選與兩種 SHA，直接複製已審 WebP，再由產生器建立 manifest；既有正式圖不重新編碼。未核准 key、SHA 不符及覆蓋不同正式圖片均拒絕。三張原風格基準仍須保持原始 SHA。

桌機／手機學生園區的定向驗收：**PASS 1/1**，涵蓋成年／幼犬各兩種尺寸。新增測試使用真正學生頁、測試 API 和合成帳號，檢查正確階段 href、HTTP 回應 SHA、512×512 解碼、圖片可見範圍及未核准水豚的 SVG fallback；沒有候選路由替換。四種 Chrome 截圖均已目視確認狗圖確實顯示。截圖為 `test-results/approved-dog-{adult,young}-{desktop,phone}-{chromium,firefox,webkit}.png`，PR 可見 WebP 證據位於 `assets/candidates/approved-dog-student-{adult,young}-{desktop,phone}.webp`。完整 verify 294/294；Chrome、Firefox、WebKit 各 55/55，零略過。CI 結果見 `docs/VERIFICATION.md`。

下方 2026-12-02 與 12-01 段落為歷史候審狀態，並非本輪核准決策。

## 2026-12-02：狗狗比例與綠色反光修版（歷史候審）

使用者要求只修成年狗與幼犬，維持少量候審。本輪新增 **3 次推論**：成年第 1 張被 QC 擋下，成年第 2 張及幼犬第 1 張進入候審。歷史合計 9 次，沒有重新生成背景或其他圖位。新版與舊版對照：`assets/candidates/dog-review-20261202.webp`。

| 項目 | 成年狗 | 幼犬配對實驗 |
|---|---|---|
| 頭身比例 | 頭高約 35%，較長軀幹與腿，降低幼態 | 頭高約 48%，圓身、短腿、坐姿抬掌 |
| 估測方式 | 頭頂不含耳尖至下巴／頭頂至腳底，人工近似值 | 同左；不是自動解剖評分 |
| 顏色與透明度 | 暖棕毛、奶油口鼻／胸部，去除內部綠偏及去背缺口 | 參考新版成年身份，奶油色與臉部特徵連續 |
| 生成時間／取樣顯存 | 12.35s／7391MiB | 10.99s／7359MiB |
| WebP | 512² RGBA，113726 bytes | 512² RGBA，112152 bytes |
| QC | PASS；半透明綠邊 0 | PASS；半透明綠邊 0 |
| 審核 | review_pending，未核准 | review_pending，experimental，僅配對測試 |

原 prompt 不變；另存 v5 指令，以中性灰參考底板減少綠色環境干擾。成年使用比例引導圖＋三張原核准風格圖；幼犬使用比例引導圖＋新版成年候選。引導圖是本機中間資料，最終圖片由 ComfyUI 重新生成，不將拼接引導圖當成成品。

原 PNG 仍有部分綠色光染，透明 WebP 明確選擇 `chroma-warm`：依實際 key 色正規化去背、保護暖色毛區、恢復封閉的內部去背缺口，再對暖棕／奶油區的過量 G 通道作去溢色；保留原 PNG。原距離法仍為預設，解析度、背景均勻度、畫面邊界及檔案條件沒有放寬。視覺檢查含淺色／深色襯底，仍須人工決定比例、色調與尾巴造型是否採用。

本輪失敗：只加文字與灰底的 v4 仍頭大、長尾，且灰綠底被舊固定色度門檻誤留，觸發 `subject_touches_frame_edge`。v5 的早期去背又誤傷口鼻／頸部，已用同一 PNG 修復，沒有追加推論。失敗 PNG、後製比較與舊候選均保存在本機 calibration／run 目錄。測試與 metadata 詳見 `art/workflows/pilot-evidence.json`。

以下為 12 月 1 日歷史紀錄，不代表目前候選的雜湊或品質狀態。

三圖均為 `review_pending`，不是人工核准；幼年另標 `experimental: true`。參數、SHA、效能及引用來源在 `art/workflows/pilot-evidence.json`。

| 檢查 | 成年狗 | 幼犬配對實驗 | 陸地背景 |
|---|---|---|---|
| 輸出 | PNG 1024² → RGBA WebP 512² | PNG 1024² → RGBA WebP 512² | PNG 2048×1152 → RGB WebP 1920×864 |
| 技術 QC／verify／diff | PASS | PASS | PASS |
| 方向／主體 | 完整單一狗、三分之四朝左、垂耳短尾 | 同色狗、坐姿抬前掌，與成年站姿不同 | 未見角色、動物、文字或商標 |
| 半透明綠邊像素 | 0 | 0 | 不去背 |
| 檔案 bytes | 121236 | 132792 | 43910 |
| 系列 | 霧面軟膠、棚拍光線近於基準 | 色彩、臉部及材質有連續性 | 圓樹與黏土微縮材質、較柔和 |
| 待人工決定 | 頭部仍偏大，口鼻／胸部有內部綠色反光 | 幼年比例與色偏；僅配對實驗 | 地面透視、景深是否適合園區實際大小 |

背景同時檢視原 16:9 及裁後 20:9：頂部移除約 14%、底部約 6%，前方活動區與地面仍在，未見不合理主景裁切。網頁預覽以隔離測試路由替換來源，不改正式 manifest。

## 失敗與比較

- 成年第 1 張複製貓身份，標為 `VISUAL_QC_FAIL`，不當作狗狗候選。
- 成年第 2 張已是狗；距離去背有局部透明及 3 個綠邊像素，`CUTOUT_QC_FAIL` 擋下。測試色度 matte、alpha 合成、縮圖去溢色及無損 WebP，改善至 0，仍低於 300KiB。
- 成年第 2 張與幼犬第 1 張有頭身／長尾／同站姿問題，保存後再校準。最後保留成年第 3、幼犬第 2、背景第 1 張；共六次推論後停止。
- 原 prompt 不變，模型指令另外保存。QC 門檻未降低，距離去背預設保留。綠邊 0 不等於完全沒有內部綠色反光。

## 五角度交叉檢查

1. **模型工程**：官方權重 SHA、原生節點、多參考與本機卸載跑通；其他模型和 GPU 後端沒有冒稱實測。
2. **遊戲美術**：物種、肢體、方向、材質、成幼連續性及裁切已檢視；比例、色偏和 IP 仍待人工審核。
3. **前端**：透明 WebP、尺寸及體積通過；正式 SVG fallback 保持。隔離 zoo／手機預覽由 E2E 留存。
4. **資安授權**：loopback API、固定來源與 SHA，權重／原圖／本機路徑不進 Git；模型商用條款不取代參考圖或輸出的公開使用審查。
5. **測試工程**：鎖、六張上限、成年依賴、失敗分類、receipt 查找、損毀 checkpoint、CSV 去重及候選 hash 已測；跨平台 CI 結果見 VERIFICATION。MPS/ROCm 推論未測。

正式升格需人員另行審查授權。本次不執行正式資產寫入、不合併、不部署。

## 驗收執行紀錄

- 本機完整 Chrome E2E 40/40 通過；桌機與手機截圖均確認圖像載入、實際顯示，沒有僅驗證空容器。
- 整合 CI `46622070566`：Windows/Linux/macOS verify 各 147/147，Chrome/Firefox 各 40/40。WebKit 為 39/40，新增美術預覽通過，既有帳號測試發生 renderer crash。失敗 artifact `15474635540` 的時間線明確記錄 `PAGE CRASH`，未見該頁應用程式 JS 例外。
- Linux WebKit 的 Mesa llvmpipe 實驗失敗（38/40），覆寫已移除。升級至固定的 Playwright 1.65.1 後，完整程式提交 `4080305` 的 CI `46627725801`：三作業系統 verify 各 147/147，三瀏覽器各 40/40，零略過。未改測試斷言或對比門檻。歷史崩潰的內部根因仍未完全證實，持續追蹤；完整失敗紀錄見 `docs/VERIFICATION.md`／ART-002。
