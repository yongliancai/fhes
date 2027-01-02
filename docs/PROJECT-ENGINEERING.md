# FHES Engineering Rules (v1.0, 2026-11-24)
Single source of truth for AI-assisted development (Claude Code, Codex, ChatGPT or others). `AGENTS.md` is only the entry pointer.

## Authorization
- Approved (2026-11-24, user): P2–P6 on the isolated branch `chore/code-factory-p0-p2` / Draft PR #1, using synthetic data and isolated test environments only.
- Approved (2026-11-25, user): required Google sign-in (方案 A) with per-account data isolation, on the same branch / Draft PR #1. Simulated Google services and synthetic accounts only; no real Google Cloud resources, no hosting/backend deployment.
- Approved (2026-11-25, user): v6.2 student system P0–P6 on the isolated worktree branch `feat/v6.2-student`, local/test environments and synthetic data only; commits, pushing that branch and a Draft PR are allowed. Not approved: VPS access or changes, production database/domain, PM2/nginx/CloudPanel, real students, production Sheets, paid services, Firebase, merge to `main`, deployment (`docs/STUDENT-DEPLOY-TODO.md`).
- Approved (2026-12-23, owner via coordinator): teacher store stage 1 (ADR-031) on `feat/teacher-store-stage1` — local development with synthetic data, push and PR. Not approved: merge, deployment, host access, real student data, production Google.
- Approved (2026-12-27, owner via coordinator): teacher store stage 2 (ADR-032) on `feat/teacher-store-stage2` — wire the page to the host behind an empty address, write the owner's step file, push and PR. The coordinator relayed that the school agreed to student data on the Hostinger host (Mumbai, backups in Malaysia); the owner performs every step on the host. Not approved: AI access to the host, real student data, filling in `TEACHER_STORE_BASE`, merge, deployment.
- Forbidden until separately approved: merge to `main`; publishing/deploying (GitHub Pages included); auto-merge/auto-deploy; touching real student data; reading, changing or deleting remote Firebase/Firestore data; creating real Google Cloud/OAuth/Sheets resources; sharing credentials; expanding access.

## Default process
READ_RULES → UNDERSTAND_TASK → PLAN_SCOPE → CHANGE → RUN_CHECKS → FIX → EVIDENCE → PR/REPORT.
Bugs: DETECT → REPRODUCE → ROOT_CAUSE → FIX → PREVENT → PROVE → RECORD (log in `docs/BUG-LOG.md`, with a regression test that fails on the buggy version).

## Code layout rules (enforced by `scripts/guardrails.mjs` + ESLint)
- `index.html` stays the single entry page; there is **no build step**. Logic lives in native ES modules under `src/` (served over http/https; see ADR-005).
- `src/core/` and `src/data/` are pure: no `document`, `window`, `indexedDB`, `localStorage`, `navigator`; they must not import `ui/`, `sync/` or `art/`.
- `src/sync/` must not import `ui/`. `src/auth/` must not import `ui/` or `sync/`; `src/auth/id-token.js` stays pure.
- Credentials (ID token, access token, client secret) are never written to localStorage, sessionStorage, IndexedDB, backups, URLs or the console. JWTs are never "decoded and trusted"; use `verifyGoogleIdToken()`.
- No HTML string sinks in `src/` (`innerHTML=`, `outerHTML=`, `insertAdjacentHTML`, `document.write`). Build DOM nodes and set `textContent` — names arriving from Google Sheets are untrusted input.
- No Firebase SDK anywhere in shipped code once P5 lands (`LEGACY_FIREBASE_ALLOWED` must be empty).
- No credentials/tokens in any tracked file. Fixtures must carry `"_synthetic": true`.

## System invariants (do not change without explicit user approval)
- Score: only `confirmed` events count; pending/rejected never count; hearts never drop below 0 at any step (effective-time order); redemption lowers spendable score but never lifetime `earned`; group totals are independent of student totals.
- Personal accounts (ADR-033): every point counts once in the gift account (= spendable score) and once in the collection account; gifts and collectibles are each paid from their own account; deductions lower both; balances are derived, never stored; a student's collection is visible only to that student in the student system.
- History is append-only in spirit: undo/revoke write reverse events; originals are kept and marked.
- Homework: submission (`unchecked/missing/submitted/exempt`) and correction (`ungraded/needs/done/none`) are separate dimensions. `unchecked ≠ missing`; `submitted ≠ corrected`. State is projected from immutable `hwEvents`. Homework never changes score/XP automatically.
- Projection/class display must never show individual negative records (missing homework, hearts when hidden). A student's own homework hearts are visible only on that student's own pages (2026-12-11).
- XP: group XP and class XP are separate ledgers derived from events that carry `xpv`; a group +N gives the group +N once (never × members); negative scores and redemptions never reduce XP; undo/revoke of a mistaken positive removes its XP. Grants (collected items) are permanent records: score loss, redemption, XP correction or group changes never delete them.
- Catalogue: 6 worlds × 12 base items with rarity 5/4/2/1 (`npm test` enforces it); special items have their own IDs, ≤2 tags, never occupy base slots; tags never act as unlock conditions; builtin tags can be disabled but not deleted.
- Sync: IndexedDB is the offline store; Google Sheets is the cloud copy. Never overwrite whole sheets; push only changed rows; append-only for immutable tables; three-way hash compare to detect conflicts; never claim success before the remote write is confirmed; OAuth tokens live only in memory.
- Backups: v4, v5, v5.1 and v6 files must keep importing; newer versions are refused; import always downloads a pre-import backup first.
- Student system (ADR-015…020): student endpoints take no identity parameters (everything comes from the server session); teachers only reach classes they linked (others → 404); care is capped at 3 counted actions per student per Asia/Taipei day and never changes XP, score, grants or growth; hearts are never published, except — by the user's 2026-12-11 decision (ADR-022, batch A) — each student's own automatic homework hearts (`homeworkHearts`: which homework, 未繳交/未訂正, date), shown only to that student, never to helpers, groups or the class display; projections replace the whole class (no ghost data); initial passwords are shown once and stored only as Argon2id hashes.
- Identity (ADR-011/012/013): nothing opens before a verified Google sign-in; the account key is `sub` (never email); each account has its own IndexedDB; data that belongs to no account is never assigned automatically (preview → choose → backup → copy → undoable); Sheets authorization must be for the signed-in `sub`; sign-out/switch stops sync and clears memory before anything else; the login gate is not described as encryption or server-side access control.

## Verification
- `npm run verify` = inline-script syntax + import resolution, guardrails, ESLint (incl. index.html inline module), unit tests.
- `npm run test:e2e` = real-browser tests (playwright-core with system Edge/Chrome; fresh IndexedDB per test; screenshots in `test-results/`).
- A green run does NOT prove real Google OAuth/Sheets integration — that stays BLOCKED until the user supplies a Client ID and approves a test spreadsheet.
- Whenever scoring, backup, homework, XP, catalogue or sync logic changes: add a negative and a positive test.
- Never silence a failing check to get green CI.

## Persistence and upkeep
Change rules by editing this file with date + rationale, updating affected tests, and noting rollback. A fresh AI session must be asked to read `AGENTS.md`; cross-platform auto-loading is not assumed.
