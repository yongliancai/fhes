# Bug log (DETECT → REPRODUCE → ROOT_CAUSE → FIX → PREVENT → PROVE → RECORD)

Each entry names the regression test that fails on the buggy version and passes on the fix.

## BUG-046 — Esc in the class-scene overlay also closed the student-system dialog; the E6 test gave 9 students the same look (2027-01-02, after batch E6 PR #28)

- **DETECT**: while adding the teacher's tablet-quality selector, the extended 「批次 E6」 test could not find `#stu-scene-tier` after pressing Esc in the overlay. The 2D-card screenshot then showed students 1–9 with identical colours and no accessories.
- **ROOT_CAUSE**: (1) the overlay and the modal dialog both listened for Esc on `document`, so one key press closed both. (2) The test derived the student number with `'e6-s1'.slice(5)`, which is `''` for one-digit numbers, so students 1–9 all got look #0 and no accessories. The E6 laptop numbers in PR #28 were measured with that lighter class.
- **FIX**: the overlay listens in the capture phase and stops the event; the test parses the number correctly. The corrected numbers are in the VERIFICATION entry for the follow-up.
- **PREVENT/PROVE**: the test now asserts that the student-system dialog stays open after Esc, and the 2D screenshot shows 30 different looks.

## BUG-045 (test harness) — the batch E4 browser test expected 3D on Firefox in Linux CI, which has no WebGL (2027-01-02, batch E4 PR #26)

- **DETECT**: CI run 53301636957 `e2e-compat (firefox)` on Ubuntu timed out in 「批次 E4: 我的角色」 waiting for `#stu-avatar-stage[data-state="ready"]`. The browser log shows `Failed to create WebGL context … Exhausted GL driver options`. Edge, WebKit and Firefox on Windows, and Chromium in CI, passed.
- **ROOT_CAUSE**: the page did the right thing (2D card, `data-state="fallback"`); the test assumed every engine can draw WebGL. The E1 test (`avatar-lab.e2e.mjs`) already checks for this, the E4 test did not.
- **FIX**: `e2e/student.e2e.mjs` asks the page whether WebGL works; without it the test waits for the 2D fallback and skips only the 3D mount checks (choosing, wearing, saving, reload and the no-console-error check still run). The batch E5 garden test does the same.
- **PREVENT/PROVE**: CI reruns all three engines on #26 and the E5 PR; locally the 3D path still passes in Edge.

## BUG-044 (test harness) — Firefox on Linux CI reported overflow from inside a closed `<details>` after the window was narrowed (2027-01-02, batch E2 PR #25)

- **DETECT**: CI `e2e-compat (firefox)` on Ubuntu failed `e2e/phase1-rereview3.e2e.mjs › per-device old-version gate…`: at 768 px the overflow check listed `div.stu-row right=924`, `button#acc-give right=813` and a paragraph at 924 — all inside the new, closed 「給予或撤回配件」 panel of the student system dialog. Windows Firefox, Edge and WebKit passed.
- **ROOT_CAUSE**: the right edges match the 1280 px layout from before the test resized the window. Firefox keeps and reports the old boxes of content inside a closed `<details>`, which is not drawn and cannot scroll the page (the same test already opens the other `<details>` for this reason).
- **FIX**: `e2e/helpers.mjs › overflow` skips elements inside a closed `<details>` (the `<summary>` is still checked). The panel's selects can also shrink now (`min-width: 0`, `max-width: 100%`), so long accessory names cannot widen the dialog when it is open.
- **PREVENT/PROVE**: the batch E2 browser test opens the panel at 768 px and checks overflow in Edge, WebKit and Firefox (also with a 125 % font locally, `E2E_WIDE_FONT=1`); CI reruns all three engines.

## BUG-043 — 走路時手持配件穿過腳邊夥伴（2027-01-02，批次 E0，素材資料）

- **DETECT**: 批次 E 網頁掛骨實測（`outputs\fhes-update-plan-20261211\batchE\run-check.cjs handfeet`）量手持物與腳邊夥伴在走路 32 幀中的最近距離：照原始掛載座標，16 種組合有 14 種 ≈0（互相穿過）。
- **ROOT_CAUSE**: 兩類配件在 rest pose 分別擺好，但沒有人檢查走路擺手時左手掃過的範圍；夥伴放在左腳旁 35 cm，正好在擺幅內。
- **FIX**: `assets/3d/manifest.json` 的 4 件腳邊夥伴 `fitPos` 加上外移 12 cm、後移 10 cm（試了 3 組偏移才 16 組全分開），原值保留在 `fitPosSource`。
- **PREVENT/PROVE**: `tests/assets-3d.test.mjs › foot companions carry the measured offset` 拿掉偏移就失敗；網頁實測 16 組最近 0.78 cm。批次 E1 起把 16 組距離檢查放進瀏覽器測試。

## SP2-001 — 「⚙️ 班級設定」對話框的輸入框沒有可讀名稱（2026-12-12，批次 C 第二段）

- **DETECT**: 第二段新增的全對話框 axe 檢查（`e2e/sproutpark-theme.e2e.mjs › axe: every teacher tab and dialog…`）在 `#labels-modal` 回報 13 個 critical `label` 違規：扣分原因／消除原因的文字框、兌換品名、四個時段時間框都沒有標籤（之前的 axe 檢查沒有涵蓋這個對話框）。
- **ROOT_CAUSE**: `labelRow`／`redeemRow` 動態產生的輸入框、`#sess-*` 時間框只靠旁邊的文字或 placeholder，沒有 `<label>` 或 `aria-label`。和改版顏色無關，是既有問題。
- **FIX**: 加上 `aria-label`（原因名稱、品名、早自修／午休開始與結束時間），刪除鈕加「刪除這個原因／兌換物品」。
- **PROVE**: 同一支測試修前 13 個違規 → 修後 0；資料格式與儲存邏輯沒有改。

## PH1-008 — independent minimum and actionable contradictory-device recovery (2026-12-09)

- **DETECT / REPRODUCE**: main `00f38d4` compares peer declarations directly with `TEACHER_APP_VERSION`; substituting a future app version blocks still-compatible v6.2.2/v6.2.3. Contradictory same-rev old receipts set sticky ambiguity, but the only retirement planner refuses them, stranding a lost device; no requested Chinese prompt exists. Synthetic baseline reproduction is retained in `qa-evidence/min-compatible-version/baseline-regressions.log`.
- **FIX**: independent minimum v6.2.2 across observation/status/owner recovery, leaving app version unchanged. Retain contradictory receipt variants, expose Chinese evidence/confirmation in the actual sync dialog, append optional evidence-bound retirement using the existing atomic reread and SyncMeta sync. New evidence and higher old-version writes invalidate the prior acknowledgement; normal conflicts, original rows/events/markers and owner-upgrade recovery remain. Observe every highest-rev duplicate declaration while preserving normal row conflict behavior. No backend/API/schema/dependency change.
- **DIRECTED FINDING**: first new memory-Sheets propagation test failed 35/36 because successful own-row observation sampled the clock again after the actual write; a subsequent read could falsely look contradictory. Reuse the exact successfully written timestamp; regression asserts own receipt remains unambiguous. The first log remains alongside passing resubmission.
- **FRESH-CLIENT SELF-REVIEW**: after first-head formal CI passed, a new negative test failed 4/5: a fresh browser seeing only a compatible new variant had no local history and ignored contradictory evidence in synchronized confirmations. Effective status and both planners now derive known evidence from validated shared receipts; same-rev variants and higher peer/unknown rewrites block, newer compatible owner receipts recover, and new shared evidence invalidates previews. Existing absent-state regression first caught a missing state guard (49/50); restore the guard, preserving that assertion, then 50/50 pass. The real App case now also starts a fresh third browser after compatible conflicting content appears, shows all shared evidence, confirms/syncs recovery, successfully republishes, then reblocks a fourth unseen variant.
- **PREVENT / PROVE**: new units import the production module with a future app version; below/equal/above-minimum and below-app, malformed/unknown versions, cancel/retry/stale/other-Sheet, old marker, forged evidence, new contradictions, higher old writes, owner/peer receipts; memory-Sheets propagation and simultaneous duplicate evidence; actual browser cancel/stale transaction, successful PUT only after confirmation, second App receives marker, fresh contradiction blocks PUT, original rows/history retained, 768px overflow and axe. Original assertions remain. Full checks are recorded in VERIFICATION and the independent evidence report.

## PH1-007 — lost devices need a receipt-bound retirement path (2026-12-09)

- **DETECT / ROOT CAUSE**: review of00ed95c finds a known old ID could never upgrade after loss/reinstall/return; sticky protection had no teacher-operated exit. Long raw receipt messages also obscured the entry point.
- **FIX**: append an independent existing SyncMeta JSON peer marker only after a Chinese name/ID/version/rev/reported-time preview and explicit confirmation. Reread sync/peer meta transactionally; retain original device/events and previous markers, fixed IDs make retries idempotent. Marker applies only to the same Sheet/current receipt and revision high water; stale/lower/same-rev contradictory observations or new old-version writes cannot reuse it. Raw old-device evidence remains underneath retirement; ordinary owner upgrade and unknown legacy compatibility remain. v6.2.2 entry messages use count/name with details folded and a real navigation button.
- **PREVENT / PROVE**: pure cancel/confirm/stale/other-Sheet/retry/order/forged-marker/return/owner-upgrade cases, real memory-Sheets old-client peer retention and third-client propagation, plus a three-context E2E with cancel, another tab modifying the receipt during preview, transactional rejection, successful publication after retirement, other new client receiving it, old owner return/reblocking, unchanged history and zero forbidden extra PUTs. First E2E exposed the new details entry behind the still-open student dialog; the entry now closes it before opening sync details, with all assertions retained. Focused unit42/42 and Edge browser1/1 pass; final complete results are recorded in VERIFICATION/round report.
- **PERFORMANCE**: no scoreRevisionView change; standalone synthetic script measures1k/5k/10k events, normal and handled chains at depths2/10, with command/environment/sample delays in TEACHER-PHASE1-PERFORMANCE. No new capacity rule, timing assertion, dependency or optimization.

## PH1-006 — occupied correction IDs must preserve handled evidence; observed old-device publication gate (2026-12-09)

- **DETECT / REPRODUCE**: third review at `6f283216` reproduces A 4→6→5, B 4→7, choose B and explicitly handle A's stale child. A later 7→9 reused `fix|fix|orig`; ordinary IDB `put` erased the handled child and its audit. Own app-version metadata could also not establish that another device upgraded.
- **FIX**: complete-ledger edit eligibility rejects any child, with a Chinese explanation and independent-adjustment guidance. Correction/batch/undo paths reread under the existing transaction; duplicate added IDs reject before any source update, and true IDB `add` protects against collisions after precheck. The history shows read-only tracks for occupied sources. Existing `SyncMeta.appVersion` plus writer/rev receipts preserve known old-device blocks per Sheet; the newer UI/API adapter blocks manual, auto and override publication until that same ID writes a newer compatible owner receipt. Own new metadata cannot release a peer; unknown legacy metadata warns without forced migration. No server/schema/API change and no claim to stop old programs.
- **DIRECTED ROOT CAUSE**: initial dual-device tests lacked authorization-render and sync-completion waits. Even after state-based waits, ordinary post-pull `normalizeEvent` filled a missing `reviewNote` on newly created corrections, invalidating the recorded conflict hash. The approved minimal constructor fix supplies that existing empty-string default only on new corrections; no old rows are rewritten and CAS remains strict. The stale-decision failure log and snapshots are retained independently.
- **FIREFOX TABLET FOLLOW-UP**: first CI run48118889453 is5/6; Firefox69/70 reports only `p.muted.small right=911` in the new tablet check. A single approved read-only local Firefox run reproduces it and identifies the existing deletion explanation inside a normally collapsed details: stale840px paragraph box while viewport/document are768 and parents have resized, with no document horizontal scroll. Chief-approved new-test preparation asserts initial collapsed state/no document scroll, opens only its real summary, verifies open/visible explanation, then retains the original full overflow and axe assertions. Directed1/1 passes (open false→true at768); no deletion, product CSS, common helper, numeric tolerance, fixed delay or publishing/PUT assertion changes. Diagnostics/failure evidence remain local; temporary observation code is removed. This tests real visible content without interpreting cached hidden geometry as painted overflow.
- **PREVENT / PROVE**: new unit cases protect handled/quarantined children, atomic batches and duplicate IDs; normalization leaves a new correction's hash unchanged, while an actual changed reason still refuses the old explicit decision with no cloud write. New browser cases retain the full A/B race, original raw rows/markers, stale-form 7→9 rejection, snapshot 7, two-device exact equality and zero final conflicts/races; a real IDB collision must roll back prior source updates, then legal operations work. Version-gate E2E observes old peer metadata, zero new manual/auto/override PUTs, same-ID upgrade recovery, tablet overflow and axe. Directed units 37/37 and E2E 3/3 PASS; full final results are recorded in VERIFICATION and independent third-round evidence. `scoreRevisionView` algorithm remains unchanged.

## PH1-005 — acknowledged chain recovery, target-only holds and daily-only retry windows (2026-12-08)

- **DETECT / ROOT_CAUSE**: second review of `7245d6e` found no in-app way to resolve quarantined descendants; class-wide assertions prevented unrelated students from working. The daily retry check also guarded ordinary dirty-data sync. Two offline +30 confirmations used the correct row conflict path but lacked a regression.
- **FIX**: Chinese source-versus-claimed-value preview and explicit confirmation add optional `revisionResolution` on the existing event JSON, retaining all original fields. A connected-chain fingerprint and IDB transactional recheck reject stale confirmations; marked descendants remain excluded, and changed/new chain evidence resurfaces. Assertions target affected students/teams; partial snapshots carry withheld targets and later completion preserves already settled target values. Daily-only retry guard keeps normal dirty-data/online sync available, with locks/rev/CAS unchanged.
- **PREVENT / PROVE**: `phase1-rereview.test.mjs` covers cancel/retry/reload/raw preservation, late/changed evidence and scoped all-or-nothing operations; `sync.test.mjs` covers two-device acknowledgement propagation and two independent offline +30 confirmations meeting as a whole-row conflict, teacher choice and exactly +30. Expanded browser cases cancel/confirm in App, synchronize markers, reload/unlock, retain raw history, score/settle another student before resolution, omit stale values and exercise dirty-data/online sync inside daily backoff. Full counts and exact-head CI are recorded in this round's independent evidence and PR.

## PH1-004 — review fixes: all fixed prices, truthful due slots, bounded retries and stale correction descendants (2026-12-08)

- **Authority**: Chief/owner selects review 1(a), superseding the earlier exact-old-default-only limitation. All saved fixed custom items in an old class can be raised +30 once after full preview/confirmation; `redeemPriceUpgrade` travels in existing class JSON and the current list/version are checked in one IDB transaction. New classes and identifiable already-priced Draft defaults are marked; historical events/on-the-spot items are untouched. Stale other-settings writes cannot erase an applied marker/prices.
- **Schedule reproduction/fix**: after 16:00, offline/expired authorization previously still displayed a future “next” slot. The overview now names each due slot and condition. Conflict/bad-row/race runs previously caused full reads every 30 seconds; persist 10-minute, then capped 15-minute waits across automatic triggers, keep receipts incomplete and retain immediate manual resolution/reconnect/sync paths.
- **Exact Reviewer race**: A `orig→fix|orig→fix|fix|orig` at 4→6→5, B offline revokes orig; choosing B's parent row leaves A's child with from=6 but source=0. Previously score/XP diverged. Source identity/value plus optional semantic hash validation now flags the descendant; it remains untouched in history and is excluded from score/XP, leaving a consistent provisional prefix (0/0 in this case). Visible alerts identify both IDs/values; scoring/settlement/projection/publishing stop for that class until a coherent source is restored. Normal two-step chains and legacy audits remain readable.
- **PREVENT / PROVE**: `phase1-review-fix.test.mjs` covers custom/default/idempotent/stale/class-isolation prices, 07/16 reason text, bounded wait windows, stale source/fork detection, preserved raw events and zero-request publish refusal. `sync.test.mjs` executes the exact two-device race and confirms unresolved-chain status survives no-op sync. New browser cases verify real IDB/other-tab preview rejection, marker persistence, unchanged old redemption, conflict/bad-row clock windows and manual recovery, as well as visible retained-chain blocking after reload. Results are recorded separately for this review round; earlier accepted evidence remains intact.

## PH1-003 — global version label retained dark-theme color on the light overview (2026-12-08)

- **DETECT**: head `11bc672`, Chrome CI [48013849518](https://github.com/yongliancai/fhes/actions/runs/48013849518), **63/64 FAIL**. The unchanged full-screen axe test reports the global `#version-tag` at 1.87 contrast against the light overview. Three OS verify each passed 329/329; local Edge had passed 64/64, which did not replace the CI failure.
- **ROOT_CAUSE / FIX**: dashboard colors were scoped inside `#class-dashboard`, but the fixed version label is its sibling and retained the dark-theme blue and opacity. Give that label an opaque dark foreground only while `body.dashboard-mode` is active; other workspaces retain their original style.
- **PREVENT / PROVE**: add a direct axe check of the global version label to the new overview case, retaining the original whole-screen axe test and every contrast rule/assertion/timeout. Full local and new exact-head CI results are recorded in the PR; the failed run remains evidence, not rerun to erase the failure.

## PH1-001 — teacher score writes and competing corrections must be atomic (2026-12-08)

- **DETECT / ROOT_CAUSE**: legacy `addEvents` changed memory before IndexedDB completed. New independently randomized reverse/replacement events would also let two offline devices compensate the same source twice.
- **FIX**: publish memory only after transaction success; new teacher batches reread/check/write classes/roster/events in one readwrite transaction. Corrections use one stable `fix|sourceId` compensation with retained audit and original XP time, so two offline revisions meet as one row conflict.
- **PREVENT / PROVE**: `teacher-phase1.e2e.mjs` throws on the second real IndexedDB put and requires zero partial disk/memory writes before retry; another tab changes the preview ledger and the stale commit must refuse. `score-operations.test.mjs` covers nonlatest/chained edits, XP period, already-revoked members and double undo. `sync.test.mjs` makes offline correction versus revoke conflict, resolves one version, and requires exactly one compensation/no double subtraction.

## PH1-002 — secondary display tools and recent-class preference must preserve keyboard navigation (2026-12-08)

- **DETECT**: the first integrated E2E run had **61/63 PASS**: the unchanged collection reduced-motion control and keyboard collection-entry tests failed. The earlier focused overview axe run also caught a label with 2.32 contrast.
- **ROOT_CAUSE / FIX**: tools moved inside the inactive dashboard were unavailable from a class; a preference persistence await delayed rendering after clicking a class, before the next keyboard focus. Keep a secondary display/audio section available from both screens, render class navigation immediately and persist the recent choice afterward. Set the overview label to the same dark readable foreground as the panel.
- **PROVE**: the original failing collection/keyboard cases plus the three then-current new cases passed **5/5**, with no test/assertion/timeout relaxation. Final complete verification is recorded in VERIFICATION and PR checks.

## ART-013 — hosted macOS ARM capacity prevented a runner from starting (2026-12-04)

- **DETECT**: report `eaa80ab`, [PR CI 47149556149](https://github.com/yongliancai/fhes/actions/runs/47149556149) and push **47149542454** both failed after roughly 15 minutes waiting for macOS. Linux/Windows PR verify **309/309 PASS** each; macOS cancelled with runner_id 0 / empty runner_name, dependent browsers skipped. No test executed on that macOS job. Failed runs retained, not rerun.
- **ROOT_CAUSE**: check-run annotations say “The job was not acquired by Runner of type hosted even after multiple attempts” and identify macOS ARM capacity constraints. Previous green gate used macos-26-arm64 / OS 26.7.2, so this is runner allocation, not an observed code regression. It does not count as a passed macOS run.
- **FIX**: select the official standard `macos-26-intel` pool, retaining macOS major version 26, required Windows/Linux/macOS verify, Python/Pillow steps and every existing test/browser/BUG-032 diagnostic. No timeout, retry, skip or continue-on-error change. This changes CPU architecture; the report-only regression on ARM for this new head remains **NOT_VERIFIED**. Earlier gate's ARM results remain historical evidence, not substitute acceptance.
- **SOURCE / COST**: [official standard runner table](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) lists macos-26-intel and states standard runners are free for public repositories. No paid larger runner, self-hosted machine or cloud GPU is added.
- **PROVE**: review of the workflow diff confirms only runner selection/comment changed. Local verify and the new commit's actual three-OS/browser CI results are recorded in VERIFICATION / final PR report. No regeneration or automatic approval.

## ART-012 — controlled capybara requests still fail species/proportions and flat-white QC (2026-12-04)

- **DETECT / REPRODUCE**: after green `b962547` CI, original prompt/seed and common white calibration fixed, A no-reference and B approved-background reference each generated once. Actual history equals saved graphs; normalized A/B graphs differ only by reference chain. No dog identity copied, but both have upright large-headed/visible-tail anatomy and two-tone green/white backgrounds. Original deviation threshold 45 rejects 231.4 / 243.28; foreground mask includes the green plate at the frame.
- **STATUS / CONTAINMENT**: **OPEN — STOPPED_NO_FEASIBLE_METHOD**, not a claimed model fix. Two diagnostics, no successful method/production/candidate; lower-strength dog arm skipped for absent native parameter. Original prompts, model, seed, thresholds and all approved image hashes retained. No repeated seed sampling, model switch, generation of the other five, automatic approval or deployment.
- **PROVE**: public control comparison/JSON and audit; 11 protected hashes unchanged, history delta two, queue empty. Failed diagnostic adoption is refused. Final engineering/CI evidence in VERIFICATION.
- **REPORT REGRESSION**: a stopped diagnostic report must mark all six production slots NOT_VERIFIED with no time/pixels, even when the canonical pipeline still retains the earlier rejected dog-shaped capybara. A fixture seeds those old pixels/time and asserts none are relabelled as new production evidence.

## ART-009 — WebKit accessibility measurement raced the collection fade (2026-12-03)

- **DETECT**: bg-land promotion commit `bab645d`, [CI 47129624968](https://github.com/yongliancai/fhes/actions/runs/47129624968), formal WebKit **56/57 FAIL**. The collection badge was measured at foreground #233342 / background #6e937c, contrast 3.77 instead of required 4.5. Three OS verify, Chrome and Firefox passed. The later reduced-motion diagnostic 57/57 is evidence only and does not make the failed formal run pass.
- **ROOT_CAUSE**: the screen uses finite CSS `fadeIn`; a fixed 650ms wall-clock sleep did not ensure the loaded compositor had presented the final opacity. The measured foreground differs from the actual opaque CSS #0b1530. This is consistent with the reduced-motion control; no image/QC assertion failed.
- **FIX**: await actual finite active-screen animation `finished` promises before axe. Do not finish/cancel animations, change CSS/colors, disable motion, change assertions, add retries or extend timeouts.
- **PREVENT**: a browser regression restarts the real collection fade at a deliberate two-second duration, proves measurement begins below full opacity, then requires full opacity and unchanged axe contrast checks after the barrier. Without the barrier that final-opacity assertion fails. First regression setup attempted the class-only tab from the dashboard; corrected by entering the synthetic class, without changing assertions. Focused WebKit regression plus original axe test **2/2 PASS**.
- **PROVE**: full local/CI results recorded in VERIFICATION. No round-three inference is allowed until the corrected commit passes CI. Failed run retained; no rerun requested.

## ART-010 — revisiting a failed diagnostic could overwrite its original failure category (2026-12-03)

- **DETECT / REPRODUCE**: pre-inference HTTP-fixture recovery test passed a lost POST receipt, an ambiguous resume and a recovered CUDA OOM, then revisited that failed slot. The refusal exception replaced CUDA_OOM with generic EXECUTION_ERROR (301/302 local verification). No real GPU inference was involved.
- **FIX**: retain terminal failed metadata when refusing to run it again; only nonterminal work records a newly encountered failure. Existing errors, quota and no-resubmission guard stay strict.
- **PREVENT / PROVE**: the regression requires exactly one POST through all four calls, one diagnostic slot, original CUDA_OOM retained, no candidate admission and unchanged human approval bytes. Original failing assertions unchanged. Full results in VERIFICATION.

## ART-011 — student Google test mistook an account button for login readiness (2026-12-03)

- **DETECT**: after the contrast fix, full local WebKit **56/57 FAIL** at P3 Google login's expected student greeting. Contrast and all other cases passed. Unmodified diagnostic P3 alone passed; this does not erase the full-run failure.
- **REPRODUCE / ROOT_CAUSE**: logout awaits its API response before replacing the account screen. That screen also has `#fake-gsi-btn` for password reset. The test's generic button wait can resolve before logout finishes, so the next click can invoke password reset instead of login. Hold the synthetic logout request and prove the old selector is visible in `#stu-g-reset` while `#stu-user` does not exist.
- **FIX**: release the held request, wait for the actual login form and its scoped Google button, then continue the same original login/password/security assertions. No application authentication behavior, timeout, retry or assertion is relaxed.
- **PREVENT / PROVE**: the original P3 case now includes this deterministic held-request regression and retains all prior assertions. Focused WebKit **1/1 PASS**; other engines and full acceptance results in VERIFICATION.

## ART-008 — student habitats did not consume approved backdrop assets (2026-12-03)

- **DETECT**: user approved bg-land, but student sceneSVG only rendered its original procedural habitat and never read BACKDROPS.
- **FIX**: add approved backdrop image between retained original SVG habitat and decor/animal layers. Preserve the original habitat as an image-load fallback and leave unapproved worlds on SVG.
- **PREVENT / PROVE**: real student E2E checks approved background response SHA, 1920×864 decode, correct layer order, 20:9 layout, dog scale and ground position for both stages/viewport sizes. A separate browser test covers unapproved world and aborted-image fallback. Focused tests 2/2 PASS; full verification 296/296. Existing image-presence/visibility and SVG character assertions retained.
- **RELATED FIXTURE FINDING**: historical pending-record scenarios now explicitly own their original three-approved-item fixture; later human backdrop approval no longer changes the scenario. No assertion or production guard was relaxed.

## ART-007 — approved dog references retained dog identity for a capybara request (2026-12-03)

- **DETECT**: first production slot `land-03_adult` passed technical checks but visibly reproduced dog ears, muzzle, markings and tail. Original species is capybara. Seed 72785233836267, profile approved-dogs-v1, one new inference.
- **EVIDENCE**: actual ComfyUI history graph deep-equals the archived API graph; original prompt and seed match the intended capybara slot. Raw PNG, QC, metadata and rejected WebP retained locally; public hashes/measurements in the six-slot review JSON.
- **ROOT_CAUSE STATUS**: observed reference-identity leakage under the two-dog native ReferenceLatent workflow. Conditioning strength/order effects are **NOT_VERIFIED**; no ablation is claimed.
- **CONTAINMENT**: immediately stop, reject with `VISUAL_QC_FAIL / STYLE_DRIFT`, remove from candidates, keep the other five ungenerated and preserve SVG fallback. No additional inference/automatic approval. This model-quality limitation is **not fixed**.
- **NEXT GATE**: retain per-image visual review before the next API job. A future small calibration may add an existing species silhouette guide and reduce reference resolution; original prompts/pinned weights remain unchanged. Do not restart bulk production before species fidelity is demonstrated.
- **PROVE**: API-history delta exactly 1; all 11 protected-file hashes unchanged; queue empty; pending registry contains only pre-existing bg-land. Final verify/check-diff/CI in `docs/VERIFICATION.md`.

## ART-006 — macOS OS-temp alias differed from the canonical sandbox root (2026-12-03)

- **DETECT**: [promotion CI 47046650290](https://github.com/yongliancai/fhes/actions/runs/47046650290), macOS verify **293/294**; Windows and Linux passed. Browser jobs were skipped because the required verify matrix failed. The failed run is retained and was not re-run.
- **ROOT_CAUSE**: moving fixtures into OS temp exposed macOS's `/var` to `/private/var` alias. `assertWithinDir` correctly resolves real filesystem paths; the fixture helper returned the unresolved spelling, so the existing strict equality failed even for an allowed path. The junction escape rejection itself passed.
- **FIX**: canonicalize the newly created sandbox root with `realpathSync` in both art fixture helpers. Keep the path-boundary function and both original assertions unchanged.
- **PREVENT**: a new regression creates an actual directory alias/junction on every OS, builds a fixture through the alias, and requires a canonical root plus the exact permitted output path. It fails with the old helper even on Windows; no OS-specific skip, retry or timeout is added.
- **PROVE**: old-helper mismatch reproduced with an actual Windows directory junction; fixed full local verification **295/295**, zero skipped. The new commit's CI is recorded in `docs/VERIFICATION.md`. No generation starts until the corrected commit is green.

## ART-005 — transient art test fixtures raced the repository guardrails scan (2026-12-03)

- **DETECT / REPRODUCE**: promotion verification reached 293/294; `the real repository passes all guardrails` threw ENOENT reading a temporary `_comfy-test-…/art/approved.json` while the independent art test worker removed it.
- **ROOT_CAUSE**: ComfyUI and legacy record/recovery sandbox helpers placed transient JSON/module trees inside the checkout's `art/raw`. The guardrails test recursively scans the checkout concurrently with other Node test files. A directory entry could disappear between enumeration and read.
- **FIX**: move those self-contained sandbox trees to unique OS temporary directories with `mkdtempSync`, then clean only their own returned paths. Image QC's explicitly sandboxed PNG tests retain their allowed-root checks.
- **PREVENT**: both helpers assert their temporary root is outside the checkout. This assertion fails with the old fixture location. The guardrails scanner, all security rules, test concurrency, test assertions and image QC thresholds remain unchanged.
- **PROVE**: full `npm run verify` **294/294**, zero skipped. No unchanged CI job was re-run to obtain green.
- **ADDITIONAL LOCAL FINDINGS**: the new schema test initially supplied an image name absent from its captured `LoadImage` choices; it now uses valid synthetic fixture choices, retaining choice validation. The new student screenshot test initially waited for an animated SVG image to become stationary; it now scrolls the stationary scene and retains SHA/decode/image-visibility assertions. The focused real-student-image test passes for adult/young on desktop/phone; no timeout/retry was extended.

## ART-004 — merging main restored an obsolete transitive lock entry (2026-12-03)

- **DETECT**: fresh lock reconciliation after merging main reported one critical npm audit finding for cross-spawn 7.0.6.
- **ROOT_CAUSE**: main's lockfile still pinned the affected transitive version, while the art branch had already updated it. Direct package metadata alone did not preserve that patched resolution.
- **FIX**: regenerate the merged lock with npm, then update cross-spawn within existing compatible dependency ranges to 7.1.2; no blind audit-fix or major dependency replacement.
- **PROVE**: clean npm ci reports zero vulnerabilities; full verification passes 292/292. Main scripts, dependencies, tests and BUG-032 diagnostic steps retained.
- **SOURCE**: [maintainer advisory GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), fixed in 7.1.0 and newer compatible patches.

## BUG-001 — `npm run verify` crashes on Windows (guardrails)
- **DETECT**: 2026-11-24, first `npm run verify` on the Windows checkout: `ENOENT: scandir` with a duplicated drive prefix before the workspace path. CI (Linux) was green, so the bug was invisible there.
- **REPRODUCE**: `node scripts/guardrails.mjs` on Windows.
- **ROOT_CAUSE**: the project root was computed with `resolve(new URL('..', import.meta.url).pathname)`. On Windows `pathname` is `/C:/…`; `resolve` turns it into `C:\C:\…`.
- **FIX**: `projectRoot()` uses `fileURLToPath` (scripts/guardrails.mjs). The same pattern was avoided in every new script (`serve.mjs`, `lint.mjs`, `check-inline-js.mjs`, e2e helpers).
- **PREVENT/PROVE**: `tests/guardrails.test.mjs › BUG-001 regression` asserts the root contains `index.html`, and on Windows also asserts that the old computation points to a non-existent path (red case). Guardrails now run inside the unit suite as well (`the real repository passes all guardrails`).

## BUG-002 — dead code in index.html (`kindLabel`)
- **DETECT**: first ESLint run over the inline module (`no-unused-vars`).
- **ROOT_CAUSE**: v5.1 replaced `kindLabel` with `actionLabel`; the old helper stayed.
- **FIX**: removed. **PREVENT**: `npm run lint` now lints the extracted inline module on every verify/CI run.

## BUG-003 — homework "undo last batch" disappeared after switching tabs
- **DETECT**: `e2e/homework.e2e.mjs` (first run): after leaving and re-entering the homework tab, `#hw-undo-batch` stayed disabled.
- **ROOT_CAUSE**: the undoable batch was kept only in a UI variable that `reset()` cleared on tab change (and a reload would lose it too).
- **FIX**: `lastUndoableBatch(hwEvents, today)` derives it from stored events (today's latest batch with no `undoOfBatch` compensation).
- **PREVENT/PROVE**: unit test `last undoable batch is derived from stored events (survives reloads), today only, once`; the E2E flow switches tabs and reloads before undoing.

## BUG-004 — sync status invisible inside a class
- **DETECT**: `e2e/sync.e2e.mjs` could not open the sync dialog while in a class: the only status badge lived on the dashboard. A teacher working in class would never see 「需要重新連線」.
- **FIX**: second badge in the class-view header, kept in sync by `setStatus()`. **PROVE**: the E2E opens the dialog from the class view during the token-expiry step.

## BUG-005 — conflict choice lost when a background sync was running
- **DETECT**: E2E conflict step; clicking 「用雲端的」 while a scheduled sync was in flight did nothing (`runSync` returned early).
- **ROOT_CAUSE**: resolutions were only passed as an argument to the run that started.
- **FIX**: resolutions are queued and consumed by the next run; re-queued if that run fails.

## BUG-006 — spurious conflicts on Classes when two devices edit students
- **DETECT**: E2E debug log showed two conflicts (`classes|…`, `students|…`) for a single student rename.
- **ROOT_CAUSE**: `saveClass()` bumps `class.updatedAt` on every roster edit, so both devices changed the class row.
- **FIX**: `autoMergeChoice()` merges versions that differ only in bookkeeping fields (`updatedAt`, `lastSyncAt`) by taking the newer one; any real field difference still becomes a conflict.
- **PROVE**: unit test `BUG-006: versions that differ only in updatedAt merge automatically…` (also asserts a real edit still conflicts); E2E asserts exactly one conflict is shown.

## BUG-007 — the word "null" rendered inside new dialogs
- **DETECT**: E2E debug dump of the sync dialog showed a stray `null` line.
- **ROOT_CAUSE**: `Element.replaceChildren(a, cond ? b : null)` converts `null` into a text node.
- **FIX**: `fill()` in `src/ui/dom.js` filters null/false; all new UI modules use it.
- **PREVENT**: guardrail bans `.replaceChildren(` in `src/ui/` outside `dom.js` (negative + positive test). **PROVE**: `strayNullTexts()` E2E check fails with the bug re-injected (`hw-cell-modal` reported) and passes after the fix.

## BUG-008 — signing out while offline left the teacher on the browser's "no internet" page (v6.1 sign-in work)
- **DETECT**: `e2e/auth.e2e.mjs › A offline queue…`. After "登出" with the network off, the next step timed out waiting for the login screen.
- **ROOT_CAUSE**: sign-out cleared state only by reloading the page (`location.replace`). Offline, the reload fails, so the browser shows its own error page instead of the login screen. Clearing memory depended entirely on that reload succeeding.
- **FIX**: `lock()` in `src/ui/auth-ui.js` first clears in place:
  - stops sync and revokes the token
  - clears in-memory class data (`wipeMemory`) and closes the database
  - removes every `.app-screen`, `.modal` and record overlay from the DOM, then sets `locked`.
  It then reloads only when online. Offline, it shows "目前離線，恢復網路後即可重新登入" and reloads on the `online` event.
- **PROVE**: the same E2E now asserts, while offline:
  - the page is locked
  - the class name is gone from the page
  - the notice is shown
  After reconnecting, B signs in cleanly.

## BUG-009 — data belonging to no account would be given to the first account that signs in (design issue, v6.1)
- **DETECT**: code reading before adding sign-in. `migrateFromV4IfNeeded()` ran whenever a database had no `dataVersion`. With per-account databases, every new account's database is empty, so the v4 localStorage cache would have been copied into whichever teacher signed in first. The old `classroomPowerhouseV5` database would likewise have been opened and upgraded under the new code path.
- **FIX**: automatic migration removed. Legacy data (the old database or the v4 cache) is only read, without being created or upgraded, by `src/ui/legacy-ui.js`, and offered through preview → choose → backup → copy → undo (ADR-012).
- **PROVE**:
  - E2E `legacy v5.1 IndexedDB (no account) is never auto-assigned…`: asserts the class is absent after sign-in, and that the legacy database is still at version 1 after import.
  - E2E `legacy v4 localStorage cache is no longer auto-migrated…`.
  - Unit tests for `planLegacyImport` / `planUndoImport`.

## BUG-010 — "使用這份" saved a spreadsheet ID before checking the account could open it (pre-existing since P5)
- **DETECT**: writing the account-binding tests. Pasting another teacher's sheet ID saved it immediately, so the badge reported a confusing permission error on every sync, and the wrong sheet ID stayed configured.
- **FIX**: `useSheet()` first calls `adapter.probe()`, a read-only metadata GET. A 403 or 404 refuses the sheet, saves nothing and writes nothing, and no other spreadsheet is substituted.
- **PROVE**: E2E `a spreadsheet the signed-in account cannot access is refused (no fallback to another sheet)`. With the old code, `#sync-sheet-link` would exist and the assertion fails.

## BUG-011 — the dying page kept a working-looking sign-in button during sign-out (found on Firefox/WebKit CI)
- **DETECT**: CI `e2e-compat` (Firefox and WebKit), `e2e/auth › A offline queue…`. Clicking the sign-in button right after "登出" ran on the page that was about to be replaced, and the click was lost ("execution context was destroyed"). Chromium reloads fast enough to hide this.
- **ROOT_CAUSE**: `lock()` showed the locked login screen in place but left the previous page's GIS button in it until the reload finished. A teacher who clicked quickly would see their click ignored.
- **FIX**: `lock()` empties the button container before reloading and shows "正在登出…". The only usable button is the fresh page's.
- **PROVE**: the same E2E, which waits for the button, now always gets the fresh page's button. Re-run on Firefox and WebKit in CI (see VERIFICATION).

## TEST-GAP-001 — no test proved the Sheets token is revoked on sign-out (found by mutation testing, v6.1)
- **DETECT**: mutant M7 (`SYNC.stop()` made a no-op, so sync is not stopped and the token is not revoked) survived every E2E. The page reload hid the missing revocation.
- **FIX (tests)**: the fake GIS now calls Google's revoke endpoint over the network, as the real library does (token in the POST body). `wireFakeGoogle()` records the calls. `e2e/auth › no credential ever lands…` asserts that signing out revokes exactly the Sheets access token.
- **PROVE**: M7 re-run → KILLED.
- **Remaining survivor**: M6 removes only the `stopped` flag. It survives because `stop()` also nulls the engine and token, so the flag is a redundant second guard. It is recorded rather than tested.

## BUG-012 — account menu said "N 筆尚未同步到雲端…下次會繼續同步" for an account with no spreadsheet (real-Google acceptance, 2026-11-25)
- **DETECT**: real Chrome, first sign-in of a new account: the menu said 2 records were waiting for the cloud, although no spreadsheet was set (they were the Settings and SyncMeta rows).
- **ROOT_CAUSE**: `pendingCount()` counted unsynced rows even when sync was never configured.
- **FIX**: `pendingCount()` returns `null` without a spreadsheet; the menu says "尚未設定雲端同步：資料只存在這台電腦", and the wipe confirmation warns accordingly.
- **PROVE**: `e2e/auth › account isolation…` asserts `#acct-local-only` and no `#acct-pending` (fails on the old code: the element does not exist).

## BUG-013 — Google's "已封鎖存取權 / 403 access_denied" page reached the app only as "授權視窗已關閉"
- **DETECT**: real Chrome: Sheets authorization for an account that is not an OAuth *test user*. Google shows its own error page in the popup; GIS reports only `popup_closed`.
- **ROOT_CAUSE**: the app cannot see Google's error page; the old message gave no hint.
- **FIX**: `POPUP_CLOSED_TEXT` explains the access_denied / test-user case; setup doc troubleshooting row added. (The Cloud setting itself was fixed by the user.)
- **PROVE**: unit `BUG-013: … popup_closed → message explains it`.

## BUG-014 — "Sheets API not enabled" was reported as "沒有這份試算表的存取權限"
- **DETECT**: real Chrome: "＋ 建立新的試算表" failed. Captured response: `403 PERMISSION_DENIED`, reason `SERVICE_DISABLED` ("Google Sheets API has not been used in project … or it is disabled").
- **ROOT_CAUSE**: `classifyHttp()` mapped every non-rate 403 to `permission`.
- **FIX**: 403 with `SERVICE_DISABLED` / `has not been used in project` / `accessNotConfigured` → kind `config` with the exact fix (enable the API). Real permission 403 and rate 403 unchanged.
- **PROVE**: unit `BUG-014: …` with the real response shape (project number replaced). After the user enabled the API the same click created the sheet.

## BUG-015 — FedCM button mode signed in again without any account chooser after sign-out; "切換帳號" could not switch
- **DETECT**: real Chrome 158: after "登出", pressing the button signed straight back into the same account (user saw no window). `button_auto_select` was never enabled.
- **ROOT_CAUSE**: Chrome's FedCM button flow behaviour for a returning account (Google/Chrome side; not documented for this case). The app had opted into it with `use_fedcm_for_button: true`.
- **FIX**: `use_fedcm_for_button: false`, `button_auto_select: false` → Google's popup with its account chooser (ADR-014).
- **ADDENDUM (second-account test)**: Chrome also holds an empty third account area (`fhes-acct-88e93b…`) that belongs to neither test account and predates account B. Most likely the 11:07 FedCM auto sign-in used another Google account in that browser without any chooser, which is worse than "cannot switch". Not proven; it supports the popup decision.
- **PROVE**: real Chrome: popup mode showed the chooser; closing it kept the app locked; "切換帳號" showed the chooser. No automated test can reproduce Chrome's FedCM UI (fake GIS) → recorded as manual evidence in `docs/REAL-GOOGLE-ACCEPTANCE.md`.

## BUG-016 — Firefox: "InvalidStateError: Navigated away from page" (the OPEN Firefox CI failure)
- **DETECT**: CI `e2e-compat (firefox)`, `e2e/auth › A offline queue…`, every run.
- **INVESTIGATION**: E2E_DIAG timeline: the error is logged 3 ms before the reload navigation, with no `error`/`unhandledrejection` seen by the page. Experiment: waiting for the app's own reload instead of the test dispatching `online` → still failed (so not the harness). Searchfox: the string exists only in `dom/media/webaudio/AudioContext.cpp` (`OnWindowDestroy` rejects pending AudioContext promises).
- **ROOT_CAUSE**: the sound module called `this.ctx.resume()` without handling its promise. In headless Firefox the resume stays pending (no audio output / autoplay policy) and is rejected when the page unloads; Firefox logs it as an error.
- **FIX**: `resume().catch(() => {})` (sound is optional).
- **PROVE**: unit `BUG-016: every AudioContext resume() promise is handled` (static scan of index.html + src). CI Firefox re-run: see VERIFICATION.

## BUG-017 — popup sign-in: account chosen in Google's popup, app stayed on the login screen (2 of 4 attempts)
- **DETECT**: real Chrome, popup mode, both times the first sign-in on a freshly reloaded page (after sign-out, after switch). Confirmed by reading the page state, not only the user's impression.
- **SUSPECTED ROOT CAUSE (not proven)**: the callback silently returned when the response belonged to any nonce other than the latest one (`if (myNonce !== nonce) return;`).
- **FIX**: keep up to 5 issued, unused nonces; verify against each (each usable once, deleted on success); if none matches, show "登入憑證無效" instead of dropping it silently. Replay protection unchanged (E2E `nonce` mode still refused).
- **PROVE**: real Chrome after the fix: 1/1 first-attempt sign-in on a reloaded page succeeded. Sample too small → **OPEN (monitoring)**.

## BUG-018 (v6.2) — student initial passwords stayed in the teacher page's DOM after closing the dialog
- **DETECT**: `e2e/student.e2e.mjs` asserted that the one-time initial password is gone after "關閉"; it was still in the hidden dialog (and in the print-only slip block). Pressing Esc (global handler in `index.html`) closed the dialog without running any clean-up at all.
- **ROOT CAUSE**: closing only removed the `visible` class; the slips lived on in `modal.card` and `#student-slips`.
- **FIX**: a `MutationObserver` on the dialog's class wipes the slips from memory and the DOM whenever the dialog stops being visible, whichever way it was closed (button, backdrop, Esc).
- **PROVE**: the E2E assertion failed before the fix and passes after it.

## BUG-019 (v6.2) — student zoo scene was `role="img"` while containing focusable animals
- **DETECT**: axe `nested-interactive` (serious) on the student zoo in `e2e/student.e2e.mjs`.
- **ROOT CAUSE**: `sceneSVG()` labels the scene as an image; assistive technology hides an image's children, so the animal buttons were unreachable for screen readers.
- **FIX**: the student zoo sets the scene's role to `group`. Animals are also selectable with Enter/Space (the E2E selects one by keyboard).
- **PROVE**: axe clean on login, growth and zoo screens.

## BUG-020…025 (v6.2) — found by the independent security review (subagent, 2026-11-25), all fixed with regression tests
| ID | Defect (reproduced by the reviewer) | Root cause | Fix | Proof |
|---|---|---|---|---|
| BUG-020 | Overlapping publishes (v10 and v5 at the same time) both returned 200; the class ended on v5 | version check used the class row read **before** `await projectionHash()`, outside the transaction | re-read the class and check versions inside one `IMMEDIATE` transaction | `BUG-020` test (green after the fix; the failing run was the reviewer's script) |
| BUG-021 | 60 parallel wrong logins: all evaluated, no 429 → lockout and IP limit bypassed | counters were incremented after the async Argon2 verify | count the attempt synchronously before verifying; reset on success | `BUG-021` test; reverting the fix → red |
| BUG-022 | Any Google account became a teacher; created 240 accounts in 4.5 s | no teacher allow-list or quotas | `FHES_TEACHER_ALLOW` (verified email or @domain), 30 classes/teacher, 80 accounts/class; start-up refuses without the list | `BUG-022` test; reverting → red |
| BUG-023 | An ID token with the last base64 character re-encoded was accepted again | replay key was the raw string; unused base64 bits decode identically | replay key = SHA-256 of `header.payload` | `BUG-023` test; reverting → red |
| BUG-024 | Non-ASCII CSRF header → 500 | `timingSafeEqual` on buffers of different byte length | compare byte lengths | `BUG-024` test; reverting → red |
| BUG-025 | 50 care posts stored 50 rows (47 uncounted) | uncounted actions were always stored | store at most 30 uncounted rows per student per day | `BUG-025` test; reverting → red |
| (low) | `nameMode: 'seat'` was not enforced by the server | validation did not check names | names must be `N號` in seat mode | test "seat-only mode is enforced" |
| (low) | the used ID token stayed referenced in `index.html`'s boot scope | destructured into a long-lived `const` | pass it once, then `delete` the reference | code review |

Inaccurate documentation the review found (server-side nonce, "only once", 30/IP, T12 under concurrency, an Argon2 concurrency limit that did not exist, bearer "ends on reload") was corrected in the threat model, `STUDENT-SYSTEM.md` and ADR-017/018.

## BUG-026 (v6.2) — encrypted backup left plaintext `-wal`/`-shm` files next to the snapshot
- **DETECT**: `tests/server-backup.test.mjs` asserted that only encrypted files remain in the backup folder; two `.tmp-*.db-wal`/`-shm` files were left.
- **ROOT CAUSE**: the SQLite online-backup copy keeps WAL mode; opening it for the integrity check created WAL side files, which can hold unencrypted rows.
- **FIX**: switch the snapshot to `journal_mode = DELETE` before checking it, and delete the file with all side files (`-wal`, `-shm`, `-journal`) in every path (backup, verify, failed restore).
- **PROVE**: the test failed before the fix and passes after it; CLI smoke test keygen → backup → verify → restore → refused second restore.

## BUG-027 (v6.2 小老師) — overdue hearts given before helper registrations were pulled
- **DETECT**: independent read-only review of the 小老師／auto-heart change.
- **ROOT CAUSE**: the teacher app checked overdue homework at start-up and every minute, but pulled helper registrations only every 5 minutes. A 繳交 registered by a helper while the teacher's computer was off arrived after the heart was already given, and kept hearts are never removed.
- **FIX**: hearts wait for the first pull after start-up (at most 20 s). Any auto heart whose wait, recomputed from the current events, ended before the heart's time is withdrawn with a reverse event (「自動撤回…」). This also covers a second device that syncs late. Hearts earned before the work was handed in stay, and so do hearts after a later change to the hours setting.
- **PROVE**: `tests/hw-rules.test.mjs` (`BUG-027 …`).

## BUG-028 (v6.2 小老師) — upgrading would start hearts for every old unfinished homework
- **DETECT**: same review.
- **ROOT CAUSE**: the rule clipped old waits to the switch-on time, so every old 未繳交／未訂正 started counting at the upgrade.
- **FIX**: only waits that **begin** after the rule is switched on are counted. Nothing is back-filled.
- **PROVE**: the test 「no hearts when disabled, before the start time …」 now expects 0 for a wait that began earlier.

## BUG-029 (v6.2 小老師) — a helper could override the teacher's 免交
- **DETECT**: same review.
- **FIX**: the server refuses registrations for a classmate the published data shows as 免交 (409 `exempt`). The teacher app also skips such registrations (「老師設為免交」).
- **PROVE**: `tests/server-helper.test.mjs` (`review fixes …`) and `tests/hw-rules.test.mjs` (`BUG-029 …`).

## BUG-030 (v6.2 小老師) — smaller review findings
- `inbox_seq` could go back to 0 when an old client published. It is now `MAX(inbox_seq, ?)`.
- A student removed from the roster kept helper powers while the account stayed active. The helper check now also requires the helper's own published row.
- The undo button counted events instead of students: a batch of 未訂正 for 3 students showed 「× 6」. It now counts distinct students.
- Converting a large pull recomputed the whole class for every registration. Now only the affected cell is recomputed; 3000 registrations take well under 3 s in the test.
- **PROVE**: `tests/server-helper.test.mjs` (`review fixes …`) and `tests/hw-rules.test.mjs` (`BUG-030 …`, `large pulls stay fast`).

## BUG-031 (v6.2 student page) — long names without spaces made the phone page wider than the screen
- **DETECT**: GitHub Actions, Chrome job, test 39: clicking the 「作業」 tab hit a card instead (`.stu-card … intercepts pointer events`). It did not happen on Windows.
- **ROOT CAUSE**: nothing let a long run of letters with no spaces break onto the next line. The test student's name contains `onerror="window.__pwned=1">`. With the wider Linux fonts on the CI runner that line is wider than a 390px phone, so the page scrolled sideways and the fixed tab bar moved away from where the click landed. On Windows it reproduces at 320px (page 362px wide).
- **FIX**: `.stu-app { overflow-wrap: anywhere; }`. Long names, homework titles and class names now wrap.
- **PROVE**: the student zoo E2E test now also checks that the growth and homework pages fit at 390px and 320px. Without the fix it fails with 「document 362>320」; with the fix it passes.

## CI test-environment fixes (not product bugs, 2026-11-27)
- **Firefox** (3 failures): the test passed `isMobile`, which Firefox does not support (`options.isMobile is not supported in Firefox`). Firefox now runs with the same phone-sized window but without `isMobile`. No assertion was removed.
- **WebKit**, student login: WebKit does not keep `Secure` cookies on `http://127.0.0.1`; Edge and Firefox do (confirmed with a small probe). The student session cookie is `__Host-…; Secure`, so on WebKit every student was logged out right after logging in. The E2E student API now runs over **HTTPS with a self-signed certificate generated for each run**, the same conditions as production. The Secure and `__Host-` checks are unchanged, and Node's own test calls trust only that certificate.
- **WebKit**, `SameSite`: Playwright WebKit reports the stored cookie's `SameSite` as `None` even though the server sends `Strict` (seen on Windows). The test now checks the server's `Set-Cookie` header in every browser (`SameSite=Strict`, `HttpOnly`, `Secure`, `Path=/`, no `Domain`). It still checks the stored value in Edge, Chrome and Firefox.
- **WebKit**, CSP: Playwright screenshots inject a `<style>`, and in WebKit the page's strict CSP blocks it and logs 「Refused to apply a stylesheet」 (confirmed with a probe page). That line is now ignored only while a screenshot is being taken, only in WebKit, and only for that exact text. Any other CSP violation still fails the test.

## BUG-033 (v6.2 多班級 P5 審查 #1) — an admin reset did not remove a Google account linked by someone else; Google sign-in skipped a required password change
- **DETECT**: independent read-only review. Someone who learned a student's password could link their own Google; after the teacher's reset request and the admin's approval, that Google still signed in with full access. Google sign-in also ignored `must_change`, so the admin-issued initial password could stay valid indefinitely.
- **FIX**: approving a reset also deletes the student's Google link (the admin page says so; the student can link their own Google again after changing the password). `/api/student/google` gives only a `pwchange` session while `must_change` is set.
- **PROVE**: `tests/server-p5.test.mjs` `review #1`. Mutations: keeping the link → FAIL; Google login always `full` → FAIL.

## BUG-034 (v6.2 多班級 P5 審查 #2) — parallel account creation passed the 80-per-class limit; no daily caps under open signup
- **DETECT**: independent review, confirmed by test: three parallel batches of 80 made 240 members in one class (the count was checked once before the Argon2 loop).
- **FIX**: the class limit is checked again inside each insert transaction; per teacher per day at most 300 issued accounts and 300 claim codes; per class per day at most 20 invitations (429).
- **PROVE**: `review #2`. Mutations: no in-transaction re-check, no daily account cap, no daily invitation cap → each FAIL.

## BUG-035 (v6.2 多班級 P5 審查 #4) — a rejected student could keep re-requesting and drain the invitation
- **FIX**: a student the class rejected cannot use that class's invitations for 30 days (409 `rejected`, the use count is not increased).
- **PROVE**: `review #4`; mutation → FAIL.

## BUG-036 (v6.2 多班級 P5 審查 #5, #6, #7) — smaller review findings
- The admin page now warns when the reset is requested by a class that did not issue the password, and when a Google link will be removed.
- `admin.html` has a meta CSP (GitHub Pages cannot send headers): own files, the Google sign-in component and HTTPS connections only.
- Backup messages call the count "班級成員資格", not "學生帳號".
- Harness note (P5): a Python heredoc again turned the regex word boundary (backslash + b) into a backspace character inside a test regex; the SQL-guard test caught it (it asserts that it sees the known constants). The file was scanned for U+0008.

## BUG-037 (v6.2 P6 部署) — the PM2 example started a process that never listened
- **DETECT**: first start on the real VPS: `pm2 ls` showed `online` with 0 restarts, but nothing listened on 8790 and both logs were empty.
- **CAUSE**: `server/main.mjs` only calls `listen` when `process.argv[1]` is itself. PM2's fork mode runs scripts through its own `ProcessContainerFork.js`, so `argv[1]` was PM2's file and the module just loaded and idled. No test ran the server under PM2.
- **FIX**: `deploy/ecosystem.config.cjs.example` runs node directly (`script` = node, `args` = `--env-file=… server/main.mjs`, `interpreter: 'none'`); the guide says to confirm with `curl` (200), not with `pm2 ls`. Separately, `sudo -u fhes pm2 …` from `/root` fails with `spawn node EACCES` (cwd not readable) → run it from `/srv/fhes-student`.
- **PROVE**: on the VPS: log line `FHES student API listening on http://127.0.0.1:8790`, `/student.html` 200 through 127.0.0.1 and through HTTPS.

## BUG-038 (v6.2 P6 部署) — CloudPanel's reverse-proxy vhost allows IP spoofing and adds conflicting headers
- **DETECT**: reading the vhost `clpctl site:add:reverse-proxy` generated, and `curl -sI` on the new site.
- **CAUSE**: CloudPanel's template uses `X-Forwarded-For $proxy_add_x_forwarded_for` (appends the client's own header; with `FHES_TRUST_PROXY=1` a student could pick their IP and dodge IP limits). Its server block had no `add_header` except `Cache-Control no-transform`; after removing that, the global `nginx.conf` headers were inherited, so responses carried both `x-frame-options: DENY` and `X-Frame-Options: SAMEORIGIN`, and `referrer-policy: no-referrer` plus `Referrer-Policy: same-origin`.
- **FIX**: vhost (both the file and CloudPanel's stored template): `X-Forwarded-For $remote_addr`, one server-level `add_header` to stop inheritance, `limit_req` zones and locations, `client_max_body_size 3m`. Guide §5 lists the edits and the checks.
- **PROVE**: `curl -sI` shows one `X-Frame-Options: DENY` and one `Referrer-Policy: no-referrer`; six failed logins each with a different forged `X-Forwarded-For` were all audited with the same IP hash.

## BUG-039 (v6.2 P6 正式網域演練) — the real Google button is broken on pages whose CSP allows Google
- **DETECT**: during the real-Google rehearsal on the production domain, the admin page showed only a huge unstyled Google "G", and the button could not be clicked. The console showed `Applying inline style violates ... style-src 'self' https://accounts.google.com/gsi/style`.
- **CAUSE**: Google Identity Services injects an inline `<style>` element into the host page when it renders the button. The admin page's meta CSP and the server's `CSP_GOOGLE` (student page with Google sign-in turned on) allowed only Google's stylesheet URL, so that style was blocked and the button's iframe ended up 0x0. The automated tests missed it because the fake GIS in `tests/helpers/fake-google.mjs` did not inject a style.
- **FIX**: `style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style` on those two pages only. `script-src` stays `'self'` plus Google's client script, and the page without Google keeps `style-src 'self'`. The fake GIS now injects an inline `<style>` just like the real one.
- **PROVE**: red: with the old CSP and the new fake GIS, `P2 admin page` and `P3 Google` fail on the CSP violation console message. Green: both pass after the fix; the full E2E suite passes on Chromium, Firefox and WebKit. `tests/server-p3.test.mjs` now checks that `'unsafe-inline'` appears only in `style-src` and that `script-src` is exactly `'self'` plus Google's client script. Before the fix, the admin page with `'unsafe-inline'` added by hand logged in with a real Google account on the production domain.
- **RESIDUAL RISK**: inline styles are allowed on the Google pages (see the threat model). Scripts are still blocked, and the pages build DOM only with `textContent`.

## BUG-042 — student system: an encoded address skipped the teacher/admin origin check (2027-01-02, batch D PR #21)

- **DETECT**: status check on 2027-01-02, same pattern as the PR #20 round 1 review of the teacher store (`/api/%73tore/…`).
- **REPRODUCE**: `GET /api/%61dmin/audit` with `Origin: https://evil.example.test` and a valid admin token returned 200 with data; `GET /api/admin/audit` returned 403. Fastify matches the decoded path, but the `onRequest` hook compared the raw `req.url`.
- **ROOT_CAUSE**: `server/src/app.mjs` decided whether to check the origin with `req.url.startsWith('/api/teacher/' | '/api/admin/')`.
- **FIX**: the hook reads the matched route (`req.routeOptions.url`). Teacher and admin routes keep their origin lists; an address with no route (or only the student page wildcard) that carries an `Origin` must use one of the configured teacher, admin or student origins. `Cache-Control: no-store` also follows the matched route.
- **IMPACT before the fix**: low. Teacher and admin requests need a Bearer token (no cookies), and the response had no `Access-Control-Allow-Origin`, so a browser on another site could not read it.
- **PROVE**: `tests/server-origin-route.test.mjs`: 20 address spellings × GET/HEAD/OPTIONS all get 403 from a foreign origin, with and without student pages; allowed origins still reach the same route; student pages without `Origin` still load. Fails on the old code (200 instead of 403), passes on the fix.

## BUG-041 (test harness) — after tightening the admin page's connect-src, the admin E2E could not reach the test API
- **DETECT**: 2026-11-30, `P2 admin page` failed on all three engines after `connect-src https:` was replaced by the real API origin.
- **CAUSE**: two things. (1) Product: the admin page also fetches Google's public keys from `https://www.googleapis.com/oauth2/v3/certs` to check the ID token signature (`src/auth/google-signin.js`); the old `https:` had hidden this. (2) Harness: to point the CSP at the test API, the first attempt served `admin.html` through `context.route().fulfill()`. Edge 158's Local Network Access treats such a page as coming from an unknown address, so the page could not call the `https://127.0.0.1` test API ("Permission was denied for this request to access the `loopback` address space").
- **FIX**: (1) `connect-src` lists that exact certs URL. (2) The E2E static server rewrites the production API origin in `admin.html` only when the request has `?testApi=https://127.0.0.1:<port>`, so the page arrives as a real local HTTP response. No browser check was turned off and the tests still fail on CSP violations.
- **PROVE**: the admin and Google tests fail before and pass after on Edge, Firefox and WebKit. `tests/deploy-config.test.mjs` fails when `https:` is put back into the admin page and passes once it is removed again.

## BUG-040 (OPEN, local Edge only) — the local Edge browser process exits partway through `e2e/legacy-v51.e2e.mjs`
- **DETECT**: 2026-11-30, `npm run test:e2e` on Windows with the default Edge channel: one test fails with `browser.newContext: Target page, context or browser has been closed`, and every later test in that file fails the same way.
- **NOT CAUSED BY BUG-039**: the same file on HEAD without the BUG-039 change failed in 2 of 3 runs. The crash point moves (after test 3 in one run, after test 9 in another). Firefox and WebKit pass all 51 tests.
- **ROOT CAUSE**: NOT_VERIFIED. Edge has just updated (both 158.0.4370.33 and 158.0.4370.45 are installed). A control run with Playwright's bundled Chromium hung at launch and was stopped, so it gave no result. No timeouts, retries or test changes were made for this.

## BUG-032 (OPEN, CI only) — Linux WebKit in GitHub Actions intermittently stalls in v6.1 browser tests
- **DETECT**: `e2e-compat (webkit)` on every CI run so far, a different v6.1 test each time:
  - c272b9a (v6.1): test 30
  - 796b6fa: tests 4 and 10, plus the student tests (those were fixed in P1)
  - c80ae99: test 43 (sync badge timed out after 15 s)
  - 9a8f042: tests 4 and 9 (`Target page, context or browser has been closed` while clicking a visible button; the WebKit process logged `WebLoaderStrategy::internallyFailedLoadTimerFired` just before test 4)
- **NOT REPRODUCED**: Playwright WebKit on Windows passes all 45 tests, and the sync test passed 6 times in a row. Chrome and Firefox pass in CI.
- **Evidence (2026-11-27, CI runs 45940706019 and 45942204051, crash and close events printed to the job log)**:
  - The "page closed" failures are **WebKit web-process crashes** (`PAGE CRASH`). Tests and the app did not close the pages, and sometimes WebKit logs `ERROR: WebKit encountered an internal error … WebLoaderStrategy.cpp(649)`.
  - Run 45940706019 (before the change): 4 page crashes in the 45 tests, plus one page that stopped answering for over 20 s.
  - Responsiveness diagnostic on Linux WebKit, same steps each time:
    - Normal motion: about 13–21 frames per second. A page hang or crash happened in 3 of 12 measurements. The variants that switch off just the canvas, the scan sweep, the mascot or the blur behaved the same; sweep-off and blur-off each crashed once.
    - Reduced motion: about 31–32 frames per second, with **0 crashes in 4 measurements**.
  - Run 45942204051 (after the change):
    - Normal suite: 45/45, 0 crashes. One internal WebKit error was logged without effect.
    - Controlled experiment, full suite with reduced motion: 45/45, 0 crashes.
- **Conclusion (moderate confidence)**:
  - The crash is a WebKit (Linux, software rendering) bug; a page must never crash from CSS or canvas animation.
  - Continuous rendering makes it more likely: the starfield canvas, the scan sweep, the floating mascot and CSS animations, all under `backdrop-filter`. No single element explains it. Windows WebKit never crashes.
  - Not proven: one green run is too few, given earlier runs had 1 to 5 failures.
- **Changes**:
  - The starfield redraws at most 30 times a second, and not at all with reduced motion (before, it kept drawing on a hidden canvas).
  - The sync test (test 43) had its own race: it trusted a stale 「已同步」 badge. It now waits for A's rename to reach the sheet (`e2e/sync.e2e.mjs`).
  - Crash and close diagnostics are printed to the CI log, and the reduced-motion experiment and per-component measurements run in CI as evidence only.
  - No timeout was lengthened, no retry was added, and no assertion or test was removed.
- **STATUS**: CI green twice in a row (45942204051, 45943929716; every earlier WebKit run had failed). In the stress diagnostic, 2 of 24 normal-motion measurements across those two runs still crashed WebKit, so the crash is **reduced but not eliminated**. The 45-test gate passes. Root cause: **partly confirmed** (WebKit renderer crash, linked to continuous animation); WebKit stability **NOT_VERIFIED** until it stays green over more runs.
- **Recurrence (2026-11-27, run 45998651373, commit 564b43b, P2 UI)**: the WebKit E2E job failed 46/47. One `PAGE CRASH` on the teacher page (`url=/`) failed the v5.1 test "daily settlement snapshot and day CSV". That test and page were not changed by P2. Both new P2 tests passed on WebKit CI. The same job's reduced-motion run passed 47/47, and the stress diagnostic had 0 crashes in 12 measurements. Chrome, Firefox and verify passed. This matches BUG-032: crashes are less frequent, not gone. Nothing was re-run to get a green result; WebKit CI is **FAIL** for this commit.
- **Recurrence (2026-12-03, PR #6, commit 9655e4e, v6.3 auto-cloud)**: WebKit E2E failed 52/53. `PAGE CRASH url=/` hit the new test "v6.3 several spreadsheets" at its first step (`createClass`, before any cloud code ran); Playwright then timed out on `#add-class-card` ("element is not stable" on the crashed page). The other new v6.3 test passed. The same job's reduced-motion run passed 53/53 and the stress diagnostic had 0 crashes in 12 measurements. Chrome, Firefox and verify passed. Locally the test passed on WebKit. Nothing was re-run to get a green result; WebKit CI is **FAIL** for this commit. Main still uses playwright-core 1.56.1; the art branch moved to 1.65.1 and had two consecutive green WebKit runs, which is the candidate fix (NOT_VERIFIED on main).
- **Recurrence (2026-12-03, PR #6, commit 872f5b8, docs-only change)**: WebKit E2E failed 52/53 again, this time in the old v5.1 test "export backup → re-import round trip" (`PAGE CRASH url=/`, then no `download` event). The stress diagnostic crashed WebKit 3 times in 12 measurements (round 1 mascot-off, round 2 normal) and lost the page in the rest. Reduced-motion run 53/53. With no product code changed between 9655e4e and 872f5b8 and a different test failing, the crash is not caused by v6.3. WebKit CI is **FAIL** for this commit too.

## v6.2 test-writing mistakes caught by the suite (not product bugs)
- Test helper's default new password contained the username → the server correctly refused it as weak.
- Idempotency keys shorter than 8 characters in a test → the server correctly answered 400.
- A test advanced the clock 14 h and then reused the teacher's 8-hour token → the server correctly answered 401; the test now opens a fresh teacher session.
- Animals bob continuously, so Playwright's "stable" check never passes for a mouse click; the E2E selects them by keyboard instead (no `force`).

## TEST-HARNESS notes (not product bugs, recorded so they are not repeated)
- `page.waitForSelector('#import-modal:not(.visible)')` waits for *visible* by default → use `{ state: 'hidden' }`.
- Reading a card number immediately after a click races the async IndexedDB write → `waitVal()` polls until the expected value or timeout and then lets the assertion show the real value.
- An element with an infinite idle animation is never "stable" for Playwright → `click({ force: true })` for scene actors.
- Async UI actions that re-render (tag delete: two confirms + save + re-render) must be awaited with `waitFor({ state: 'detached' })`, not an immediate `count()` (caught as a 1-in-2 flake; fixed and re-run 3×).
- `openApp()` used to wait for `#class-dashboard.active`, which is present in static HTML, so a broken module script was only noticed 30 s later by an unrelated selector. It now waits for `#add-class-card` (rendered by the script) and fails immediately with the captured page error.
- Re-render races after async saves (homework archive → restore → toggle): wait for the post-render state (`waitFor`) before the next click.
- (v6.1) The login screen is static HTML (`body.locked`), so it is visible before the module script writes the status text. Tests wait for the text (`waitStatus`) instead of reading it as soon as the screen appears.
- (v6.1) `page.clock.fastForward()` sometimes did not advance `Date` at all (3 of 4 isolated runs failed). The test now uses `clock.setSystemTime()` plus `clock.runFor(31 s)`, which was stable in 6 of 6 runs and in the full suites.
- (v6.1) After `context.setOffline(false)` the browser fires its own `online` event, and the app reloads. A test `page.evaluate()` racing that reload must tolerate "execution context destroyed".
- (v6.1) A Python heredoc turned the word boundary (backslash + b) in a JavaScript regex into a literal backspace character, so new guardrail rules silently never matched. The negative unit test caught it. The rules are now written with a real word boundary, and the repo was scanned for U+0008.
- (v6.1) Firefox reports the deliberately blocked Google Fonts request as "Cross-Origin Request Blocked … fonts.googleapis.com", not Chromium's "net::ERR_FAILED". The console filter now accepts both, and console errors include their source location.
- (v6.1) Firefox axe measured `color-contrast` on collection cards during the screen fade-in (12 nodes). Like the overflow test, the axe test now waits 650 ms for the fade to finish; the real colours are about 9:1.
- (v6.1) The first WebKit CI run had 3 tests whose page closed mid-test ("Target page … has been closed"). It did not recur on the next run, so it is recorded as an unexplained WebKit-on-Linux instability. Pages now record `crash` events to catch it if it returns.
- (v6.1) `ubuntu-latest` became Ubuntu 26.04, which playwright 1.56 has no Firefox/WebKit builds for. The compat job is pinned to `ubuntu-24.04`.
- (v6.1, RESOLVED as BUG-016) Firefox CI `InvalidStateError: Navigated away from page`: it was an app bug (unhandled `AudioContext.resume()` promise), not the harness.
- (v6.1) WebKit CI: `assertLocked()` once ran its `evaluate` exactly while sign-out/switch reloaded the page ("Execution context was destroyed"). Both states are locked by design, so the helper now waits for the new page and re-reads; the assertion is unchanged.
- (v6.1) `E2E_DIAG=1` (CI compat jobs): per-context trace, console/navigation/crash timeline and an in-page `error`/`unhandledrejection` probe; `DEBUG=pw:browser` prints browser stderr. Evidence only, no assertion changes.
- (v6.1) Running two Edge E2E suites at the same time (and an extra Edge window with a debugging port) closed the headless Edge mid-run: 8 tests failed with "browser has been closed". Not a product failure; never run suites in parallel.
- (v6.1, OPEN) WebKit CI: renderer crashes in 0–2 random tests per run ("Page crashed" / "Target crashed"), different tests each time (two-device sync, shared-computer wipe, rollback export, group XP, laptop overflow); 1 of 6 runs fully green. E2E_DIAG timeline: no console error or page error precedes the crash; in the two-device test both pages were idle ~40 s before it. Browser stderr was not captured yet (playwright `logger` produced nothing) → `DEBUG=pw:browser` added. Root cause unknown; still FAIL.
- Never edit source files while a background E2E run is in progress; a mid-edit syntax error made one Chrome run report a false failure (recorded in VERIFICATION, re-run afterwards).

## Design issue found while writing the rollback guide — no v5.1-readable export
- **DETECT**: drafting `docs/DEPLOY-CHECKLIST.md`: after upgrading, IndexedDB is at version 2 (v5.1 cannot open it) and v6 backups are version 6 (v5.1 refuses them), so rolling back would lose everything recorded after the upgrade.
- **FIX**: 「⬇ v5.1 相容備份」 exports classes/students/events/dailySnapshots as version 5.1 (homework/XP/collection are listed as excluded).
- **PROVE**: unit test (`rollback: v5.1-compatible export is accepted by a v5.1 parser…`, also asserts a normal v6 file is refused) and E2E download check.

- `node --test tests/` treats the directory as a file on Node 22 → use plain `node --test` (auto-discovery) or a quoted glob.

## ART-003 — dog proportions and green spill revision (2026-12-02)

- **DETECT**: previous adult looked too young; both dogs had green-lit cream areas. Text-only v4 again produced an oversized head and long tail, and its muted key plate triggered frame-edge QC.
- **ROOT_CAUSE**: numeric text alone did not reliably replace reference-like geometry in this trial. The optional chroma matte used absolute green dominance rather than the measured key saturation; it also classified green-lit ivory as background. Removing that interior foreground created holes.
- **FIX**: traceable proportional guide as first reference, neutral gray reference plates, logged model-specific instructions with immutable original prompt retained. Opt-in `chroma-warm` normalizes key dominance, protects warm foreground, restores enclosed key holes and removes excess green from warm colors. Source PNG retained; QC resolution, deviation and frame thresholds unchanged.
- **PROVE**: 149/149 verification; new negative cases cover muted-green removal, opaque cream preservation, enclosed hole repair, unchanged alpha during despill, brown/blue/highlight retention, calibration quota/idempotence and guided native graph validation. Final pair inspected on light/dark plates; both pass technical QC with zero measured semi-transparent green fringe. Manual head-height estimates: adult about 35%, young 48%, excluding ear tips. No human approval.
- **RECORD**: three new inferences only; previous outputs and lifetime attempt counters retained in explicit calibration snapshot. Final adult/young remain review_pending, young experimental. Web preview and CI results are recorded in VERIFICATION.

## ART-001 — art branch CI lacked the Python image dependency (2026-12-01)

- **DETECT**: PR #3, Actions run `45783797745`, job `139785402075`: the two art-QC tests failed before their generated fixtures existed; 130/132 tests passed.
- **REPRODUCE**: a clean Python 3.12 venv without Pillow produced the same two failures with `ModuleNotFoundError: No module named 'PIL'`. The existing local Python happened to have Pillow, so its baseline passed 132/132.
- **ROOT_CAUSE**: `npm ci` installs JavaScript dependencies only; the workflow never installed the Python/Pillow dependency used by `tests/art-pipeline.test.mjs`.
- **FIX**: declare `scripts/requirements-art.txt`, set up Python 3.12, install Pillow 13.0.0 and assert WebP support in CI. Run verify on Windows and Linux. Tests accept `FHES_PYTHON` and include Python stderr in fixture failures.
- **PROVE**: the clean venv changed from 4/6 to 6/6 art tests after installing the declared requirement. Full local baseline verification passed 132/132. Existing assertions and QC thresholds were retained.
- **RELATED**: refreshed the compatible transitive `cross-spawn` dependency from vulnerable 7.0.6; `npm audit` then reported zero vulnerabilities.

## ART-002 — Linux WebKit page closure during integrated acceptance (2026-12-01)

- **DETECT**: integration run `46622070566`: Windows/Linux/macOS verify passed 147/147; Chrome and Firefox passed 40/40. WebKit passed 39/40, including the new candidate preview, but the existing account-wipe test lost its page while scrolling the account button into view. Local full Chrome passed 40/40.
- **EVIDENCE**: WebKit stderr reported `ZINK: vkCreateInstance failed (VK_ERROR_INCOMPATIBLE_DRIVER)` and EGL driver initialization failures. Similar random WebKit closures predate this work; these messages alone do not prove the closure's cause.
- **ARTIFACT**: downloaded diagnostic artifact `15474635540`; `diag-webkit.log` context #9 records `PAGE CRASH` at `10:07:11.908Z`, before harness cleanup. No application `pageerror` / in-page exception is recorded. This confirms a renderer crash, not its internal cause.
- **BOUNDED EXPERIMENT**: explicitly select `LIBGL_ALWAYS_SOFTWARE=true` and `GALLIUM_DRIVER=llvmpipe` only for Linux WebKit CI. These are [documented Mesa options](https://docs.mesa3d.org/envvars.html). Compositing, traces, screenshots, all tests and all assertions remain enabled. No retry loop or test exclusion was added.
- **RESULT**: software-only run `46624723404` failed WebKit 38/40. Zink initialization errors disappeared, but the same account test still lost its page, and collection contrast also failed (2.38:1). The renderer-only hypothesis is insufficient; the override was removed. Other OS verify and Chrome/Firefox still passed.
- **FIX**: replace old Playwright 1.56.1 with official stable 1.65.1, pinned in both npm files. Upstream [issue 37766](https://github.com/microsoft/playwright/issues/37766) documents a 1.56 reload crash regression assigned to v1.57; this is supporting evidence, not proof of an identical internal crash. All 40 tests and contrast thresholds remain unchanged. Local verify passed 147/147 and complete Chrome passed 40/40 (178.35s, zero skipped).
- **PROVE / STATUS**: code commit `4080305`, [run 46627725801](https://github.com/yongliancai/fhes/actions/runs/46627725801): Windows/Linux/macOS verify each passed 147/147; Chrome/Firefox/WebKit each passed 40/40 with zero skipped. Both previously failing WebKit tests passed without changes to their assertions. **Mitigated / monitoring**: the accepted runtime passes; the exact historical internal crash root cause remains unproven. Failed runs remain part of the record.
