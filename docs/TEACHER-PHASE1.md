# 老師工作台第一期：繁中合成試用指南（2026-12-09 第四輪修正）

本指南只供本機、假 Google 授權與合成學生試用。第一期包含總覽、加扣分／更正、固定兌換清單各 +30、試算表開頁期間同步；沒有第二期收藏、100 次進化或正式部署。

## 開始與裝置版本

1. 在本工作區執行 `npm ci`，接著 `node scripts/teacher-phase1-demo.mjs`。會開啟全新暫存 Edge／Chrome、12 位合成學生與記憶體試算表，外部資料服務被阻擋，正式學生 API 已清空。請勿改成真實 Google 登入或貼正式試算表。
2. **所有老師裝置須一起升級；舊裝置先升級再同步，不可用舊版接同一份試算表。** 舊版不理解更正鏈與新 XP 投影，不能把舊版顯示的 XP 當驗收依據。多人／多裝置試用請使用同版本的假授權與合成副本。這輪版本記號為 `v6.2.2`（包含裝置停用流程），同步與學生發布入口先顯示待處理數量／名稱，詳細收據及處理按鈕在同步詳情。
3. 關閉瀏覽器或在終端按 Ctrl+C 可結束。暫存資料不會放進一般瀏覽器帳號。需要保留試用狀態時，先從「管理與備份」匯出合成備份。

## 路徑一：今日總覽與正常入口

選班級，確認今日操作、小隊分數與待處理；試按 +1，再開「學生與提醒」「作業與待處理」「排名與紀錄」「圖鑑與園區」「管理與備份」。切換另一班、空班與刪除最近班後，應回到可用班級或建立入口。縮至 768×1024 檢查平板；「投影閱讀」只顯示共用摘要／小隊，不顯示姓名、愛心、老師更正紀錄或殘留個人通知。

## 路徑二：加扣分、批次與原始事件

用「＋ 加扣分」選單一學生、單一小隊、全班每位學生或所有小隊，輸入正整數固定量、加／扣與選填原因。下一步逐一核對對象、原分數→新分數、總影響，再確認；名單或資料變了就必須重新預覽。扣分真的扣分數，可能出現負餘額；愛心仍是另一種提醒，小隊帳不會乘以人數。

在「歷史」選日期，對任一允許的分數事件按「查看／修正」，填必填理由再確認更正或撤銷；同一批可選成員單筆，或按「整批復原」。已撤銷成員跳過，更正過的按目前有效值復原；後來事件保留。

**原始事件的值、原因、時間與 ID 不直接覆寫或刪除。** 更正另留差額事件、來源、改前／改後、原因及時刻。正常兩次順序更正可繼續操作。若另一裝置替換來源後，晚一步的後續更正不再符合來源值或版本，會顯示「分數更正鏈需處理」，列出事件 ID、來源 ID 與改前／來源現值。失配後續保留但暫不計入分數與 XP，畫面暫列可驗證前段；只暫停受影響學生／小隊的計分與結算，其他人可繼續，包含待處理對象的整批計分會整批拒絕。本班投影與發布待處理完才開放。

遇到這種情況請先匯出合成備份，從原裝置、備份與版本差異核對。可從同步文字燈開詳情，閱讀「目前可驗證來源」與「失配更正主張」兩邊數值，再按 **「以目前可驗證版本為準，將失配的後續更正標記已處理」**。例如目前來源是 0 分，失配主張 6→5 分，確認後維持 0 分，失配差額 -1 不計入。取消不改資料；明確確認只新增處理記號、時刻及原因，原事件／時間／原因完整保留。處理後可同步、重開仍有效，該對象可繼續加扣分。若仍不能判斷，保持需處理並從原裝置／備份恢復一致來源；不要重編 ID、手改來源或刪後續事件。

處理記號綁定當時整條來源鏈；另一裝置改了來源或新增後續疑義，會再次要求核對，不沿用舊確認。其他對象可先「部分結算」，畫面列出尚未結算的對象；處理後可更新今日結算，重開時會補齊過去部分結算中曾被保留的對象，原本已結算的其他對象保持原值。既有完整歷史快照不回寫。

**已有任何後續更正的來源不能再直接修正或撤銷，即使後續已失配或標記已處理。** 例如 A 將 4→6→5、B 將 4→7，同步保留 B 並處理 A 的失配後，7 分那筆顯示「查看軌跡」，不能再改成 9，避免覆寫已存在的後續 ID 與證據。畫面會說明拒絕原因；需要調整時，新增獨立加扣分並註明原因。尚無子更正的有效末筆仍可正常更正；整批若包含受保護來源，整批拒絕，其他成員也不會部分寫入。舊表單提交時會在同一交易重讀再檢查，新增事件採不覆寫的新增操作。

## 路徑三：舊班全部固定項目各 +30

新班已使用 40／50／45／40 並有完成記號，不再加一次。要試舊班，可先匯出合成備份，再於此暫存試用載入 `tests/fixtures/backup-v5.1.json` 合成備份。

進入該班「班級設定」，自訂固定品項先按儲存，再重新開設定，按 **「現有全部固定項目各 +30（本班一次）」**。預覽列出每項品名、原價→新價及項數；取消不變，明確確認才在同一交易套用。這也包含自訂固定清單，每班獨立；歷史成交、當時扣款與「其他／現場自填」不改。同步、重開、重複操作或另一分頁的舊設定不得重加；清單／版本已變會拒絕過期預覽。

前一版 Draft 未寫標記的「完整四項新預設」會保守視為已處理，避免將新班或曾按舊升級鈕的資料重加；完全同名同價的自訂清單也會被保守保留。其他未標記舊固定清單均可確認加價。此規則已取代先前「只升級完全舊預設」的說法。

## 路徑四：07:00／16:00、待補與恢復

點同步文字燈看試算表上次成功、具體待補時段與原因、下次條件以及獨立的學生發布狀態。終端輸入 `07`／`16` 可跳合成台北時鐘，`offline`／`online` 模擬網路，`expire` 模擬授權過期；回畫面按既有「重新連線」恢復。

**07:00／16:00 只在頁面開著、網路與 Google 授權有效時執行；頁面關閉或未授權時沒有背景定時。** 授權通常約一小時到期，早上連線不保證下午仍有效。到時離線會顯示「16:00 待補：等待網路」，過期顯示「16:00 待補：需重新連線」，不冒稱已完成；重開、回前景、恢復網路或重新授權後，按條件補應做同步，完整成功才記收據。兩個錯過時段可由一次成功涵蓋。

未解衝突、壞列、並發或不一致更正鏈不會記為時段成功；**每日時段重試**先等 10 分鐘，再等最多 15 分鐘，等待窗內每 30 秒只更新狀態，不重打 Sheets。這個等待窗不壓住一般資料變更後的自動同步或網路恢復；手動同步、明確版本選擇、主動重新連線也可立即再試，仍保留單飛、跨分頁鎖與 rev／CAS 檢查。試算表成功不代表學生系統已發布。

### 新版的裝置版本發布閘門

最低相容版獨立定義為 `MIN_COMPATIBLE_VERSION = 'v6.2.2'`，程式版本為 `TEACHER_APP_VERSION = 'v6.2.2'`。往後程式版本增加時，介於最低相容版與程式版之間的裝置仍可發布。**只有資料格式或必要解讀不相容時才提高最低相容版**，一般介面修正／相容功能不可連動提高門檻。觀察、舊版記號與升級解除都使用同一最低相容版；第三方／未知版本仍依原相容模式處理。

同步若讀到同一份 Sheet 的既有 `SyncMeta.appVersion` 低於 `v6.2.2`，會保留該裝置 ID、版本、列版本與寫入裝置，並以中文暫停**這台新版**的手動、自動及「以這台的資料覆蓋」發布。自己的新版標記、其他裝置代寫、刪除舊列、未標記或較舊的收據都不能解除已知舊版阻擋。

仍在使用的裝置：先升級，再由同一裝置 ID 自行同步，寫入新版版本記號與較新的列版本；其他新版裝置也須同步讀到這張收據。已知舊裝置不會因時間過了就被假定升級。

**遺失、歸還或已停用的裝置**：在同步詳情的「老師裝置版本與發布限制」，展開「查看裝置與停用紀錄」，按該裝置的 **「這台舊裝置已停用」**。預覽核對名稱、ID、最後版本、列版本與最後同步時間；沒有資料會顯示未知。最後同步時間是裝置回報，不代表整批成功。確認已不再使用才按確認，取消不寫入；資料已變會要求重新預覽。從學生發布視窗也可按「查看同步詳情／處理舊裝置」到此處。

確認只追加綁定這份 Sheet、該 ID 與當下收據的停用記號，原裝置列／原事件完整保留；同步後其他新版裝置也能收到，重試不改原確認時刻。**舊裝置回流寫入較新列會重新封鎖**，舊停用記號不能代替新的升級或確認；若不能判斷是否真正停用，先取消核對。較舊收據、同 rev 的矛盾內容、其他裝置代寫或自己的新標記，都不能自動沿用過時確認。

若看到 **「請檢查試算表是否被手動改過」**，表示同一裝置同一列版本曾出現不同內容。先匯出備份，展開同步詳情，核對列出的每組名稱、版本、寫入裝置與時間；不要手改／刪除原列。仍在使用的裝置須升級並自行同步較新收據。已遺失或停止使用時，按 **「已核對矛盾，確認這台裝置已停用」**，再次核對所有內容後明確確認。取消不寫入，預覽期間觀察證據有變會拒絕；舊有資料若未保存較早的矛盾內容，詳情只能顯示仍可取得的收據，請同時核對備份。新確認僅適用已核對的內容，原列與先前確認都保留；同步後可傳遞到其他新版裝置。**出現未確認的新矛盾或較新列的舊版真實寫入，都會重新阻擋**，不可把一次確認當永久放行。詳見 [本輪小改邊界](MIN-COMPATIBLE-VERSION.md)。

這使用既有 SyncMeta JSON 的獨立列與本機 meta 交易，A–G／所有表與 IDB 版本不變，沒有服務端契約或強制遷移；沒有刪除原裝置，也不是永久信任該 ID。

全新瀏覽器也會核對已同步確認中的歷史證據；同列版本若出現未核對的新內容，即使標記為相容版本仍須處理。較高列版本若是其他裝置代寫或版本未知，也不能冒充原裝置升級。只有原裝置自行寫入較新且達最低相容版的收據，或教師核對當下證據後明確追加確認，才能解除已知阻擋。共享證據在預覽期間新增也會拒絕舊預覽。

未標記的舊資料顯示「證據不足」提醒並保留既有發布行為。這只能辨識已同步且有可讀版本記號的宣告裝置 ID，不能證明實體裝置身分、未同步裝置或所有老師已完成升級，也不能攔截尚在跑舊程式的發布。升級前請停止舊程式使用同份資料；閘門不是服務端安全控制。

## 回滾與限制

**回滾前先留本輪合成備份**，包括更正鏈、班級加價標記與原始事件，另留目前試算表副本；確認所有老師裝置停止接這份試用 Sheet，再回退程式。舊版只能讀數字差額，不能保證新更正的 XP 或鏈驗證，不能用舊版接目前同份 Sheet 來「修」帳。回退程式不會自動移除／還原新事件；沒有一致舊資料證據時先保留現場。

真實 OAuth、實體平板／投影硬體及正式資源不是本輪驗收。合併、轉 Ready、approve、部署與第二期需另由 Chief 管理。以下保留工程英文說明供查核。

現有更正鏈投影演算法的合成量測見 [效能實測與限制](TEACHER-PHASE1-PERFORMANCE.md)。最大實測10,000筆並非產品硬上限；瀏覽器完整操作與更大資料量尚未由這份Node量測證明，效能重構留後續處理。

# Teacher workbench phase 1 (engineering reference)

Scope: today's overview, teacher score operations, personal redemption defaults, and Sheets scheduling/conflict clarity. The existing homework, class management, collection and student publishing remain separate workflows. No new collection system, interaction evolution, shared student API DTO, backend, art or deployment is included.

## Local synthetic trial

Run `npm ci`, then `node scripts/teacher-phase1-demo.mjs`. It opens the system Edge/Chrome in a fresh temporary browser context, with a synthetic teacher, synthetic class and in-memory Sheets emulator. All non-local HTTP data services are blocked or handled by the fake Google/Sheets routes; `STUDENT_API_BASE` is blank in this context. Do not use a real Google sign-in or a production spreadsheet. Closing the browser or Ctrl+C ends the demo; no class is copied to a normal browser profile.

1. Overview: use the class selector, +1, student/homework/history/collection entries and management/backup section. Toggle projection to show only aggregate and team information. Resize to 768×1024 for tablet. Remove synthetic students or create another class to inspect empty/fallback behavior.
2. Scores: choose single student, single team, every student or every team; enter a positive integer and direction, optional reason, then inspect every target's before/after and total before confirming. Negative balances are allowed by the existing ledger and are explicitly shown. In History, open any permitted score record (including an older date), enter a correction or revoke with a required reason; batch members have individual controls and whole-batch undo. Later events remain in the ledger.
3. Redemption: new classes use 40/50/45/40 and carry an applied marker. Old classes offer a one-time, explicitly confirmed preview of every saved fixed item, including custom ones, at +30 each. Historical redemption events and on-the-spot items never change. Exact new-default Draft lists are conservatively recognized as already processed.
4. Sync: click the text status light for Sheets success time, Taipei 07:00/16:00 next/due slots, receipts and authorization status. The demo terminal accepts `07`, `16`, `offline`, `online`, `expire` and `quit`; expired authorization requires the existing reconnect button. Both missed slots can be covered by one successful complete sync. Device naming and explicit primary assignment are under details. The student publishing line is independent and this demo does not configure a student server.

For automated coverage run `npm run verify` and `npm run test:e2e`; the focused browser cases are `node --test e2e/teacher-phase1.e2e.mjs`. These use synthetic authorization and local/memory services, never production data.

## Event and storage contract

- Existing IDs, kinds, statuses, `delta`, `batchId`, `undoOf`, `undone`, `redeem`, `xpv`, `xpGroup` and IndexedDB stores are retained. No database version upgrade. Batch membership is captured at preview; the transaction rereads class/roster/events and rejects a changed preview. Reads and writes happen in one IndexedDB readwrite transaction. Existing originals use `put`; newly added events use create-only `add` with an ID precheck. A collision aborts all source updates and additions, leaving disk and memory untouched. Any existing child, including handled/quarantined evidence, reserves its correction ID permanently.
- A new correction is one compensating score event: `id = fix|sourceId`, `undoOf = sourceId`, `delta = desiredValue - currentValue`, and audit `correction = {from,to,reason,at,xpAt,sourceHash?}`. Mutable undone/update bookkeeping is excluded from the semantic source hash. Source identity/from-value/hash and path validation detect stale descendants/forks. Invalid descendants remain intact but quarantined; only affected targets are held, with a visible provisional prefix. An explicit Chinese confirmation can add optional `revisionResolution {fingerprint,at,reason,sourceId,actual,verified,from,to}` to each affected event in one reread/check/write transaction. The preview distinguishes the verified prefix from a raw unverified upstream claim. The fingerprint binds the connected chain; new/changed evidence requires another confirmation. Handled descendants remain excluded from score/XP. Legacy audits without a hash remain readable against available identity/value evidence. Revocation/undo has `to:0`.
- Score/earned remain a linear sum of confirmed originals and validated compensations, with redemption excluded from earned. Hearts are untouched. XP follows the same validated chain head, preserving original `xpGroup`, `xpv` and XP effective time; legacy events without XP are not backfilled or reactivated by a stale descendant. Already granted collections and full settled snapshots stay intact. Partial snapshots omit unresolved targets and carry optional `revisionPending`; a later completion retains already settled target values. Class publication/projection remains blocked until all issues are handled; raw events stay available for backup/reconciliation.
- Every teacher device should use this version for the new correction UI/XP projection. Old code still reads the ordinary numeric compensation, but does not know the optional corrected XP amount. Legacy files/rows are readable without rewriting their IDs or historical amounts.

## Sheets and scheduling compatibility

- All 11 tables, A–G headers, readable columns, row IDs, JSON transport, revision increments, errors, tombstones, deduplication and row reread protection remain. No destructive sheet schema migration. `syncState` has an optional local `base` snapshot for Chinese common-value comparisons; old hash/rev/row-only state still works and gains a snapshot after confirmation.
- The account/spreadsheet-local `sync.dailySchedule` persists `startedAt`, `completedThrough`, latest covered slots and completion time. First configuration covers due slots on that Taipei day; reopening catches up since that configuration. Failed, offline, expired, conflicted, raced or malformed-row runs never acknowledge a slot. A backward clock cannot replay a completed slot. Replacing a spreadsheet resets its schedule.
- Web Locks serialize all Sheets runs across tabs in the same account/profile; each holder reloads local data/state, and scheduled work rechecks receipts inside the lock. Remote pulls also reread/hash-check IndexedDB in their write transaction. Unsupported lock implementations stop syncing with a visible explanation. No external scheduler, new permissions, persisted token or closed-browser execution.
- Optional shared Settings `primaryDevice` stores an explicit teacher assignment `{id,name,assignedAt}`; optional SyncMeta `name` describes devices. Only an assignment whose local/remote content and confirmed base agree is trusted. A one-sided change from that device with an unchanged opposite baseline records source/time/Chinese differences after confirmation. Both-side edits or missing common proof remain manual, even for a primary device. Existing safe one-sided three-way synchronization continues for old unconfigured devices.
- Conflict choices have no default selection, show whole-record retention/replacement impact and require explicit confirmation. They bind the observed local/remote hashes and remote rev; a changed version needs another comparison. The latest 30 completed decisions persist as local receipts with before/after Chinese differences, source and time, surviving subsequent no-op syncs. Sheets success never changes student publish status.

## Limits and rollback

The review decision supersedes the old exact-legacy-default-only rule: each unprocessed old class can explicitly raise its entire saved fixed list once. The optional class marker is copied by normal JSON sync; unmarked complete new-default Draft lists are conservatively marked already processed. No historical redemption snapshot is rewritten.

Sheets still has the ADR-009 reread/write race window; there is no new transactional backend. A browser must remain open, online and authorized; after OAuth expiry the teacher reconnects through the existing flow. Primary assignment is advisory and never overrides an uncertain two-sided change. Real OAuth, physical tablets/projectors and production integration are outside this synthetic acceptance.

Revert the feature commits to roll back UI/scheduling. Old numeric score ledgers still read compensations and no stores/sheets were removed. The new XP correction projection requires this version; retain a pre-trial synthetic backup for comparing older code. Merge, hosting, Pages, VPS, real students and real Google resources are outside this PR.
