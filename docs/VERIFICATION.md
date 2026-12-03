# Verification

## Round 3 / CI correction and controlled-reference preflight

- Promotion `bab645d` [CI 47129624968](https://github.com/yongliancai/fhes/actions/runs/47129624968) **FAIL**: formal WebKit 56/57, collection badge contrast during a finite fade. Verify matrix / Chrome / Firefox passed. Reduced-motion diagnostic 57/57 does not replace formal acceptance. Retain the failed run; no rerun requested. ART-009 records root cause and correction.
- Await actual finite active-screen animation completion before unchanged axe checks. Regression deliberately restarts the real fade at two seconds and requires the final opacity plus original contrast rule. Focused WebKit **2/2 PASS**. Initial regression setup failed because it attempted a class tab while still on the dashboard; setup now enters the synthetic class, with assertions unchanged.
- Full local verify **302/302 PASS**, zero skipped. Controlled-profile/quota/selection/white-matte focused tests **5/5 PASS**; Python modules compile. Added HTTP-fixture lost-receipt/OOM regression exposed ART-010 (301/302), fixed without changing assertions: one POST, no blind retry, retained OOM category and unchanged approvals/candidates. Original prompts/catalogue identities, model lock, approved assets, manifest, all QC thresholds and original assertions unchanged.
- Reference controls are not generated yet. Original water-capybara prompt and seed fixed, common separately saved white calibration. A/B API model-input difference is tested to be the reference chain only. No-strength dog arm is explicitly SKIPPED based on native schema. Admission to production is blocked until a successful engineering species/style selection exists; this is not final human approval.
- White-matte synthetic comparison: legacy distance keying erases an enclosed white highlight; border-connected neutral-white matte preserves that highlight and cream/blue foreground, removes outer white, rejects a green plate and leaves source RGB bytes unchanged. Both arms share this same postprocessor. Actual generated edges **NOT_VERIFIED** until trials run.
- Full three-browser results and corrected submission CI are recorded below when completed. New inference count remains zero before the green-CI gate.

- Chromium full **57/57 PASS**, 246.38s; Firefox full **57/57 PASS**, 323.53s. WebKit contrast fix passed, but a separate existing P3 login race caused **56/57 FAIL**, 485.63s. An unmodified diagnostic P3 alone passed, not acceptance. ART-011 deterministically proves that generic Google-button visibility is not logout completion; test now waits for the actual login form. Original assertions unchanged; scoped regression passes. Full WebKit after the actual fix is pending. Chromium/Firefox only change this test's readiness setup; its focused checks are rerun on both engines.

- Final after ART-011: full WebKit **57/57 PASS**, 481.51s, zero skipped, including contrast and the deterministic logout regression. Chromium/Firefox each pass the modified P3 case **1/1**, in addition to their full 57/57 runs above; application code unchanged. Final verify **302/302 PASS**, 20.71s. Scope audit **PASS** for 15 code/report files: three explicitly authorized CI-test setup files, all others on the existing automatic whitelist. Protected prompts/catalogue/approvals/manifest/production images unchanged. Corrected submission CI **NOT_VERIFIED (pending push)**; no real round-three inference yet.

## Round 3 / approved bg-land promotion

- User approved the exact `f2373aa` bg-land on 2026-12-03. Existing QC reprocessing **PASS**, byte-identical to reviewed WebP (`6ca948…7ca18`). Promotion tool now validates backdrop 1920×864 RGB separately from unchanged character 512² RGBA requirements; manifest generated through the tool. All five approved character hashes unchanged.
- Added real student background rendering above retained SVG fallback and below decorations/animals. Focused production-image/fallback E2E **PASS 2/2**, checking HTTP SHA, decoded size, layer order, aspect ratio and dog proportions on desktop/phone. Screenshot positions are in QA.
- `npm ci`: **PASS**, zero audit findings. Full verify **PASS 296/296**, zero skipped. Initial 295/296 exposed a legacy record-test sandbox copying the live approval list, which made its deliberately pending bg-land scenario approved; the sandbox now owns its historical three-baseline approval fixture. Original assertions and protected-record guard unchanged.
- Full browser E2E: Chromium **56/56**, 236.51s; Firefox **56/56**, 321.37s; WebKit **56/56**, 449.37s. Zero skipped. All existing cases retained. Historical pilot preview labels now reflect the user's approvals; its assertions remain unchanged. Submission CI: **NOT_VERIFIED (pending push)**. No diagnostic/production inference has been submitted in this round.
- Human-promotion scope audit **PASS**; automatic generation's protected-file rules unchanged. Compressed screenshot evidence: `assets/candidates/bg-land-student-{adult,young}-{desktop,phone}-round3.webp`.

## Round 2 / first land production round — stopped at the first image

- Gate: `92eab14` CI **47047417057 PASS** confirmed before the first job. New API jobs **1/6**, run `ceb2fa73-ec94-4e67-b8cd-e6bc2b4c9c82`; history increased from 9 to 10. Only `land-03_adult` generated. Five later slots **NOT_GENERATED / NOT_VERIFIED**.
- Technical QC, generation-time verify and check-diff **PASS**. Visual review **FAIL / STYLE_DRIFT**: requested capybara rendered as the reference dog. Existing reject command removed it from candidates and preserved PNG, WebP, graphs, QC, seed/checkpoint. No new qualified candidate is pushed.
- Actual history graph equals the saved graph; original capybara prompt/seed match. All **11 protected-file hashes unchanged**, queue empty, no further inference after rejection. One wrong-species sample is not a throughput result.
- Reviewed public light/dark six-slot status sheets and local light/dark failure comparisons. Originals/failed image remain ignored. Public metadata omits machine exception paths.
- Final post-rejection full verify **PASS 295/295**, zero skipped; diff guard **PASS** for the ten permitted record/report files. Protected-file audit **PASS** with exactly one new API history entry. Submission CI **NOT_VERIFIED (pending push)**. Full local three-browser promotion checks and corrected gate CI are below.

## Round 2 / promotion CI correction — ART-006

- `a0438e5` [PR CI 47046650290](https://github.com/yongliancai/fhes/actions/runs/47046650290): Windows/Linux verify **294/294**; macOS **293/294**, strict temp-path equality failed on the system `/var` alias. Browser jobs **NOT_VERIFIED / skipped by dependency**. Do not interpret this run as promotion acceptance.
- Both fixture helpers now return `realpathSync(mkdtempSync(...))`. A real alias regression exercises the problem on Windows as well. Existing boundary/assertion/QC rules remain unchanged. The old helper mismatch was reproduced locally through an actual directory junction; canonicalization passed. Full local verify: **PASS 295/295**, zero skipped. Corrected commit `92eab14` [CI 47047417057](https://github.com/yongliancai/fhes/actions/runs/47047417057): **PASS**, three OS verify each **295/295**, Chrome/Firefox/WebKit each **55/55**, zero skipped. Both responsiveness diagnostics and the WebKit reduced-motion full-suite experiment passed (55/55); no diagnostic page crashes observed.
- Application files and browser tests are unchanged from the fully checked promotion parent (Chrome/Firefox/WebKit each 55/55); only unit fixture helpers, the alias regression and evidence change. The corrected CI will run all browser cases again before inference.
- The user confirmed the sequence: local full checks → push to the same Draft branch → wait for that commit's CI → begin the bounded batch. New inference remains zero while fixing CI.
- The production gate was confirmed green before the first new inference. A local snapshot records the original 9 API jobs and 11 protected-file hashes; the round is capped at six new jobs and the six explicitly named adult land slots.

## Round 2 / phase 3 — human-approved dog promotion, 2026-12-03

- Human authorization: the user approved the exact `84f974d` adult/young dog pair on 2026-12-03. `bg-land` remains pending. No other approval is inferred.
- Promotion regression cases: **PASS 2/2** (manifest preservation and explicit promotion). The initial synthetic fixture was fully opaque, so WebP correctly decoded as RGB and the RGBA guard rejected it; the fixture now includes a transparent corner. The production guard was retained.
- Original/null fallback assertions now use unapproved `land-03`; positive assertions check both approved dog stages. Historical retry/calibration tests explicitly own their original three-approved-image fixture so later human approvals cannot change the scenario.
- Full verify: **PASS 294/294**, zero skipped. Focused real student production-image proof: **PASS 1/1**, covering both dog stages on desktop/phone; PNGs are `test-results/approved-dog-{adult,young}-{desktop,phone}-{chromium,firefox,webkit}.png`. All three full browser suites pass. The existing main tests are retained.
- Full Chromium (Chrome): **PASS 55/55**, zero skipped, 229.99s. The additional case checks the actual production dog images in the student zoo; all prior 54 E2E cases remain. Compressed review copies of all four screenshots are `assets/candidates/approved-dog-student-{adult,young}-{desktop,phone}.webp`; only synthetic data is shown.
- Full Firefox: **PASS 55/55**, zero skipped, 311.90s. WebKit: **PASS 55/55**, zero skipped, 441.20s. An audit of latest main's 34 test files found no missing existing test declarations.
- Production preflight: official ComfyUI remains `v0.46.4`; all three installed weight files match the pinned sizes and SHA-256 in `models.lock.json`. No download or inference was submitted during promotion. The explicit six-key dry-run selects only `land-03_adult` through `land-08_adult`.
- Manual promotion scope audit: **PASS, 26 files**. Six exact human-authorized paths (approval list, generated manifest, two dog WebP files, promotion tool and student production-image test) use the user's explicit promotion authorization. All remaining changes pass the existing automatic candidate whitelist and sensitive-text checks. Original prompts/catalog and all three baseline image hashes remain unchanged. The automatic generator's protected-path guard was not widened.
- Push/CI sequencing: GitHub CI can evaluate only a pushed commit. Local full verification precedes any push; the new commit must pass CI before production inference starts. PR #3 stays Draft.

## Round 2 / phase 0 — integrate latest main, 2026-12-03

- Incoming main is `2751c2778f88da5377771a339647f3a61be7004d`, fetched at the start; merge direction is main into `feat/v6.2-art` only.
- Conflicts: generated manifest retains `ART_ASSETS`, `BACKDROPS`, `PROPS`; npm scripts and dependency sections are unioned with main's version metadata and Playwright 1.65.1; lock regenerated by `npm install`, then validated by `npm ci`; quality workflow retains the art three-OS/Pillow checks and **all** main steps, including both BUG-032 diagnostics.
- Added `art-process.py --manifest-only` to regenerate from approved processed images without re-encoding the three existing baseline images. Regression test proves approved bytes remain unchanged and unapproved raw art is excluded. `tests/student-art.test.mjs`: **PASS 2/2**.
- `npm run verify`: **PASS 292/292**, zero skipped. All 34 main test files remain present; 33 are byte-identical after newline normalization. The existing art branch's collection E2E retains the actor-count/energy assertions with 2.5D zoo selectors and additional interaction checks.
- Chromium (Chrome): **PASS 54/54**, 226.55s. Firefox: **PASS 54/54**, 307.35s. WebKit: **PASS 54/54**, 436.01s. All three have zero skipped tests. The actual latest main includes more E2E cases than the request's earlier 51-case summary; none were removed. CI for the merge commit is tracked in [Draft PR #3 checks](https://github.com/yongliancai/fhes/pull/3/checks).
- Regenerated lock initially reintroduced vulnerable cross-spawn from main. Compatible transitive update to 7.1.2 restored **zero npm audit findings**; direct dependency ranges retained.
- No dog promotion or batch inference occurs in phase 0. Original prompts, catalog, approved list and three original approved WebP files remain unchanged.
- Merge commit `741d6a9`: [PR CI 47041860891](https://github.com/yongliancai/fhes/actions/runs/47041860891) **PASS**. Windows/Linux/macOS each 292/292; Chrome/Firefox/WebKit each 54/54, zero skipped. Both responsiveness diagnostics succeeded; the preserved WebKit reduced-motion full-suite experiment also passed 54/54. No workflow steps were removed or repeated.

## Dog revision — 2026-12-02

- Local `npm run verify`: **PASS 149/149**, including two new regression cases for explicit calibration retries and adaptive/warm matting. Existing tests and QC thresholds retained.
- `check-diff`: **PASS**. Protected approvals, original prompts, catalogue, production assets and manifest unchanged.
- New inference: **3 jobs**, one rejected adult v4; final adult v5 and experimental puppy v5 pass technical QC. Reprocessing repaired the same archived PNG and did not submit jobs.
- Full local Chrome browser suite: **PASS 40/40**, zero skipped, 171.50 seconds. Current revision CI is tracked in [Draft PR #3 checks](https://github.com/yongliancai/fhes/pull/3/checks); previous-day run links below remain historical evidence.
- Visual before/after review: `assets/candidates/dog-review-20261202.webp`. These are pending human review, not approved assets.

## Art CI repair — 2026-12-01

### ComfyUI integration

Local verification: **PASS 147/147**, plus `check-diff` PASS. Six real GPU inference jobs produced three review-pending images. The puppy is explicitly experimental, not a production young asset. Repeating the pilot submitted no further jobs. Detail and measured limitations: `docs/COMFYUI-ART-PIPELINE.md`, `docs/ART-QA-REPORT.md`, `art/workflows/pilot-evidence.json`.

Accepted code commit **4080305** passed complete [run 46627725801](https://github.com/yongliancai/fhes/actions/runs/46627725801): Windows/Linux/macOS verify **147/147 each**, and Chrome/Firefox/WebKit **40/40 each, zero skipped**. Playwright is pinned to stable 1.65.1; no renderer override, test exclusion or contrast-threshold change is present. Local full Chrome also passed 40/40 after the update.

Retained failed experiments: integrated [46622070566](https://github.com/yongliancai/fhes/actions/runs/46622070566) had WebKit 39/40; the software-renderer experiment [46624723404](https://github.com/yongliancai/fhes/actions/runs/46624723404) had WebKit 38/40 even after Zink errors disappeared. The ineffective override was removed. ART-002 remains monitoring because the historical internal crash root cause is unproven. The initial missing-Pillow CI root cause was independently reproduced and fixed; its [repair run 46617952827](https://github.com/yongliancai/fhes/actions/runs/46617952827) passed all jobs. MPS/ROCm inference and human ComfyUI UI-file opening are NOT_VERIFIED; see the pipeline report for the UI-tool restriction.

| Check | Result | Evidence |
|---|---|---|
| Original branch local baseline | PASS, 132/132 | Existing Python already contained Pillow |
| Clean Python 3.12 without Pillow | FAIL, 2/6 art tests | `ModuleNotFoundError: No module named 'PIL'`; reproduces PR #3's two failures |
| Same clean venv with declared Pillow 13.0.0 | PASS, 6/6 art tests | Both positive conversion and negative safety cases retained |
| Fixed baseline `npm run verify` | PASS, 132/132 | Syntax, guardrails, lint and original unit tests |
| Dependency audit after compatible transitive patch | PASS | Zero vulnerabilities reported |
| Windows/Linux/macOS integrated CI | PASS, 147/147 each | Run 46622070566; Python and WebP support checked explicitly |
| Local full Chrome E2E | PASS, 40/40 | Final sequential suite after preview harness correction; exit 0 |
| Integrated Chrome / Firefox E2E | PASS, 40/40 each | Run 46622070566 |
| Integrated WebKit E2E | FAIL, 39/40 | Run 46622070566; ART-002; no tests skipped |
| Software-only WebKit experiment | FAIL, 38/40 | Run 46624723404; graphics warning removed, crash and contrast failure remained; override removed |
| Local pinned Playwright 1.65.1 | PASS, verify 147/147 and Chrome 40/40 | 178.35s full browser suite, zero skipped; unchanged tests and contrast thresholds |
| Accepted pinned runtime CI | PASS, 147/147 on three OS and 40/40 on three browsers | Code 4080305, run 46627725801; Chrome 182.76s, Firefox 279.72s, WebKit 241.77s; zero skipped |

The ComfyUI integration and pilot evidence are recorded separately in `docs/COMFYUI-ART-PIPELINE.md` and `docs/ART-QA-REPORT.md`. No real student data or Google resources were used.

## How to run
Node.js 20+ (CI: 22). Microsoft Edge (Windows) or Google Chrome installed for E2E.
```sh
npm ci
npm run verify      # syntax + import resolution, guardrails, ESLint, unit tests
npm run test:e2e    # real-browser tests; screenshots → test-results/
```
`E2E_CHANNEL=chrome|msedge|chromium` overrides the browser; `E2E_HEADED=1` shows it.

Status words follow the Code Factory guide strictly: **PASS** = actually executed and passed; **FAIL** = executed and failed; **BLOCKED** = cannot run without something only the user can provide; **NOT_CONFIGURED** = no check exists; **NOT_VERIFIED** = not run in this work; **NOT_APPLICABLE** = deliberately out of scope.

## Evidence log
| Date | Phase | Command | Environment | Result |
|---|---|---|---|---|
| 2026-11-24 | baseline | `npm run verify` (branch @ bc37eb9) | Windows 11, Node 22.23.1 | **FAIL** — guardrails `ENOENT C:\C:\…` (BUG-001) |
| 2026-11-24 | P2 | `npm run verify` | Windows 11, Node 22.23.1 | PASS — syntax, guardrails, ESLint, 30/30 unit |
| 2026-11-24 | P2 | `node --test e2e/legacy-v51.e2e.mjs` | Edge (playwright-core 1.56.1) | PASS 7/7 |
| 2026-11-24 | P2 | mutation: `isCounted = () => true` | same | unit 3 FAIL + E2E order-recording FAIL (guards effective); restored → PASS |
| 2026-11-24 | P3 | `npm run verify` / `npm run test:e2e` | Windows 11 / Edge | PASS — 51/51 unit, 10/10 E2E |
| 2026-11-24 | P4 | `npm run verify` / `npm run test:e2e` | Windows 11 / Edge | PASS — 73/73 unit, 13/13 E2E |
| 2026-11-24 | P5 | `npm run verify` / `npm run test:e2e` | Windows 11 / Edge | PASS — 93/93 unit, 15/15 E2E |
| 2026-11-24 | P5 | mutations: no re-check before update / no conflict detection / no protection for hand-deleted rows | Node | each mutant killed (race test; 3 conflict tests; manual-row test); restored → PASS |
| 2026-11-24 | P6 | BUG-007 red/green: `fill()` reverted in the homework cell editor | Edge | E2E FAIL (`hw-cell-modal` stray "null") → restored → PASS |
| 2026-11-24 | P6 | `E2E_CHANNEL=chrome npm run test:e2e` (run during an edit) | Chrome | 20/21 — the one failure was the app failing to start while `index.html` briefly had a syntax error mid-edit; harness now fails fast with the page error (see BUG-LOG harness notes). Re-run below. |
| 2026-11-24 | P6 final | `npm run verify` | Windows 11, Node 22.23.1 | PASS — syntax + imports, guardrails (55 files), ESLint (40 files), 94/94 unit, exit 0 |
| 2026-11-24 | P6 final | `npm run test:e2e` | Edge | PASS 23/23, exit 0 |
| 2026-11-24 | P6 final | `E2E_CHANNEL=chrome npm run test:e2e` | Chrome | PASS 23/23, exit 0 (independent second run, different browser) |
| 2026-11-25 | v6.1 baseline | `npm ci` / `npm run verify` / `npm run test:e2e` (before sign-in work, @ f9693d3) | Windows 11 / Edge | PASS — 94/94 unit, 23/23 E2E |
| 2026-11-25 | v6.1 | first full E2E after adding the login gate | Edge | 37/39 — collection & homework persistence steps reloaded and expected the dashboard without signing in (expected under 方案 A); tests now `reloadAndSignIn()` → PASS |
| 2026-11-25 | v6.1 | `e2e/auth` during development | Edge | found BUG-008 (offline sign-out → browser error page); session-expiry flake traced to `clock.fastForward` (harness note) |
| 2026-11-25 | v6.1 | mutation testing (7 mutants on the security checks, script restores each file) | Node + Edge | M1 signature check removed → KILLED (unit 3 + E2E); M2 audience check removed → KILLED; M3 Sheets `sub` match removed → KILLED; M4 one shared DB for all accounts → KILLED; M5 no in-place wipe on sign-out → KILLED; M7 `SYNC.stop()` no-op → first SURVIVED (TEST-GAP-001), revoke assertion added → KILLED; M6 only the redundant `stopped` flag removed → SURVIVED (documented redundancy) |
| 2026-11-25 | v6.1 final | `npm run verify` | Windows 11, Node 22.23.1 | PASS — syntax + imports, guardrails, ESLint, 113/113 unit (94 + 19 auth), exit 0 |
| 2026-11-25 | v6.1 final | `npm run test:e2e` | Edge | PASS 39/39, exit 0 |
| 2026-11-25 | v6.1 final | `E2E_CHANNEL=chrome npm run test:e2e` | Chrome | PASS 39/39, exit 0 (independent second run) |
| 2026-11-25 | v6.1 final (after BUG-011) | `npm run verify` / `npm run test:e2e` / `E2E_CHANNEL=chrome npm run test:e2e` | Windows 11 / Edge / Chrome | PASS — 113/113, 39/39, 39/39 |
| 2026-11-25 | v6.1 | CI `e2e` (ubuntu, Chrome) on 0cb99a8, fa73339, 4ba484a, 21f1027, 861b151, 756d314 | GitHub Actions | PASS 39/39 every run |
| 2026-11-25 | v6.1 | CI `e2e-compat (firefox)` — 5 runs | playwright Firefox build, ubuntu-24.04 | **FAIL 38/39** on the last 3 runs. Earlier failures were fixed: font-CORS wording, axe during fade-in, BUG-011. One remains: test `A offline queue…` asserts no console errors, but Firefox logs `InvalidStateError: Navigated away from page` (no source location) at the step where the offline-locked page reloads after the network returns. Every functional assertion in that test passes. Root cause not found (no local Firefox to debug). Not filtered out: left visible on purpose. |
| 2026-11-25 | v6.1 | CI `e2e-compat (webkit)` — 5 runs | playwright WebKit build, ubuntu-24.04 | **FAIL 36–38/39**: in every run 1–3 different tests end with "Target page … closed" / "Page crashed" (renderer crash). Two test races that WebKit exposed were fixed. No assertion failure attributable to the app was seen. Real Safari/iPad: NOT_VERIFIED. |
| 2026-11-25 | real-Google baseline | `npm ci` / `npm run verify` / `npm run test:e2e` (@ 1b22b7d) | Windows 11 / Edge | PASS — 113/113, 39/39 |
| 2026-11-25 | **real Google** | sign-in, sign-out, reload, switch, cancel, Sheets create/write/update/second device/offline/conflict/dedupe/reconnect/foreign sheet/revoke, token scan — full report `docs/REAL-GOOGLE-ACCEPTANCE.md` | Chrome 158 + separate Edge 158 profile, `http://localhost:8765`, one test Gmail, test spreadsheets, synthetic data | PASS on every executed item except: popup sign-in 2/4 before BUG-017 fix (1/1 after, OPEN); second real account BLOCKED; 1-h natural expiry, physical offline, 429/5xx, `invalid_client` NOT_VERIFIED |
| 2026-11-25 | real Google | bugs found and fixed with regression tests | — | BUG-012, 013, 014, 015, 017 (+ BUG-016 from Firefox CI) |
| 2026-11-25 | Firefox CI investigation | E2E_DIAG timeline + harness experiment + Searchfox | CI artifacts | root cause found: BUG-016 (app bug, unhandled `AudioContext.resume()`); fix pushed, CI re-run below |
| 2026-11-25 | real-Google final (@ eb91792, nothing else running) | `npm run verify` / `npm run test:e2e` / `E2E_CHANNEL=chrome npm run test:e2e` | Windows 11 / Edge / Chrome | PASS — 117/117, 39/39, 39/39 |
| 2026-11-25 | real-Google final | CI on eb91792: `verify`, `e2e` (Chrome), `e2e-compat (firefox)`, `e2e-compat (webkit)` | GitHub Actions ubuntu-24.04 | verify PASS 117/117 · Chrome PASS 39/39 · **Firefox PASS 39/39** (first green run; BUG-016 fix confirmed) · **WebKit FAIL 37/39**: `auth › account isolation` = test race (evaluate during the lock→reload; `assertLocked` now re-reads after the reload, assertion unchanged) and `sync › spreadsheet … refused` = page closed mid-click. WebKit stderr shows only GPU/EGL-unavailable warnings, no crash signal; cause unknown |
| 2026-11-25 | earlier full run (invalid) | Edge E2E while a second Edge suite and an extra debug Edge were running | Windows 11 | 31/39 — 8 × "browser has been closed"; environment interference, discarded and re-run above |
| 2026-11-25 | real Google, second account | A/B isolation, wrong-account authorization, cross-account spreadsheet access | Chrome 158, two test Gmail accounts, synthetic data | PASS X1–X8 (report §6) |
| 2026-11-25 | CI on 5b91fcb | GitHub Actions | verify PASS · Chrome PASS · **Firefox PASS 39/39** (second green run in a row) · **WebKit FAIL 37/39**: both failures are "Target page, context or browser has been closed" mid-test (`auth › account isolation`, `auth › A offline queue`), different tests from the previous run; still unexplained page closures |
| 2026-11-25 | release candidate (Client ID in `src/config.js`) | `npm run verify` / `npm run test:e2e` / `E2E_CHANNEL=chrome npm run test:e2e` | Windows 11 / Edge / Chrome | PASS — 117/117, 39/39, 39/39 |
| 2026-11-25 | v6.2 baseline (worktree `feat/v6.2-student` @ 173b73e) | `npm ci` | Windows 11, Node 22.23.1 | PASS |
| 2026-11-25 | v6.2 P0–P2 | `npm run verify` | Windows 11 | PASS — 157/157 (117 + 40 new: projection, care, server teacher/student/care, guardrails) |
| 2026-11-25 | v6.2 P3–P4 | `npm run verify` / `npm run test:e2e` | Windows 11 / Edge | PASS — 157/157, 42/42 (39 v6.1 + 3 student E2E); found BUG-018, BUG-019 |
| 2026-11-25 | v6.2 | `E2E_CHANNEL=chrome npm run test:e2e` (before the review fixes) | Chrome | PASS 42/42 |
| 2026-11-25 | v6.2 mutation | 18 mutants on server security checks (temp copy) | Node | 17/18 killed → test added for the disabled-account check → 18/18; re-run after the review fixes: 18/18 |
| 2026-11-25 | v6.2 independent review | read-only reviewer agent with proof-of-concept scripts | Node | 9 findings (BUG-020…025 + 3 low); all fixed; 6 fixes proven red→green by reverting them |
| 2026-11-25 | v6.2 final | `npm run verify` / `npm run test:e2e` | Windows 11 / Edge | PASS — 169/169, 42/42 |
| 2026-11-25 | v6.2 | Firefox / WebKit / real Safari / real Google exchange / production VPS | — | NOT_VERIFIED / BLOCKED (see `docs/V62-TEST-REPORT.md`) |
| 2026-11-25 | v6.2 deploy prep | `npm run verify`; `node --test e2e/student.e2e.mjs`; backup CLI smoke test | Windows 11 / Edge | PASS — 174/174 (encrypted backup/restore/retention, env example vs start-up checks, v6.1 import of a v6.2 backup), student E2E 4/4 (incl. rollback A); found BUG-026 |
| 2026-11-26 | v6.2 小老師／4 個按鈕／逾期自動愛心 | `npm run verify` / `npm run test:e2e` | Windows 11 / Edge | PASS — 196/196, 45/45 (after fixing review findings BUG-027…030); Chrome/Firefox/WebKit not re-run |
| 2026-11-27 | v6.2 多班級 P1（v3 schema、每班 API、CI 環境修正、BUG-031） | `npm run verify`; `npm run test:e2e` with E2E_BROWSER=chromium (Edge) / firefox / webkit | Windows 11 / Edge, Playwright Firefox 142, Playwright WebKit | PASS — 208/208; E2E Edge 45/45, Firefox 45/45, WebKit 45/45 (local). GitHub Actions (Linux Chrome/Firefox/WebKit): see the Draft PR for this branch — not counted as PASS until it is green there
| 2026-11-27 | PR #4 GitHub Actions (runs 45937798971, 45939274362) | verify / e2e (Chrome) / e2e-compat (Firefox, WebKit) on ubuntu | Linux CI | verify PASS; **Chrome PASS 45/45; Firefox PASS 45/45** (first green runs for v6.2); **WebKit FAIL** 44/45 then 43/45, a different v6.1 test each time (BUG-032, open)
| 2026-11-27 | PR #4 after BUG-032 changes (1b22248, run 45942204051) | verify; E2E local Edge/Firefox/WebKit; CI Chrome/Firefox/WebKit + WebKit reduced-motion experiment | Windows 11 local; Linux CI | PASS — verify 208/208; local 45/45 ×3; **CI Chrome, Firefox, WebKit all PASS 45/45** (first fully green run); experiment 45/45. WebKit stability over multiple runs **NOT_VERIFIED** (BUG-032)
| 2026-11-27 | PR #4 second run after BUG-032 changes (2384f66, run 45943929716) | same as above | Linux CI | PASS — verify; Chrome, Firefox, WebKit 45/45; WebKit 0 page crashes in the suite, 0 in 12 diagnostic measurements, reduced-motion experiment 45/45. Two green runs in a row (every earlier WebKit run failed). Remaining risk: in the diagnostic stress run of 1b22248, 2 of 12 normal-motion measurements still crashed WebKit → BUG-032 kept open as a monitored risk
| 2026-11-27 | v6.2 多班級 P2（v4 schema、自助註冊、邀請／申請／綁定碼、移出／退出、D3 重設申請、管理頁、QR） | `npm run verify`; `npm run test:e2e` with E2E_BROWSER=chromium (Edge) / firefox / webkit; mutations on new guards | Windows 11 / Edge, Playwright Firefox 142, Playwright WebKit | PASS — verify 224/224 (13 new P2 server tests, 2 QR tests, 1 config test); E2E 47/47 on each of the three engines (2 new: teacher invite/QR/approve/D3/remove, admin page). Mutations: admin token replay, wrong-code limit, cross-class approve, suspended teacher's codes each killed; D3 and claim-code checks each have two layers and removing both is killed. Two new E2E tests first failed in the full suite because of test-order assumptions (waited on text the button already had; assumed the first pending reset row) — fixed in the tests. QR encoder verified by an independent in-test reader + ISO reference values (installing an external decoder was not allowed). CI: see the next row |
| 2026-11-27 | PR #4 CI for P2 (e5dd6f7 run #64; 564b43b run 45998651373) | verify / e2e (Chrome) / e2e-compat (Firefox, WebKit) | Linux CI | e5dd6f7 (server only): all jobs PASS. 564b43b: verify PASS, **Chrome PASS 47/47, Firefox PASS 47/47, WebKit FAIL 46/47**. The one failure is a WebKit `PAGE CRASH` in the unchanged v5.1 test "daily settlement snapshot" (BUG-032 recurrence); both new P2 tests passed on WebKit. The WebKit reduced-motion run passed 47/47 |
| 2026-11-28 | v6.2 多班級 P3（v5 schema `users.kind`、學生多班畫面、單一代碼欄位、`#join=`、學生 Google 登入開關、連結／解除、用 Google 設新密碼） | `npm run verify`; `npm run test:e2e` with E2E_BROWSER=chromium (Edge) / firefox / webkit; 11 server mutations; 1 UI mutation | Windows 11 local | PASS — verify 232/232 (8 new P3 server tests); E2E 49/49 on Edge, Firefox and WebKit (2 new P3 tests + axe on the new screens). Mutations: 11/11 server guards killed (staff on student page, auto-create, merge on link, link without password, reset with someone else's Google, reset keeps sessions, student→teacher, student→admin, need_name counted, creation limit, CSP always open); removing the request-generation guard is killed by the late-error E2E check. Real Google, real Safari, phone scan of the QR: NOT_VERIFIED. CI for this push: not checked yet |
| 2026-11-28 | v6.2 多班級 P4（同一位學生在 3 個班：分數、作業、XP、收藏、照顧、小老師、收件匣的班級範圍） | `npm run verify`; `npm run test:e2e` with E2E_BROWSER=chromium (Edge) / firefox / webkit; 9 server mutations; 1 UI mutation | Windows 11 local | PASS — verify 239/239 (7 new P4 server tests: 3 classes via issued account, claim code and invitation+approval; care 3+3+3 incl. 15 simultaneous requests; idempotency per class; 小老師 only in A, same local ids in B never reach A's inbox; teacher edits win per class; group change; leave/remove/rejoin). E2E 50/50 on Edge, Firefox and WebKit (1 new P4 test). No server or page code changed. Mutations: 9/9 server mutants killed (care limit per user, idempotency per user, helper if helper anywhere, inbox / helper overlay / care summary not filtered by class, care group from any class, rejoin makes a new member, member status not checked); showing the 小老師 tab when the student is a helper in any class is killed by the new E2E. The new E2E closes its browser in `finally` so a failure ends instead of hanging. CI for this push: not checked yet |
| 2026-11-29 | v6.2 多班級 P5（獨立審查修正 BUG-033～036、壓力與安全測試、回滾演練；報告 `docs/V62-MULTICLASS-REPORT.md`） | `npm run verify`; `npm run test:e2e` with E2E_BROWSER=chromium (Edge) / firefox / webkit; 10 server mutations; 1 UI mutation | Windows 11 local | PASS — verify 252/252 (13 new: 201-request teacher IDOR, 105-request student IDOR, 100 simultaneous care across 3 classes on 2 devices, invitation races, same class name, v5 multi-class backup/restore, SQL injection, SQL string guard, 37-route credential sweep, rollback drill, review #1/#2/#4). E2E 51/51 on Edge, Firefox and WebKit (1 new: HTML class names with CSP off + phone axe). First full run failed 2 tests on every engine because the new test pushed one test teacher past 10 new classes per day (test setup; now a separate teacher) and the WebKit admin test because Playwright's screenshot style is blocked by the new admin CSP (confirmed by a run without the screenshot; ignored only during that screenshot, only on WebKit). Mutations: 10/10 server killed, rendering class names as HTML killed. Independent review: no IDOR; 2 medium + 3 low fixed, 1 low accepted as residual risk, 1 cosmetic. Real Google, real Safari, phone QR, VPS: NOT_VERIFIED. CI (02dceff, run 46267329055): verify, e2e (Chrome), e2e-compat Firefox and WebKit all PASS |
| 2026-11-30 | v6.2 多班級 P6（正式 VPS 部署 56b5556：Hostinger VPS、CloudPanel 反向代理、Let's Encrypt、PM2、每日加密備份；教師端尚未發布） | 外部 `curl`：標頭、HTTP→HTTPS、Origin 檢查、偽造 X-Forwarded-For、限流；VPS 上 `backup.mjs backup/verify/restore` | Ubuntu 22.04 VPS（Node 22.23.5 自帶，系統 Node 20 不動） | PASS — `/student.html` 200（HSTS、CSP、單一 `X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`），HTTP 301 到 HTTPS；錯誤帳密 401、沒有或錯誤的 Origin 403；同一帳號第 5 次起 429；6 個不同偽造 `X-Forwarded-For` 的登入失敗在稽核裡是同一個 IP 雜湊；稽核不含密碼。備份→驗證→還原到暫存檔 PASS。部署時發現並修正 BUG-037（PM2 範本不會監聽）、BUG-038（CloudPanel vhost 可偽造 IP、標頭衝突）。同一台主機的其他網站回應不變（其中一個首頁部署前就是 502）。老師登入、開班、學生登入的正式網域合成資料演練：NOT_VERIFIED（需要使用者在 Google 官方畫面登入）。教師端 `STUDENT_API_BASE`、合併 main：未做 |
| 2026-11-30 | v6.2 多班級 P6 正式網域演練＋BUG-039 | 真實 Google（使用者本人登入）、合成資料，正式網域；BUG-039 紅綠燈；`npm run verify`；`npm run test:e2e` 三個引擎 | Windows 11、Node 22；Edge、Firefox、WebKit | 演練 PASS：老師 Google 換工作階段、建 5 位虛構學生並發布、學生登入改密碼、分數一致、邀請碼（已是成員被拒絕、關閉）、管理頁 Google 登入、稽核無秘密；演練後正式資料庫還原成空的。BUG-039 紅燈（舊 CSP＋會插入樣式的假 GIS：`P2 admin page`、`P3 Google` FAIL，CSP 違規）→ 綠燈 PASS。verify 252/252。E2E：Firefox 51/51、WebKit 51/51；Edge 43/51，`legacy-v51` 檔案裡 Edge 整個瀏覽器程序中途結束（`browser.newContext: Target page, context or browser has been closed`），之後的測試連帶失敗；不改程式的 HEAD 也一樣（3 次 2 次失敗），見 BUG-040。NOT_VERIFIED：照顧動物、跨老師隔離、學生 Google 登入、實體 Safari／iPad、手機 QR |
| 2026-11-30 | v6.2 上線設定（使用者批准）：`STUDENT_API_BASE=https://fhes.haobantech.com`、管理頁 `connect-src` 收緊、OAuth 來源加入學生網站 | `tests/deploy-config.test.mjs` 紅綠燈（管理頁加回 `https:` → FAIL；還原 → PASS）；`npm run verify`；`npm run test:e2e` 三個引擎 | Windows 11、Node 22；Edge、Firefox、WebKit | verify 254/254；Firefox 51/51、WebKit 51/51；Edge 43/51，失敗的 8 個是 BUG-040（`legacy-v51` 檔案中途瀏覽器結束，HEAD 也一樣）。收緊後第一次跑發現管理頁要連 `https://www.googleapis.com/oauth2/v3/certs`（驗證 ID token 的公開金鑰），已加入；Edge 的 Local Network Access 會擋 Playwright 攔截後回應的頁面連本機，測試改由靜態伺服器回應（BUG-041）。Google Cloud：OAuth 用戶端「已授權的 JavaScript 來源」加入 `https://fhes.haobantech.com`，重新開啟確認三個來源都在。學生 Google 登入維持 off（同意畫面是「測試」，見報告第 6 節） |
| 2026-12-01 | 上線學生 Google 登入前的隱私功能：老師刪除班級、管理員依申請完整刪除學生、稽核紀錄 365 天；`privacy.html` 草稿（待使用者確認內容） | `tests/server-privacy.test.mjs`（3 個）＋故意破壞 4 處各自轉紅（保存期限、每生資料、只屬於該班的帳號、Google 連結）；`npm run verify`；`npm run test:e2e` 三個引擎 | Windows 11、Node 22；Edge、Firefox、WebKit | verify 257/257。E2E：Firefox 51/51、WebKit 51/51；Edge 42/51（8 個是 BUG-040 的 `legacy-v51` 瀏覽器中途結束；1 個是學生登入頁的新連結用了瀏覽器預設藍色，axe 色彩對比 1.67 FAIL → 改用主題色後三個引擎 `student.e2e` 11/11 PASS）。教師端與管理頁的刪除按鈕在 E2E 中實際操作並檢查資料庫。SQL 防護測試抓到一開始用了字串組 SQL，已改成固定字串。NOT_VERIFIED：正式網域上的刪除操作 |
| 2026-12-02 | main（07a104c）回歸＋v6.3 換電腦一鍵從 Google 雲端載入班級（Drive files.list，drive.file；總覽提示、多份試算表選擇、只用這台電腦／中斷同步後不再提示） | main：`npm run verify`；`npm run test:e2e` ×3。分支 feat/v6.3-auto-cloud：`npm run verify`；`npm run test:e2e` ×3；3 個故意破壞（中斷同步不記住、只找到一份不自動載入、模擬器不過濾別人／垃圾桶）都讓測試失敗 | Windows 11、Node 22；Edge、Firefox、WebKit（playwright） | main：PASS verify 257/257，E2E 51/51 ×3。分支：PASS verify 259/259，E2E 53/53 ×3。第一次 WebKit 有 1 個新測試失敗：提示在登入後非同步出現，測試太早讀取；改成等待提示完成判斷（`data-ready`，否定檢查也一樣等待）後三個引擎通過，未放寬斷言。真實 Google Drive API：NOT_VERIFIED（專案是否已啟用 Drive API 未確認，啟用需使用者核准） |
| CI | every push | GitHub Actions `Quality (no deployment)`: `verify` + `e2e` (ubuntu, Chrome) | ubuntu-latest, Node 22 | green for P2 (feff057), P3 (4b6bb42), P4 (853a880); later runs are listed in Draft PR #1 |

## Acceptance matrix
| ID | Requirement | Evidence | Status |
|---|---|---|---|
| A-01 | Project rules discoverable by a fresh agent | `AGENTS.md` → `docs/PROJECT-ENGINEERING.md`; not re-tested in a brand-new AI session | **NOT_VERIFIED** |
| A-02 | Static guardrails block violations, allow valid code | `tests/guardrails.test.mjs` (Firebase SDK, secrets/tokens, innerHTML, impure core, layer imports, fixtures, replaceChildren), `tests/lint.test.mjs` | PASS |
| A-03 | v4 / v5 / v5.1 backups import with identical numbers | `tests/backup-contract.test.mjs`, `tests/score-events.test.mjs` (hand-checked totals), E2E imports, IndexedDB v1→v2 in-place upgrade | PASS |
| A-04 | Only confirmed events count; pending/rejected never | unit + E2E order-recording; mutation test | PASS |
| A-05 | Group/class XP not double counted; penalties/redemptions never remove items | `tests/collection.test.mjs`, `e2e/collection` | PASS |
| A-06 | Group size gives no multiplier; regrouping keeps history | unit (2 vs 7 members; move groups), E2E (6 students / 2 groups) | PASS |
| A-07 | Unchecked ≠ missing; submitted ≠ corrected | `tests/homework.test.mjs`, `e2e/homework` | PASS |
| A-08 | Batch, late submission, correction time, undo, archive/restore | unit + E2E | PASS |
| A-09 | 6 × 12, rarity 5/4/2/1, special items outside the 12 | `validateCatalog()` + negative case | PASS |
| A-10 | ≤ 2 tags; disabled builtin kept on old items, not selectable for new; custom delete with impact + double confirm | unit + E2E | PASS |
| A-11 | Google auth: minimal scope, expiry, denial, offline | emulator unit + E2E; **real Google 2026-11-25** (`docs/REAL-GOOGLE-ACCEPTANCE.md` S1, S12, S14, S16, L8b) | PASS (emulated + real) · 1-h natural expiry: NOT_VERIFIED |
| A-12 | Two-device conflicts, retry dedupe, offline queue | `tests/sync.test.mjs`, `e2e/sync`; **real Sheets** Chrome + Edge (S8–S11, S15) | PASS (emulated + real) · 429/5xx retry real: NOT_VERIFIED · physical network outage: NOT_VERIFIED (browser-level offline emulation only) |
| A-13 | No Firebase SDK/UI left; remote Firestore untouched | guardrail `LEGACY_FIREBASE_ALLOWED = []` + test; app never connects to Firebase | PASS |
| A-14 | JSON round trip; cloud copy restores a new device; rollback path | backup round trip unit/E2E; device B pulls everything in `e2e/sync`; v5.1-compatible rollback export (unit + E2E) | PASS (emulated cloud) |
| A-15 | Phone / tablet / laptop / projector, keyboard, reduced motion | `e2e/responsive-a11y` (no overflow at 375/768/1280/1920; axe-core critical+serious = 0; keyboard), reduced-motion E2E | PASS |
| A-16 | CI actually runs | GitHub Actions runs above | PASS |
| A-17 | No production deploy / merge / real data without approval | no merge, no Pages change, synthetic data only | PASS |
| A-18 | Not signed in → no system access, no account DB, nothing rendered; reload/deep link never bypass | `e2e/auth › not signed in…`, `› account isolation…` (reload + `#class-view` deep link) | PASS (emulated Google) |
| A-19 | Successful sign-in opens the correct account's data area | `e2e/auth` (DB per account, name has no sub/email), unit `accountKey` | PASS (emulated) |
| A-20 | Cancelled sign-in does not unlock | `e2e/auth › cancelled sign-in…` | PASS (emulated) |
| A-21 | Invalid / expired / wrong-audience / wrong-issuer / forged / replayed / alg-none / no-sub ID tokens never unlock | unit `tests/auth.test.mjs` (12 negative cases, real RS256 signatures) + E2E (7 modes in the browser) | PASS |
| A-22 | Signature, issuer, audience, expiry verified (no backend: verified in the browser against JWKS; ADR-011) | unit + mutation (signature check removed → tests fail) | PASS · server-side verification: NOT_APPLICABLE (no backend by design, see ADR-011) |
| A-23 | Sheets consent denied / scope missing → local data intact | `e2e/sync › Sheets authorization…`, unit | PASS (emulated) |
| A-24 | Sheets authorization for a different account than the signed-in one is blocked (token revoked) | unit + E2E + mutation | PASS (emulated) |
| A-25 | After A signs out, B sees none of A's data; switching leaves no trace of A on the page | `e2e/auth › account isolation…` | PASS (emulated) |
| A-26 | A's offline queue never reaches B's spreadsheet; it reaches A's sheet when A returns | `e2e/auth › A offline queue…` (request log per account) | PASS (emulated) |
| A-27 | Shared browser (other tab), offline reopen, 12 h session expiry, wipe-on-sign-out | `e2e/auth` (4 tests) | PASS (emulated) |
| A-28 | Legacy v4 / v5.1 / early-v6 data not lost and never auto-assigned | `e2e/legacy-v51` (v5.1 IndexedDB claim + undo, v4 cache claim), unit `planLegacyImport/Undo` | PASS |
| A-29 | No credential in localStorage, sessionStorage, IndexedDB, cookies, URL, console, backup or sheet | `e2e/auth › no credential ever lands…` + guardrails (persist/log/decode-only) with negative tests | PASS (emulated tokens) |
| A-30 | Login screen + account dialog: 4 viewports, axe critical/serious = 0, keyboard sign-in | `e2e/auth` (4 viewport tests + keyboard) | PASS |
| A-31 | Firefox / WebKit (Safari engine) | CI job `e2e-compat` (playwright builds) — see evidence log | Firefox: **PASS 39/39** in CI after BUG-016. WebKit: **FAIL** (random page closures/crashes, cause unknown). Real Safari/Firefox on devices: NOT_VERIFIED |
| A-32 | Real Google sign-in + Sheets with a real account | `docs/REAL-GOOGLE-ACCEPTANCE.md` | **PASS** (one test account, two browsers) · popup reliability: OPEN (BUG-017) |
| A-33 | Real A/B account isolation; another account cannot use this spreadsheet | `docs/REAL-GOOGLE-ACCEPTANCE.md` §6 (two real test accounts, Chrome) | **PASS** (X1–X8: separate data areas, wrong-account authorization refused, B refused A's sheet, A's sheet untouched, Google denies A reading B's sheet). One earlier false PASS was retracted and re-done |
| A-34 | Wrong origin / wrong Client ID messages | origin warning (unit + E2E + real button on `localhost:8766`); malformed ID (E2E) | PASS · non-existent Client ID (`invalid_client`, Google's own page): NOT_VERIFIED |
| — | v5.1 daily settlement + CSV | `e2e/legacy-v51 › daily settlement snapshot and day CSV` | PASS |
| — | Visual regression (pixel baseline comparison) | screenshots are produced (CI artifact `e2e-screenshots`) for human review; no automatic pixel diff | NOT_CONFIGURED |
| — | Real devices (iPad, interactive whiteboard), Safari/WebKit, Firefox | emulated viewports on Chromium (Edge/Chrome) only | NOT_VERIFIED |
| — | Final illustrated artwork | original placeholder SVGs, labelled in the UI; ledger in `docs/ASSET-LICENSES.md` | NOT_APPLICABLE for this PR |

## What a green run does NOT prove
- Real Google behaviour is covered only by the one-off manual acceptance in `docs/REAL-GOOGLE-ACCEPTANCE.md` (one account, Chrome + Edge, 2026-11-25). Automated tests use a fake GIS library that signs tokens with a per-run test key; they cannot reproduce Chrome's FedCM/popup UI, quotas, JWKS rotation or Workspace policies.
- That local data is protected from someone with DevTools on the same browser profile — it is not (ADR-011, `docs/AUTH-SECURITY.md`).
- Safari/WebKit and Firefox behaviour; physical touch devices.
- Classroom usability and teacher workload — needs a real trial with synthetic data first.
