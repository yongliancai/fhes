# FHES code map

## Entry
- `index.html` — page markup, CSS, and the main inline `<script type="module">` (UI controllers for the v5.1 screens). Imports `src/**`.
- Must be served over http(s) (ADR-005). Local: `npm run serve` → http://127.0.0.1:8765/

## Modules (`src/`)
| Path | Layer | Purpose |
|---|---|---|
| `src/core/dates.js` | core | Asia/Taipei local date/time helpers |
| `src/core/ids.js` | core | `uid`, `stableStringify`, content hash |
| `src/core/score.js` | core | v5.1 scoring rules: `isCounted`, `applyTo`, totals, `normalizeEvent` |
| `src/core/score-operations.js` | core | teacher batch previews, active score revisions and deterministic compensation source chains |
| `src/core/score-revisions.js` | core | source-chain validation, stale descendant quarantine, chain-bound acknowledgement plans and coherent score/XP projection |
| `src/core/sync-schedule.js` | core | Taipei 07/16 due slots, next slot and success-only receipts |
| `src/core/classes.js` | core | class defaults/back-fill (`ensureClassDefaults`, extensible fillers), sessions |
| `src/core/backup.js` | core | backup parse/build for v4/v5/v5.1/v6, v4 conversion |
| `src/core/homework.js` | core | homework types, assignments, event projection (DAG heads → conflicts), batch/undo, statistics, follow-up lists |
| `src/core/xp.js` | core | XP ledger derived from score events (`xpv`, `xpGroup`) + `xpEvents`; class milestones |
| `src/core/collection.js` | core | unlock rules (sequential/free, energy), deterministic grants, revoke, growth stages, special items, tags |
| `src/core/accounts.js` | core | batch D: per-student gift and collection accounts derived from score events and personal grants; start-date parameter; class totals per account |
| `src/data/catalog.js` | data | 6 worlds × 12 base items (stable ids `land-01`…), rarities, confirmation status, fact cards, art specs |
| `src/art/creatures.js` | art | original parametric SVG characters (placeholder art), silhouettes, growth-size |
| `src/art/scenes.js` | art | six habitat scenes, class-milestone decorations, actor slots |
| `src/ui/collection-ui.js` | ui | 圖鑑 tab: owners (groups/class), world tabs, habitat, cards, detail, unlock/grant/revoke, special items, tags, settings |
| `src/sync/schema.js` | sync | 11 sheets (Classes, Students, ScoreEvents, DailySnapshots, HomeworkAssignments, HomeworkEvents, XPEvents, Catalog, CollectionGrants, Settings, SyncMeta); fixed columns A–G + readable columns |
| `src/sync/engine.js` | sync | three-way hash sync, row-level push, re-check before update, tombstones, auto-merge of bookkeeping-only diffs, error classification, backoff |
| `src/sync/sheets-adapter.js` | sync | Google Sheets REST (batchGet/append/batchUpdate/create/addSheet), RAW writes |
| `src/sync/google-auth.js` | sync | Sheets authorization (GIS token model, `openid drive.file`), bound to the signed-in `sub` via userinfo; in-memory token |
| `src/auth/id-token.js` | auth (pure) | Google ID token verification (RS256/JWKS, iss, aud/azp, exp/iat/nbf, nonce, sub); `accountKey(sub)`; nonce |
| `src/auth/google-signin.js` | auth | loads GIS, renders the Sign in with Google button, fetches JWKS (memory only), verifies; 12 h session |
| `src/config.js` | config | deploy-time public `GOOGLE_CLIENT_ID` (empty in the repo) |
| `src/core/legacy.js` | core | rules for claiming pre-login data: summary, plan import (selected classes, skip existing), plan undo |
| `src/ui/auth-ui.js` | ui | login gate, account chip/menu, sign-out/switch/wipe, cross-tab sign-out, session watchdog |
| `src/ui/legacy-ui.js` | ui | reads the legacy DB without creating it, banner, preview/choose/backup/copy/undo/remove |
| `src/ui/sync-ui.js` | ui | local store adapter (IndexedDB + `syncState`), status badges, settings dialog, conflicts, scheduler |
| `src/ui/dom.js` | ui | `h()`/`s()` DOM builders (textContent only), dynamic modals |
| `src/ui/homework-ui.js` | ui | homework tab: projection-safe stats, teacher matrix, batch, follow-up, history, settings, reward rule |
| `src/ui/features.css` | ui | styles for v6 features |
| `src/ui/teacher-dashboard.js`, `src/ui/score-ui.js` | ui | phase-1 teacher overview, privacy-safe projection, atomic batch/correction controls |

| `src/core/student-projection.js` | core | v6.2: per-student DTO from v6.1 rules (no hearts), validation, SHA-256 hash (shared with the server) |
| `src/core/care.js` | core | v6.2: group care rules (3/day, mood, badges, team days); cosmetic only |
| `src/sync/student-api.js` | sync | v6.2: teacher client for the student API (in-memory bearer, accounts, versioned publish) |
| `src/ui/student-admin-ui.js` | ui | v6.2: 「學生系統」 dialog (accounts, one-time slips, publish, care summary); hidden when `STUDENT_API_BASE` is empty |
| `src/art/student-art.js` | art | v6.2: approved-art lookup by catalog ID with SVG fallback |
| `src/data/art-manifest.js` | data | approved art list (empty on this branch; generated on the art branch) |
| `student.html`, `src/student/*` | student page | v6.2: student learning centre, served same-origin by the API under a strict CSP. P3: my classes / class switcher / one code box, `#join=` links; `student-google.js` loads Google sign-in only when the server's switch is on (ADR-029) |
| `server/` | backend | v6.2: Fastify + better-sqlite3 + Argon2id API (`docs/STUDENT-SYSTEM.md`, `docs/api/openapi.yaml`) |

Dependency direction: `ui → sync → auth/core/data`; `auth` depends on nothing else. `core`/`data` are pure (no browser globals). Enforced by `scripts/guardrails.mjs`.

## 3D characters (batch E, ADR-034; development only so far)
- `assets/3d/`: character (bald base, LOD1, LOD2), 4 hairstyles, 20 accessories with LOD copies, colour mask and `manifest.json` (ids, slots, rarities, mount bones and positions, colour options).
- `src/data/avatar-catalog.js` (pure): accessory ids `acc-…`, options, `validateAppearance`, `validateEquipped`, `dropUnowned`; must equal the manifest (test).
- `src/core/avatar-math.js` (pure): Blender → three.js mount conversion. `src/core/perf-tier.js` (pure): device class, tiers, automatic step-down, crowd plan.
- `src/art/avatar3d.js`: loads GLBs once (meshopt), builds a character with hairstyle, colours and accessories, LOD choice, blob shadow. `src/art/avatar-lab.js` + `avatar-lab.html`: unlinked test page (`?mode=single` / `?mode=crowd&count=30&tier=…`); `scripts/avatar-bench.mjs` measures it in Edge and WebKit with tablet-like settings.
- `src/vendor/three/`, `src/vendor/meshoptimizer/`: bundled third-party code (MIT), excluded from ESLint.
- Accessory requests (batch E2, ADR-035): `src/core/accessory-requests.js` (pure, shared by teacher app and server) holds prices (`collection.personal.accessoryCosts`), request checks, confirm checks, grants with `requestId` and reconciliation. Server table `accessory_requests` (schema v7) stores requests only; routes `/api/student/accessories`, `/api/student/accessory-requests[/cancel]`, `/api/teacher/classes/:classKey/accessory-requests[/:id/approve|reject]`. Teacher UI: `src/ui/accessory-admin-ui.js` inside the student system dialog (one-tap confirm, confirm all, reject with a reason, give free, revoke); prices in the collection settings. Student UI: 🎒 section on 「我的成長」. Grants live in the existing `grants` table (`acc-…` item ids), so no IndexedDB, Sheets or backup change.
- Student wardrobe (batch E4, ADR-036): tab 「🧒 我的角色」 (`src/student/avatar-room.js`) with `src/art/avatar-viewer.js` (one character, orbit, stops when detached; 2D fallback without WebGL). Server table `student_avatars` (schema v8), routes `GET|PUT /api/student/avatar`; equipped items are filtered by the projection's `accessories.owned` on read. The student server serves `assets/3d` and the two vendor folders, and its page CSP allows `'wasm-unsafe-eval'` and `blob:`.
- Whole-class scene (batch E6, ADR-038): `src/art/class-scene.js` (four tiers, `planScene` distance LOD with a 0.5 m buffer, billboards in "lite", governor, off-screen culling) inside `src/art/class-scene-panel.js` (tier buttons, picked seat, seat list / no-WebGL view) and `src/art/class-scene.css`. Teacher: full-screen overlay from the student-system dialog (`GET /api/teacher/classes/:classKey/avatars`). Student: 「🏫 看全班」 in the garden (`GET /api/student/class-avatars`).
- Class-scene follow-ups (ADR-039): table `class_scene_settings` (schema v9) + `GET|PUT /api/teacher/classes/:classKey/scene-settings` let the teacher fix or turn off the student-tablet tier; the frame shows 2D cards (`flatRoster`) before 3D; `assets/3d/versions.json` (`scripts/asset-versions.mjs`) gives `?v=` URLs that the student server caches as immutable, everything else uses ETag/304.
- Group garden (batch E5, ADR-037): `src/art/avatar-scene.js` draws groupmates as walking 3D characters in a transparent, click-through layer over the 2D garden scene, with seat-number labels only; data from `members` in `GET /api/student/zoo`, built by the server from `student_projections.group_id` + `student_avatars`.

## Browser storage
Since v6.1 every Google account has its own IndexedDB `fhes-acct-<SHA-256(iss|sub)[0..32]>` with the schema below. The old database `classroomPowerhouseV5` belongs to no account: it is only read (never created/upgraded) by `src/ui/legacy-ui.js` for the explicit claim flow (ADR-012). localStorage holds only device preferences and the public OAuth Client ID; sessionStorage holds only a one-shot notice code. No credential is stored anywhere (ADR-011).

Schema (per account DB; same as the old `classroomPowerhouseV5`):
- v1 stores (v5/v5.1): `classes`, `students`, `events`, `dailySnapshots`, `meta`.
- v2 stores (v6): `hwAssignments`, `hwEvents`, `xpEvents`, `specialItems`, `grants` (all indexed by `classId`), `syncState` (key → last synced hash/row).
- Upgrade is additive (`onupgradeneeded` checks `oldVersion`); verified by `e2e/legacy-v51.e2e.mjs › IndexedDB v1 … upgrades in place`.

## Homework data
- `class.hwTypes` (11 defaults `hwt-01…hwt-11`, custom `hwt-<uid>`), `class.hwReward` (`{ enabled:false, xp:5 }` by default).
- `hwAssignments`: `{ id, classId, typeId, title, note, assignedDate, dueDate, archived, createdAt, updatedAt }`.
- `hwEvents` (immutable): `{ id, classId, assignmentId, studentId, field: submission|correction, value, prev, prevIds[], ts, date, batchId, deviceId, reason, undoOfBatch? }`.
- Current state = `projectRecords(hwEvents)`; never stored. Projection view shows aggregates only; teacher view must be toggled explicitly and resets when leaving the tab.

In-memory `S` mirrors the stores; totals are recomputed from events.

## Collection / XP data
- Score events created from v6 carry `xpv: 1` and `xpGroup` (the student's group at event time). XP is derived, never stored: student +N → `xpGroup` +N and class +N; group +N → that group +N once and class +N; penalties, negative scores, redemptions, pending/rejected and undone/revoked events give 0.
- `xpEvents`: `{ id, classId, scope: class|group, scopeId, delta, reason, source: manual|hw-bonus, sourceId, ts, voided }`.
- `grants`: `{ id: g|classId|ownerType|ownerId|itemId, ownerType: student|group|class, itemId, special, source: xp|points|teacher|special, cost, note, acquiredAt, revoked, revokeNote }`.
- `specialItems`: `{ id: sp-…, classId, name, rarity, tagIds[≤2], baseItemId, note }`.
- Personal collections (batch D, ADR-033): `ownerType: student`, paid with `source: points` from the collection account. Balances are never stored (`accountBook()`); purchases go through `app.grantTransaction`, which re-reads events, grants and prices inside one IndexedDB transaction. Unknown item ids (later accessories) are charged but neither shown nor published.
- Class settings: `collection { mode, costs, periodStart, personal?: { costs, since? } }`, `groupWorlds { [group]: worldId }`, `collectionTags [{ id, name, builtin, active }]`.

## Cloud sync (replaces Firebase)
- HomeworkTypes and Groups are embedded in the Classes row (`data` JSON + readable `hwTypes` column); HomeworkRecords are represented by the immutable HomeworkEvents log (current state is recomputed). This keeps one source of truth per fact.
- `syncState` store: `{ key: "<table>|<id>", hash, rev, row }` = last state confirmed by the sheet. Pending count = entities whose hash differs.
- Sync runs 4 s after any change, on `online`, on tab focus, or manually; retryable errors back off 5 s → 5 min; auth errors wait for the teacher to click 重新連線.
- Teacher-facing setup: `docs/GOOGLE-SHEETS-SETUP.md`.
- Hash cache (2026-12-22): `createHashCache()` in `src/core/ids.js` is keyed `<table>|<id>` and re-checks every field on each use, because some code edits entities in place. It is memory-only, shared across engine rebuilds and cleared on sign-out. The overview repaints only while visible (`refresh()` / `shown()`).

Phase-1 additions (2026-12-08): local per-spreadsheet scheduled receipts for Taipei 07:00/16:00; missed slots catch up while open/authorized/online. Web Locks serialize tabs and each holder reloads IndexedDB. `syncState.base` is an optional confirmed entity snapshot. Optional shared Settings `primaryDevice` and SyncMeta `name` provide explicit primary attribution; ambiguous two-sided edits still require a version-bound manual choice. Existing tables/A–G/JSON/revisions and the independent student publishing API are unchanged. See `docs/TEACHER-PHASE1.md` for correction chains, compatibility and synthetic trial instructions.

Review revisions: incomplete daily syncs persist a 10→15-minute capped retry window; ordinary data-change/foreground/online sync and manual recovery remain available with locks/revisions/CAS. `class.redeemPriceUpgrade` is an optional JSON marker for once-per-class all-fixed-item +30. Score correction `sourceHash` is optional audit metadata; mismatched descendants are retained/quarantined with visible source details. Explicit confirmation adds a chain-bound optional event `revisionResolution` through the existing IDB transaction and row sync. Only affected targets stop; partial snapshots optionally list `revisionPending`, preserving other settled targets when withheld targets are later completed. Class publication/projection waits for resolution. Neither IDB nor Sheets schema version changes. The teacher trial guide starts with full Traditional Chinese instructions and upgrade/rollback limits.

## Student system (v6.2)

Fresh-client follow-up: effective device status and both retirement planners also consult validated shared confirmations. Same-rev reviewed evidence is merged with current observations; older known receipts still require a genuinely newer compatible owner receipt, so a fresh browser cannot bypass by seeing only a compatible conflicting variant or higher peer rewrite. Confirm-time peer rereads reject newly shared evidence. Raw local observations and original shared rows remain intact.

Post-release item 53 (2026-12-09): `MIN_COMPATIBLE_VERSION` is independently v6.2.2; all old-version observations and owner-upgrade recovery compare against it rather than the current app version. Contradictory same-rev receipts retain optional local `evidence`; explicit lost-device confirmation appends a receipt-bound retirement with optional `evidence` through the existing meta transaction. Only covered evidence at the same revision can reuse it; new evidence/higher old writes reblock. Highest-rev duplicate declarations are all observed without changing normal row deduplication/conflicts. Own successful declarations use the actual written row time rather than a later clock sample. No backend/API/Sheet/IDB schema change; original rows and previous receipts stay intact.
Fourth review: v6.2.2 adds independent SyncMeta JSON retirement rows (`retiredDevice|…`, optional `retirement {version,spreadsheetId,deviceId,receipt,at,byDevice}`). Existing old peer adapters preserve these rows; they are excluded from device declarations. A retirement covers only the exact current receipt/high-water revision, not the device forever. Lower-revision observations cannot replace newer evidence; contradictory same-rev receipts stay ambiguous until a newer receipt. Explicit confirmation and sync peer merges reread meta atomically; publication reads sync/peer state together. Original device rows/history remain, owner upgrade still works, returning old higher revisions reblock. No Sheet/IDB schema or backend/API change. Version details hold technical receipts; entry points show short counts/names. `scoreRevisionView` is unchanged; synthetic measured limits are in TEACHER-PHASE1-PERFORMANCE.

Third review (2026-12-09): correction editing requires a complete event ledger and no existing child (including handled/quarantined children). Transaction rereads reject occupied correction IDs; existing source bookkeeping uses `put`, new events use create-only `add`, preserving atomic rollback. `scoreRevisionView` is unchanged. The teacher version is `v6.2.1`; existing SyncMeta JSON `appVersion` and A–G writer/rev metadata feed a per-Sheet local `sync.versionGate` receipt history. Known old IDs block newer-client publication until that ID writes a strictly newer owner receipt with a compatible numeric version. Own new metadata cannot clear peers; unknown/unmarked legacy rows warn without forcing migration. The frontend UI and API adapter guard manual/auto/override publication, with a second check after asynchronous preparation; the backend/DTO is unchanged. This cannot stop old binaries or prove unseen devices upgraded.

See `docs/STUDENT-SYSTEM.md` (architecture, permission matrix, data flow), `docs/STUDENT-THREAT-MODEL.md`, ADR-015…020. The teacher app stays the source of truth; the server stores only projections, student accounts (Argon2id), sessions (hashed) and care events. Local demo: `npm run student:dev`.

## Teacher store (wired in, switched off while `TEACHER_STORE_BASE` is empty; ADR-031, ADR-032)
- `server/teacher/`: `main.mjs` (entry, refuses a key in the environment), `app.mjs` (API under `/api/store/`), `db.mjs` (own SQLite file), `crypto.mjs` (row encryption, locked until the key is typed in), `unlock-channel.mjs`, `admin.mjs` (keygen, unlock, list counts, suspend; no way to read content).
- `src/sync/host-adapter.js`: API client, engine adapter, name-removing wrapper. `src/core/teacher-store.js`: table list, limits and name rules shared by both sides.
- Settings: `FHES_TEACHER_DB_PATH`, `FHES_TEACHER_UNLOCK_PATH`, `FHES_TEACHER_STORE_ALLOW` (full emails), `FHES_TEACHER_ORIGINS`, `FHES_IP_SALT`, `FHES_TRUST_PROXY`. Backups: `server/backup.mjs` with `FHES_BACKUP_PREFIX=fhes-teacher` and its own folder and key.
- Page: `src/ui/host-ui.js` (sign-in, copy, daily check, devices, delete) inside the sync dialog of `src/ui/sync-ui.js`; `src/core/sync-target.js` decides the one cloud master (spreadsheet or host); `src/sync/host-state.js` keeps host sync state in its own browser database `<account db>-host`; `src/auth/login-proof.js` makes the sign-in proof.
- Two modes: a linked spreadsheet stays the master and the host receives an upload-only copy after each complete Sheets sync; without a spreadsheet the host is the master and syncs both ways through the unchanged engine.
- Host installation: `docs/TEACHER-STORE-DEPLOY-GUIDE.md` (owner only), `deploy/*teacher*`, `scripts/teacher-store-drill.mjs`. Local trial without touching `src/config.js`: `npm run serve -- --teacher-store=<https address>`.
- Tests: `tests/teacher-store-stage2.test.mjs`, `e2e/teacher-store.e2e.mjs`, `tests/teacher-store-server.test.mjs`, `tests/teacher-store-sync.test.mjs` (`tests/helpers/teacher-store-harness.mjs`).

## Tests
- `tests/*.test.mjs` — Node built-in runner, imports production modules directly; synthetic fixtures in `tests/fixtures/` (v4/v5/v5.1 backups with hand-checked expected totals).
- `e2e/*.e2e.mjs` — playwright-core + system browser against `scripts/serve.mjs`. Every test signs in through `tests/helpers/fake-google.mjs` (fake GIS that really RS256-signs ID tokens with a per-run key, JWKS and userinfo routes); `e2e/auth.e2e.mjs` covers the gate, invalid tokens, isolation, sessions and token leaks.
- `tests/helpers/sheets-emulator.mjs` — Google Sheets REST emulator with fault injection; used by unit tests (fake fetch) and E2E (network routes for `sheets.googleapis.com` and a fake GIS script). Not shipped.
- `tests/server-*.test.mjs` — v6.2 backend through `app.inject()` with an in-memory DB and test-signed Google tokens (`tests/helpers/server-harness.mjs`); `e2e/student.e2e.mjs` runs the real API in-process with the teacher app and the student page.
- `scripts/guardrails.mjs`, `scripts/lint.mjs`, `scripts/check-inline-js.mjs` — deterministic checks.
