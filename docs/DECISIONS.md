# Architecture Decisions — FHES

## ADR-030 — Teacher workbench phase 1, compatible compensation and page-open scheduling (2026-12-08)

Item 53 fresh-client self-review additionally requires validated shared confirmations to supply missing observation history: compatible same-rev contradictions and higher non-owner rewrites cannot bypass the gate on a new browser. Both status and confirmation plans derive from the same effective evidence, including peer meta reread inside the existing transaction. Original raw observations are retained; newer compatible owner recovery remains available.

**Post-release item 53 amendment, 2026-12-09**: independently pin minimum compatibility to v6.2.2, changing it only for incompatible data interpretation, never automatically with the app release. Retain strict numeric comparison and unknown-version compatibility. Same-rev contradictory receipts show a short Chinese prompt and an explicit evidence-bound lost-device retirement in sync details. Extend only optional JSON inside the existing local gate/SyncMeta retirement rows; transaction rereads reject stale previews, original rows and acknowledgements remain, synchronized acknowledgements cover only reviewed evidence, new evidence or higher old-version writes reblock. Owner upgrade still needs its own newer compatible receipt. Do not change backend, DTO, schema or normal conflict protection. See MIN-COMPATIBLE-VERSION for pre-change scope and release conditions.

**Fourth review amendment, 2026-12-09**: lost/retired devices have an explicit receipt-bound confirmation path in sync details, stored as independent optional SyncMeta JSON peer rows. Use this table because legacy Settings adapters ignore unknown keys, whereas legacy syncPeers retain unknown row JSON. No device/event deletion, schema migration or backend/API change. Confirm rereads meta in one transaction; IDs are stable per receipt/confirming device, retries retain original confirmation time. Only an exact same-Sheet/current-receipt/high-water match can exclude a blocked ID; stale lower observations, same-rev contradictions, another writer or old returning higher revisions cannot silently reuse an acknowledgement. Owner upgrade remains an independent recovery path. Minimum teacher version v6.2.2 understands this UI/marker interpretation; old binaries and unobserved devices cannot be remotely stopped. Entry messages are short, technical details folded. scoreRevisionView performance work remains deferred; reproducible synthetic measurements stop at10,000 events, not a product capacity limit.

**Third review amendment, 2026-12-09 (Chief decision: reject overwrite)**: any existing child correction, including quarantined/handled evidence, permanently occupies `fix|sourceId`. Editing and batch undo reread the complete ledger in the same transaction and refuse occupied IDs in Chinese; new event inserts use IDB `add`, while legitimate original bookkeeping uses `put`. A collision aborts the entire transaction. Fresh corrections carry the existing `reviewNote:''` default so post-pull normalization does not invalidate a teacher's conflict preview; real changes still invalidate hash/rev-bound decisions. `scoreRevisionView` is intentionally unchanged. Existing SyncMeta `appVersion`, writer and revision metadata feed per-Sheet local `sync.versionGate`; known older IDs block newer-client publication until the same ID supplies a newer owner receipt at `v6.2.1` or later. Unknown/unmarked legacy data warns and keeps compatibility. This does not prove all devices upgraded or stop old binaries from publishing; all devices must upgrade before syncing the same Sheet. No backend/API/Sheet/store schema migration.

**Review amendment, 2026-12-08 (Chief/owner decision 1(a))**: the old exact-default-only upgrade decision below is superseded. Every unprocessed old class offers a one-time explicit preview/confirmation of all saved fixed items, custom items included, at +30. Optional `redeemPriceUpgrade {version,source,at}` is stored atomically with the class; new classes are marked, and unmarked complete new-default Draft lists are conservatively recognized as processed. Current list/version are reread in the transaction; stale other-settings saves preserve an existing completed marker/list. Historical redemptions and on-the-spot items are unchanged.

Scheduled incomplete runs persist a 10-minute, then capped 15-minute retry window for daily triggers only; ordinary dirty-data/foreground/online sync and manual sync/reconnect/version confirmation can retry immediately with existing locks. The overview names concrete missed slots and auth/network reasons, without implying closed-browser/background execution. Receipts remain success-only.

Corrections optionally record the semantic source hash (excluding mutable undone/update bookkeeping). Validation catches mismatched from-values, source versions, missing/cyclic sources and forks. Invalid descendants remain in history but are quarantined from numeric score/XP projections; warnings name source/event IDs and values. Second review amendment: teachers can explicitly confirm the verifiable version in sync details, adding optional chain-bound `revisionResolution` metadata to the retained events in a reread/check/write transaction. Changed/new chain evidence invalidates the acknowledgement; raw values/audits never change. Only affected targets are blocked; partial settlement with optional `revisionPending` excludes them and later fills withheld targets without changing already settled target values. Class projection/publication stays blocked until resolved. Old audit-less events remain readable using available identity/amount evidence. No shared API DTO, store version or Sheet column change.

- Authorized scope is the new isolated teacher-phase1 branch and a Draft PR: overview, fixed/batch score changes, arbitrary permitted score correction, personal default redemption prices, and clearer/scheduled Sheets sync. No deployment, student backend/DTO changes, new collections or evolution.
- Keep the existing linear confirmed-score ledger, `batchId`, `undoOf`, `undone`, redemption and XP ownership. A correction appends one deterministic `fix|sourceId` event with the numeric difference and an optional `{from,to,reason,at,xpAt}` audit; the source amount/reason/time remain intact. Stable source IDs route competing offline corrections into ordinary row conflicts instead of double reversals. XP uses the latest active corrected amount at its original XP time; historical snapshots and existing grants stay intact. Batch preview/read/check/write is an IndexedDB transaction, and a changed class/roster/event set refuses the old preview.
- New classes use 40/50/45/40 with an applied marker. Review decision 1(a) permits every unprocessed old class to explicitly confirm all saved fixed items, custom ones included, at +30 once. Preserve historical redemptions and on-the-spot items; recognizable already-priced Draft defaults are conservatively marked processed.
- Keep Sheets schema version 1, A–G and all existing readable columns/JSON/rev behavior. Add only optional local base snapshots and shared device/primary metadata. Primary attribution is trusted only against matching confirmed local/remote assignment; doubtful two-sided changes remain manual. Conflict confirmation binds both observed hashes and remote revision.
- Persist Taipei 07/16 receipts per account and selected spreadsheet, serialize tabs with native Web Locks, and recheck due work inside the lock. Offline/expired/failed/conflicted/raced/bad-row runs cannot complete slots. A later successful run can cover both missed slots. No closed-browser executor, permission expansion or token storage. Student publishing remains an independent channel.
- No new dependencies or database version. Browser trials use the existing fake Google/Sheets harness and temporary contexts. Detailed compatibility/rollback and the executable synthetic demo are in `docs/TEACHER-PHASE1.md`.

## ADR-001 — Branch-based safety (2026-11-24)
All work happens on `chore/code-factory-p0-p2` with Draft PR #1. No merge, deployment or production-data operation without a separate user decision.

## ADR-002 — v5.1 behaviour is the baseline
GitHub `main` @ `44879bb` (v5.1) is the behavioural baseline. The older v2.2 design document is reference only; where it conflicts with v5.1, v5.1 wins (e.g. hearts are penalty reminders, `earned` excludes redemptions, order-recording/pending flow).

## ADR-003 — Firebase replaced by Google account + Google Sheets
The front-end Firebase/Firestore sync is removed from the app (P5). Remote Firestore data is **not** touched: teachers who need it open the v5.1 build, export JSON, and import it into v6. See `docs/GOOGLE-SHEETS-SETUP.md`.

## ADR-004 — No framework rewrite
Static HTML + native ES modules + Node built-in test runner. No React/TypeScript/bundler: there is no evidence they reduce risk for this app, and a build step would complicate GitHub Pages and teacher self-hosting.

## ADR-005 — Native ES modules, no build step (2026-11-24)
Logic moves out of the inline script into `src/**.js` ES modules imported by `index.html`. Consequence: the page must be served over http(s) (GitHub Pages, or `npm run serve` locally); opening the HTML file directly from disk (`file://`) no longer works. This is acceptable because Google Identity Services also requires an http(s) origin. Benefit: Node tests import the exact production modules instead of extracting source text.

## ADR-006 — Browser E2E with playwright-core and the system browser
`playwright-core` (no bundled browsers) drives the installed Edge (Windows) or Chrome (CI). Each test gets a fresh browser context, hence an empty IndexedDB. External network is blocked in tests so fonts/CDNs cannot cause flakiness.

## ADR-007 — Homework state = projection of immutable events
Each change to a student × assignment cell is an immutable `hwEvent` with `prevIds` (the DAG parents). The current state is recomputed from events. Undo writes compensating events; sync only appends rows; concurrent edits from two devices appear as two DAG heads and are shown to the teacher as a conflict instead of a silent overwrite.

## ADR-008 — XP derived from score events, grants stored
XP is not stored as a running number. It is derived from confirmed score events that carry `xpv` (XP version marker) and the student's group at event time (`xpGroup`), plus explicit `xpEvents` (class bonuses, homework all-in bonus). Old events without `xpv` never back-fill XP. Collected items are stored as `grants` with deterministic IDs (`g|class|ownerType|ownerId|itemId`) so re-sending the same unlock can never create a duplicate.

## ADR-009 — Sync by three-way content hash, single-teacher model
Each synced row stores a content hash. Per entity: compare local hash, remote hash and last-synced hash → push, pull, nothing, or conflict. Only changed rows are written (row-level `values.batchUpdate` or `values.append`), never whole sheets. Google Sheets has no transactions: a small race window remains between the re-check and the write; it is detected on the next sync and surfaced as a conflict. Designed for one teacher using several devices, not many concurrent editors.

## ADR-010 — OAuth scope `drive.file`
The app requests only `https://www.googleapis.com/auth/drive.file` (files the app creates or the user opens with it). Access tokens are kept in memory only, never in localStorage/IndexedDB. The OAuth Client ID is a public identifier the teacher enters in settings; it is not committed.

> ADR-010 amended by ADR-013 (2026-11-25): the token request now also includes `openid`, only so the granted account's `sub` can be compared with the signed-in account. No new data access.

## ADR-011 — Required Google sign-in (方案 A), verified in the browser, no backend (2026-11-25)
**Decision.** The teacher must sign in with Google before anything opens. Sign-in uses Google Identity Services "Sign in with Google" (ID token). The ID token is verified in the browser by `src/auth/id-token.js`: RS256 signature against Google's JWKS (`kid`), `iss`, `aud`/`azp` = our Client ID, `exp`/`iat`/`nbf` with 60 s skew, a one-time `nonce`, and a non-empty `sub`. Decoding without these checks is banned by a guardrail. The account key is `sub`, never email. The session lives only in memory, lasts at most 12 hours, and ends on sign-out, account switch, expiry, sign-out in another tab of the same account, or reload. Nothing about the token is stored.

**Backend evaluated and not added.** A minimal backend (verify the ID token server-side, issue an httpOnly session cookie) was considered:
- The data does not live on a server. Class data is in the browser's IndexedDB on the teacher's device, and the cloud copy is in the teacher's own Google Sheet. A backend session would not protect either: IndexedDB is readable by anyone who can open DevTools in that browser profile, and Sheets access is authorised by Google with the user's own OAuth token.
- A backend would add hosting, secrets, uptime and a privacy surface (student data or tokens passing through a server) that the school would need to approve. Creating hosting needs separate user approval anyway.
- Google already enforces the cloud authorisation boundary server-side (Sheets ACL plus the `drive.file` scope).

**What this design does NOT guarantee (stated in the UI and in `docs/AUTH-SECURITY.md`):**
- The login gate is a client-side gate. Someone with the device, the same browser profile and DevTools can read IndexedDB without signing in. Local data is **not encrypted**.
- Browser-side token verification blocks forged, expired, replayed and wrong-audience tokens from unlocking the UI. It does not stop someone who modifies the page's code on their own machine.
- No server-side audit log of sign-ins exists.

**Encryption evaluated and not added.** No stable secret is available to the page after a Google sign-in (the ID token changes every time, and `sub` is not secret), so the data cannot be encrypted with a key tied to the Google login without a backend or a separate passphrase. A passphrase would add a second credential that teachers can lose, which would lock them out of student records. Instead, shared computers get an explicit "sign out and remove this account's data from this computer" action (backup first). Separate OS accounts or browser profiles per teacher are also recommended.

**Rollback.** Revert the commit. The legacy database is never modified, so v6.0 or v5.1 still open it.

## ADR-012 — Local data partitioned per Google account; legacy data claimed explicitly (2026-11-25)
- Each account gets its own IndexedDB: `fhes-acct-<first 32 hex of SHA-256("https://accounts.google.com|" + sub)>`. The name contains neither the sub nor the email. Spreadsheet ID, sync state, outbox (pending hashes), conflicts and device ID all live inside that database, so they are partitioned automatically.
- The pre-login database `classroomPowerhouseV5` (v5.1 or early v6) and the v4 localStorage cache belong to no account:
  - They are **never** opened by the app's normal path, upgraded or assigned automatically.
  - After sign-in, a banner offers a preview showing class names and counts.
  - The teacher ticks classes. The app first downloads a full legacy backup (and a backup of the account if it already has classes), then **copies** the selection into the account. Classes the account already has are skipped, never overwritten. The record is kept in `meta.legacyImport` so the teacher can "復原這次匯入".
  - "這不是我的資料" hides the banner for that account only.
  - Removing the legacy data is a separate action with two confirmations, done after a backup.
- This replaces the old automatic `migrateFromV4IfNeeded()`.

## ADR-014 — Google button uses the popup, not FedCM; authorized origins are checked in the app (2026-11-25, real-Google acceptance)
- **Popup instead of FedCM** (`use_fedcm_for_button: false`, `button_auto_select: false`): in real Chrome 158 the FedCM button signed a returning account straight back in after sign-out, with no chooser, so "切換帳號" could not switch (BUG-015). The popup shows Google's account chooser each time; cancel keeps the app locked.
  - Trade-off: popups can be blocked; Google may migrate the button to FedCM in future. Re-test before each release.
  - Popup sign-in once failed to reach the app in 2 of 4 tries; the callback now accepts any issued, unused nonce and never drops a response silently (BUG-017, OPEN).
- **`GOOGLE_AUTHORIZED_ORIGINS` in `src/config.js`** mirrors the Cloud console. Google's button gives the app no signal on `origin_mismatch`, so the login screen warns first when the current origin is not listed (e.g. `127.0.0.1` vs `localhost`).
- **The Client ID is committed in `src/config.js`** (user approval 2026-11-25, together with the merge/publish approval). It is a public identifier; no client secret exists in the app or the repo. E2E keeps testing the "no Client ID configured" screen by serving a blank `config.js` to that one context.
- **Revoke on sign-out stays**, although Google revokes the whole grant, so other devices must press "重新連線" afterwards (observed, S16). Security over convenience on shared computers.

## ADR-013 — Sheets authorization bound to the signed-in account (2026-11-25)
- The token client is created with `hint`/`login_hint` = the signed-in account and scope `openid drive.file`.
- After the token arrives:
  - `drive.file` must be granted.
  - `GET https://openidconnect.googleapis.com/v1/userinfo` is called with the token in the `Authorization` header, never in the URL, and its `sub` must equal the signed-in `sub`.
  - Otherwise the token is revoked and refused.
- On sign-out or account switch, `SYNC.stop()` cancels timers, drops queued conflict choices, revokes the in-memory token and refuses further runs, before the page reloads. A's queue therefore can never be sent with B's token.
- "使用這份" first probes the spreadsheet with a read-only metadata GET. A 403 or 404 refuses it, nothing is saved, and no other spreadsheet is substituted.

## ADR-015 — v6.2 adds a minimal backend for students only (2026-11-25)
**Context.** v6.2 lets students sign in and see their own data. ADR-011 rejected a backend because data lived only on the teacher's device; that reasoning does not hold for students, who must not get the teacher's data or tokens, and whose access must be checked by a server.
**Decision.** A small Node.js API (`server/`) holds per-student projections, student accounts and group care events. The teacher app stays the source of truth for score, homework, XP and grants (IndexedDB + Google Sheets, unchanged).
**Options compared** (no remote access to the VPS was made; based on project files and the user's statement that a VPS exists):
| | Existing VPS + Node (chosen) | Serverless (e.g. Cloud Run / Functions + managed DB) |
|---|---|---|
| Security | Full control; same-origin cookie for students; must patch OS/Node ourselves | Managed patching; cross-site cookies or token storage harder; more IAM surface |
| Cost | Already paid | New billing account and resources (needs approval) |
| Maintenance | One process, one SQLite file, nginx reverse proxy | Cold starts, vendor config, separate DB service |
| Domain / cookies | Student page and API on one sub-domain → `__Host-` cookie, `SameSite=Strict` | Needs custom domain mapping to get the same |
| Backup | File copy of SQLite (daily, encrypted) | Provider snapshots |
| Isolation | Separate system user, port bound to 127.0.0.1, own data directory; must not share the existing site's process | Strong by default |
**Consequence.** Deployment, domain, TLS, nginx/PM2 changes are listed as approval items; nothing is done on the real VPS.
**Rollback.** The teacher app works without the API (feature hidden when `STUDENT_API_BASE` is empty). Stopping the process removes the student system; teacher data is unaffected.

## ADR-016 — Stack: Fastify 5, better-sqlite3, Argon2id (2026-11-25)
- Fastify: maintained, schema validation, body limits, no extra plugins except `@fastify/cookie`.
- better-sqlite3 instead of `node:sqlite` (still experimental in Node 22): mature, synchronous, real transactions; one file, easy backup. Suitable for one school (hundreds of students).
- Argon2id (`argon2` package, OWASP parameters m=19 MiB, t=2, p=1). Node 22 has no built-in Argon2.
- The server imports the browser's pure modules (`src/auth/id-token.js`, `src/core/student-projection.js`, `src/core/care.js`) so rules are written once.

## ADR-017 — Teacher authentication on the server (2026-11-25)
- The teacher app already receives a Google ID token at sign-in. When the student system is configured, that token (and its nonce) is sent once to `POST /api/teacher/session`, then dropped from memory.
- The server verifies it with Google's JWKS using the same `verifyGoogleIdToken()` (signature, iss, aud/azp, exp, sub) plus `iat` no older than 10 minutes. The nonce is supplied by the client and is inside the token, so on the server it is only a consistency check; replay protection is the one-time use of the signed content (SHA-256 of `header.payload`, kept until expiry), not of the raw string (BUG-023).
- Only teachers on `FHES_TEACHER_ALLOW` (full email or `@domain`, `email_verified` required) get a session; quotas: 30 classes per teacher, 80 accounts per class (BUG-022).
- The server returns an opaque Bearer token (8 h, stored hashed) kept only in the teacher page's memory. CORS allows only configured teacher origins. No cookies for teachers → no CSRF.
- A class belongs to the teacher who created its link: `(teacherId, localClassId)`. Other teachers get 404.
- Tests use a test JWKS injected into the app factory; the production entry (`server/main.mjs`) always fetches Google's JWKS and refuses to start without a Client ID. No test flag exists in production code paths that skips verification.

## ADR-018 — Student accounts and sessions (2026-11-25)
- Teachers create accounts; usernames are random (`abc1234` style, ambiguous letters removed); initial passwords are 10 random characters from a 32-letter alphabet, shown once.
- First sign-in must change the password (policy: ≥ 8 chars, not the username, not common, not one repeated character or a simple sequence).
- Sessions: random 256-bit id in a `__Host-fhes_sid` cookie (HttpOnly, Secure, SameSite=Strict); server stores SHA-256 only; idle 2 h, absolute 12 h; rotated on sign-in and password change; all revoked on teacher reset/disable.
- Every state-changing student request needs `X-FHES-CSRF` (per-session token) and an allowed `Origin`.
- Every attempt is counted before the asynchronous Argon2 check (BUG-021). Lockout per account (5 failures → 1, 2, 4 … 15 min) and per IP (200 failures / 15 min → 429, high enough that one NAT'd classroom is not locked out by typos). Unknown usernames still run one Argon2 verification. Behind nginx, `FHES_TRUST_PROXY` must be set explicitly.
- All ACL comes from the session: `accountId → classId, localStudentId`; the group comes from the latest projection. Student endpoints take no identity parameters.

## ADR-019 — Group care is cosmetic and capped (2026-11-25)
- Care events live only on the server. Each student has at most 3 counted care actions per Asia/Taipei day across all groups, enforced by `UNIQUE(account, localDate, slot)` with `slot ∈ 1..3`, inside a transaction; `UNIQUE(account, idempotencyKey)` makes retries safe. Extra actions return `counted:false` and only play an animation.
- Care changes mood (calm → happy → very happy; never negative), unlocks group decorations at 10/30/60/100/160 counted actions, and gives a "team day" star when at least half of the group's members cared that day.
- Care never creates XP, score or grants, and does not change growth stages. Projections are built from v6.1 data only.
- No death, sickness, decay below neutral, streaks or daily-login pressure.

## ADR-020 — Teacher projection publishing (2026-11-25)
- `src/core/student-projection.js` (pure) builds per-student DTOs from v6.1 data with the existing rules (`computeTotals`, `projectRecords`, `xpLedger`, `growthStage`). Hearts are not published.
- Publishing is manual ("發布到學生系統"), optionally automatic after changes (debounced). Each publish carries `version` (monotonic, ms) and a SHA-256 `hash` of the canonical content. Older version → 409; same version + same hash → idempotent 200; same version + different hash → 409.
- A newer version replaces the whole class in one transaction: students or groups missing from it lose their projection (no ghost data).
- The teacher can choose to publish seat numbers instead of names.
- The student page shows the publish time and warns when it is older than 3 days.

## ADR-024 — Platform users are separate from class memberships (2026-11-27, P1)
- **Context**: v6.2 had one student account per class. The multi-class plan (`docs/V62-MULTICLASS-DESIGN.md`) lets one person belong to several teachers' classes.
- **Decision**:
  - New tables `users`, `password_credentials` and `auth_identities` (Google; only `SHA-256(iss|sub)` is stored).
  - `student_accounts` is rebuilt in place as the **class membership** table. The table name and ids stay the same, so care events (`account_id`) and helper registrations (`helper_account_id`) keep their foreign keys and data untouched, and the daily care limit and helper rights are per class without any change.
  - Old accounts become one user each, so nothing is merged by name or email.
  - Teachers get a user and a Google identity from their existing `account_hash`.
  - Student sessions now point to the user; all student sessions are logged out once at the upgrade.
- **Migration safety**:
  - Steps that rebuild a referenced table turn foreign keys off outside the transaction and require an empty `foreign_key_check` plus a count reconciliation before COMMIT.
  - Any failure rolls back the whole step.
  - A database newer than the program is refused (`SchemaTooNewError`), so going back to old code cannot corrupt a new file.
- **Consequences**: teachers' publishing and the projection format are unchanged.

## ADR-027 — Per-class student API; the server decides who and which class (2026-11-27, P1)
- **Decision**:
  - Student routes also exist as `/api/student/classes/{memberId}/…`. `memberId` is the student's **own** membership id ("my code in this class"). The server accepts it only if it belongs to the signed-in user and is active; otherwise 404.
  - The design proposed the teacher-side `classKey` here instead. It was changed because student responses have never contained a classKey, and the existing security test enforces that.
  - The old single-class paths keep working when the user has exactly one active class. With several classes they return 409 `choose_class`; they never silently pick the first one.
  - Disabling a membership affects only that class. The student is logged out only if it was their last active class.
  - Teachers can reset only passwords that their class issued, and only if the student is not in another teacher's class (D3; P2 narrows this further, see ADR-028).
  - A suspended teacher (`teachers.status`) is refused at sign-in and on every request.

## ADR-028 — Teacher self-signup, invitations, claim codes and admin-approved password resets (2026-11-27, P2)
- **Context**: the multi-class plan lets any teacher open classes and lets students join several teachers' classes. Decisions D3, D3a, D4 and D5 in `docs/V62-MULTICLASS-DESIGN.md` §11.
- **Decision**:
  - `FHES_TEACHER_SIGNUP=allowlist` (default) or `open`. Open mode accepts any Google account with a verified email and creates an empty teacher (`teachers.signup='self'`). It gives no access to anyone else's class. Switching back to allowlist takes access away again at the next sign-in.
  - A teacher can link at most 10 new classes per day (30 in total). Teachers can be suspended from the admin page or the host CLI (`server/admin.mjs`). Suspension signs them out at once and stops their invitation and claim codes.
  - **Invitation codes** only create a *join request*. The teacher chooses which local student the request is; the student's typed name and seat are hints, never used for matching. At most 3 live codes per class, 7 days by default, with a use limit; codes can be revoked.
  - **Claim codes** are one-time codes for one specific local student, printed by the teacher; 30 days. Regenerating a code for the same student voids the old one.
  - Codes are 10 characters from a 31-character alphabet (about 2^49), stored only as an HMAC and shown once. Wrong codes are limited to 10 per user and 50 per IP per 15 minutes.
  - **Remove from class** and **leave class** end that membership on the next request. The user, their password and their other classes are untouched. Rejoining the same class reuses the same membership row.
  - Removed or left memberships no longer block sign-in. A user with no live class can sign in but sees no class data.
  - **D3**: a teacher can reissue a password only if their class issued it and nobody has signed in with it yet (`password_credentials.first_login_at`). Otherwise the teacher sends a reset request. Only the platform owner can approve it; approval creates a one-time initial password shown once, signs the student out everywhere and is audited.
  - **D3a**: the platform owner is bootstrapped from `FHES_ADMIN_EMAIL` (verified email, only while no owner exists). After that only the identity hash counts. The admin API uses Bearer tokens (no cookies), 4-hour sessions, audit for every action. The API is off when no admin email is configured. School admins are not in this version.
  - The admin page (`admin.html`) lives on the teacher site, because that site already loads Google sign-in; the student site's CSP stays unchanged.
- **Consequences**:
  - Database v4 (new tables; `sessions` rebuilt only to allow `kind='admin'`). Existing sessions are kept.
  - The teacher UI gets invitation codes with a QR code (`src/vendor/qr.js`, no CDN), join-request approval, claim-code slips, "remove" and the D3 reset buttons.
  - The student page's own "join class" screen and the `#join=` link handling come in P3 (done, see ADR-029).

## ADR-029 — Student multi-class screens and optional student Google sign-in (2026-11-28, P3)
- **Context**: decision D6 (students may sign in with Google) and the P3 work package in `docs/V62-MULTICLASS-DESIGN.md` §10.
- **Decision**:
  - The student page shows "My classes": one class opens directly, two or more get a class switcher, none shows the join form. Every request uses `/api/student/classes/{memberId}/…`.
  - Switching class clears the screen. A request generation counter drops answers (and errors) that arrive after the student switched away (T30). Nothing is written to browser storage; the class list and the selected class live only in memory.
  - One code box: `POST /api/student/redeem` tries claim codes first, then invitation codes. An invitation code without a name returns `need_name`, which is not counted as a wrong code.
  - QR links `student.html#join=<code>` are read into memory and removed from the address bar with `history.replaceState`. If the student is not signed in, the code waits until sign-in.
  - Student Google sign-in is off by default (`FHES_STUDENT_GOOGLE=on` turns it on). Only then does the student page's CSP add `https://accounts.google.com/gsi/` (script `gsi/client`, style `gsi/style`, frame and connect), and its `Cross-Origin-Opener-Policy` becomes `same-origin-allow-popups`. API responses keep the strict headers.
  - A Google account that is not linked yet is **not** turned into a new account automatically: the server answers `not_linked`, the page explains that students with a teacher-issued account should sign in with their password and link Google there, and only a second, explicit click creates a new account with no class (`create: true`). At most 60 new Google accounts per network per 15 minutes.
  - Linking needs the current password and a fresh Google sign-in. A Google account that already belongs to another user is refused (409), never merged. Unlinking needs the password; an account created with Google has no password and cannot unlink.
  - Forgotten password (D3): a student who linked Google signs in with Google and sets a new password after another fresh Google sign-in. All other sessions are signed out. Memberships are unchanged.
  - Users now have a kind (`student` or `staff`). A teacher's or the admin's Google account cannot be used on the student page, and a Google account used by a student cannot become a teacher or the admin.
  - Only the hash of `iss|sub` is stored; no email or name.
- **Consequences**:
  - Database v5 adds `users.kind` (backfilled: teachers and the admin are staff; users with a password, a membership or a join request are students).
  - Turning the switch on needs work outside this repo: the school's Google Workspace admin must trust the app for students under 18, and the OAuth client must list the student site as a JavaScript origin. Password sign-in always stays available.
  - The fake Google library used in browser tests now also covers the student page. Real Google and real Safari are not verified.

## ADR-021 — 小老師 (student helpers) register homework through the student system (2026-11-26)
- Decided by the user (multiple-choice discussion): helpers use the student system, may register **all** homework of their class, and the teacher app receives registrations **automatically** (every 5 minutes, before each publish, or on demand).
- The teacher marks helpers per account (`student_accounts.is_helper`, schema v2). Permission is checked on every request from the session; removing the flag takes effect on the next request.
- Helpers see classmates' seat/name (seat only in seat mode) and the 4 simple states for published homework; never scores, hearts, groups or other classes. They cannot register themselves (403) or classmates not in the published roster (400). Only the 4 simple states are allowed (免交 stays teacher-only). 3000 rows per helper per day.
- Registrations are stored server-side (`hw_registrations`, kept 120 days) and pulled by cursor. The teacher app turns each into ordinary homework events with fixed ids `hwr|<id>|n`, timestamped at registration time; a cell the teacher changed after the registration is left alone. The teacher's data stays the source of truth; the server never edits it.

## ADR-022 — Automatic hearts for overdue homework (2026-11-26)
- Decided by the user: 未繳交 and 未訂正 count from the moment they are registered; only school days count (weekends and teacher-listed holidays excluded, Asia/Taipei); one heart per 24 school-hours (configurable 1–168), repeating every day; hearts stay after the work is handed in (the teacher can remove them as usual).
- Pure rule in `src/core/hw-hearts.js`; the teacher app runs it on start-up, after import or sync, after pulling helper registrations, and every minute. Heart ids are fixed (`hwheart|<event that started the wait>|n`) so several devices or repeated runs never double-count, and a heart the teacher removed or undid is never re-created.
- Only time after `hwAutoHeart.since` counts: upgrading or switching the rule back on never back-fills old homework. Archived homework stops accruing.
- Hearts are created with the creation time as their date (not back-dated), so already-settled daily snapshots never change. They are marked `source: 'hw-auto'`, shown as recorded by 「自動（作業逾期）」, and excluded from 「復原上一步」.

- **Superseded in part on 2026-12-11 (user decision, batch A):** automatic hearts now have exactly two triggers — (a) the homework has a due date, the due date has ended (00:00 Asia/Taipei the next day) and the cell is registered 未繳交, counting from the later of the two; homework without a due date never adds hearts for 未繳交; (b) 未訂正 that is still not cleared one full school day after it was registered (due date irrelevant). Afterwards one heart per further full school day, no cap; handing in/correcting keeps the given hearts and stops further ones; hearts missed while the teacher computer was off are added on the next run. Switching the rule off and on counts from the moment it was switched back on (`since`, ids carry `@<since>` so they never collide with earlier hearts); waits that began before `hwAutoHeart.skipBefore` (old classes: the original `since`) never count. Legacy hearts are neither withdrawn nor recounted: ids are unchanged (`hwheart|<start event>|n`), so the new rule only continues once its count passes what the old rule already gave.
- Each student sees their own automatic homework hearts (last 60 days: homework, 未繳交/未訂正, date, n-th) through the optional projection field `homeworkHearts`; projections without it stay valid, so the server must be deployed before (or with) the teacher app that publishes the field. Helpers never see it. The teacher's homework statistics and CSV gain a 「作業愛心」 column.
- Release (Chief ruling 2026-12-11): `TEACHER_APP_VERSION` and `MIN_COMPATIBLE_VERSION` are raised to v6.2.3 because the heart rule is a changed interpretation of the same data. Once a v6.2.2 teacher device is observed in the shared spreadsheet, v6.2.3 devices pause student-system publishing until that device upgrades (syncs a v6.2.3 receipt itself) or is retired through the existing retirement receipt. Limit: this observed-receipt gate cannot stop an old binary that never syncs from adding hearts by the old timing; shared ids still prevent duplicates. Deploy order: server first, then the teacher app.
- Student wording (Chief ruling 2026-12-11): the list is titled 「近 60 天作業愛心紀錄」 with the note 「老師消除愛心不會從紀錄中移除」, so it is not read as the current heart count.

## ADR-023 — Four homework buttons (2026-11-26)
- 繳交／未繳交／未訂正／已訂正 are combinations of the existing two dimensions (submission × correction); the data format and v6.1/v5.1 compatibility are unchanged. One press writes at most two events (correction 1 ms after submission). 免交, 清除登記 and 不需訂正 remain for the teacher under 「更多」.

## ADR-024 — 芽芽園 SproutPark: one light green/white theme for the whole site (2026-12-12, batch C stage 2)
- The owner approved the stage 1 samples on 2026-12-12 (colours, radii, semantic colours, projection type size and contrast) and asked for the version label to move into settings. The dark space theme is retired everywhere: teacher app, student learning centre, admin and privacy pages.
- `src/art/theme.css` (`--sp-*`) is the single source of colour. `index.html` keeps the old variable names (`--cyan`, `--gold`, …) so v6 styles and JS keep working, but maps them to `--sp-*` on `:root, .sp-projection`. Re-declaring them on `.sp-projection` makes projection areas pick up the stronger projection inks automatically.
- System fonts only; no Google Fonts, starfield canvas, scan lines, chamfered buttons or robot mascot (the praise helper is now 🌱). Student pages keep loading only `/src/(art|student)/*.css` (no `server/` change, works under the `/fhes/` subpath). `privacy.html` copies the same values inline because its CSP forbids external styles.
- The 2.5D park keeps its dark stage (the world backdrops are designed for it) with a white frame; controls, panel and empty-state hints on the stage are white with dark text. Locked silhouettes are mid grey-green, not near-black.
- Backup format, API and IndexedDB schema are unchanged. New backup file names start with 「芽芽園_」; older 「班級動力站_」 files still import.
- Rollback: revert the batch C stage 2 commit; there is no data migration.

## ADR-031 — Teacher store: teacher data on the own host, stage 1 (2026-12-23)
Owner approved the migration plan's five decisions and stage 1 (local development, synthetic data only). Nothing is wired into the shipped app; Google Sheets remains the cloud copy. Host access, real data and deployment each need a new approval.
- **Separate program, database and OS account** (`server/teacher/`, default port 8791, loopback only). It loads no student-system code. `server/src/google-jwks.mjs` was split out of `server/main.mjs` so both can use it.
- **The sync engine is unchanged.** `src/sync/host-adapter.js` implements the engine's five remote actions. It fetches the whole manifest (id, rev, hash) in one response, then only the contents this computer lacks. The manifest is never paged or "recent changes only": the engine re-uploads rows that look missing.
- **The host decides versions.** Writes carry `expectRev`; one stale row rejects the whole request (409) and the existing conflict flow takes over. Resending after a lost response is recognised (same rev, hash and device).
- **Seat numbers only.** Names exist in `students[].name` and `dailySnapshots.students[].name`. `withoutLocalNames()` removes them before hashing and upload and puts the local ones back on download (otherwise "N號"). The server checks again with an allow-list: students and daily settlements may only contain known fields (`fullName`, `studentName`, … are refused, seats must be numbers); elsewhere any top-level field that looks like a name is refused unless it is the table's own `name`. A new field in those two places must be added to `src/core/teacher-store.js`, otherwise upload stops and names the field. Free text (reasons, notes) can still contain a name a teacher typed; the UI reminder is later work.
- **Encryption**: AES-256-GCM per row, HKDF sub-key per teacher, AAD = use|teacher|table|id|rev. Hashes are encrypted too, because an unkeyed content hash allows guessing. Ids, revisions, times, device ids and row counts stay readable.
- **The data key is never stored on the host** (the hosting company's weekly image would hold database and key together). The program starts locked (503) and the owner types the key through a 0600 Unix socket (`admin.mjs unlock`). Both sides refuse a socket folder that another account could change, and `unlock` checks the socket's owner and mode before asking for the key, so a planted socket cannot collect it. Cost: after every restart sync pauses until someone unlocks it; teachers keep working locally. The nightly backup's own key may be on disk, since the contents inside stay encrypted with the data key.
- **Sign-in proof**: nonce = SHA-256(`fhes-teacher-store|` + verifier). The student system receives the same Google credential and nonce but never the verifier, so a compromised student system cannot reuse the credential here. The sign-in page has to generate its nonce with `createLoginProof()` when it is wired up.
- **Allowlist only, full email addresses** (`@domain` is refused; no open mode). Sessions are in memory, 8 h, bound to one device id. Suspension and device revocation apply on the next request.
- **Limits of device revocation**: the device id is made by the browser. A stolen laptop that is still signed in to the teacher's Google account can clear it and sign in again as a new device; only a "new device" notice is recorded. To really shut a lost laptop out, the teacher must sign that device out of Google (Google account → security → devices) and change the password, or ask the operator to suspend the account (`admin.mjs suspend`). Any signed-in device can also revoke all the teacher's other devices. The UI must say this when it is wired up.
- **Locked and origin checks** use the matched route, never the raw address, and apply to everything except `/api/health`, including unknown addresses (PR #20 review: `/api/%73tore/…` skipped a string comparison).
- **Deletion**: tombstones keep no content; replaced versions stay 30 days. After "permanently delete" the store answers 410 until reopened, otherwise another computer would upload everything again.
- **Rollback guard**: if a host row is older than what this computer last confirmed and differs, sync stops instead of pulling old data over newer data.
- **Required when installing on the host (stage 2)**: put the unlock socket in a folder only the service account can write (`RuntimeDirectory=fhes-teacher`, `RuntimeDirectoryMode=0700` → `/run/fhes-teacher/`) and run `unlock` as that account; turn off core dumps (`LimitCORE=0`) because the key is in memory; no swap for this service (`MemorySwapMax=0`) or encrypted swap; keep `FHES_LOG` off, since the request log contains raw IP addresses.
- **Left for later stages**: key rotation, UI wiring, separate browser database for host sync state (do not raise the current IndexedDB version), service/nginx files, off-site backup, the procedure after restoring a host backup or reopening a wiped store (sync state must be reset on each computer), restore drill and load test on the host.
- Rollback: delete `server/teacher/`, `src/sync/host-adapter.js`, `src/core/teacher-store.js` and their tests; the optional `prefix` in `server/backup.mjs` defaults to the old behaviour.

## ADR-032 — Teacher store stage 2: page wired to the host, owner-run installation (2026-12-27)
Owner approved stage 2 after the school agreed to the host location. Synthetic data only; the owner installs, types the key, backs up and verifies personally (`docs/TEACHER-STORE-DEPLOY-GUIDE.md`).
- **Off by default.** `TEACHER_STORE_BASE = ''` ships: no section, no request, no extra browser database, same behaviour as before. Setting it back to `''` is the page rollback. Filling it in opens the feature to teachers and needs a separate approval (stage 3).
- **One cloud master at a time** (`src/core/sync-target.js`). A linked spreadsheet is always the master; the host then only receives a copy. The host becomes the master only when no spreadsheet is linked, and a spreadsheet cannot be linked while it is.
- **Copy mode never writes to the teacher's computer.** It runs after a complete Sheets sync, treats this computer as the truth, and once a day downloads everything and compares row by row (30 results kept, the evidence stage 3 needs). If it would delete more than 50 rows and more than 20 %, it stops and asks. A host failure never affects the spreadsheet sync.
- **Opt-in.** Nothing is sent to the host until the teacher signs in to it. Afterwards the normal Google sign-in also signs in to the host. The student system gets only the credential and nonce, never the verifier.
- **Separate browser database** for host sync state; the account database version is not raised, so older pages still open it. "Remove this account's data" deletes both.
- **Only changed rows in the manifest** (`?since=<cursor>`; database v2 adds `seq`). The page merges them, compares the total count, and reloads everything on a mismatch. The cursor is invalid after a restart, restore or wipe. The engine still always receives a complete list.
- **After restoring an old backup** the page stops ("host is older than this computer"). The teacher picks the most recent computer and presses "用這台電腦的資料補回主機".
- **Trial from the owner's own computer** at `http://localhost:8765` through `serve.mjs --teacher-store`; it also blanks the student system address so a trial cannot reach the live student system.
- **systemd, not PM2**: memory-only key needs `LimitCORE=0`, `MemorySwapMax=0`, a private runtime folder, and a sandbox that hides the student folder and the backup key.
- **Known, unchanged**: a computer joining for the first time may be asked once which `lastSettledDate` to keep, exactly as with the spreadsheet.
- **Before stage 3**: off-site backup place, Ubuntu 22.04 support end (April 2027), reminding teachers about free text (the page counts texts that contain a student's name but does not change them). Optional: `UV_THREADPOOL_SIZE=2` for the student service made the teacher's sync faster in the drill; changing that live service is the owner's decision.
- Rollback: leave `TEACHER_STORE_BASE` empty; on the host, stop the service (guide section 10).

## ADR-033 — Personal collections and two point accounts (2026-12-23, batch D)
- Decided by the owner (2026-12-11): besides groups and the class, each student has a personal collection. Every point a student earns goes into two accounts, the gift account and the collection account; each is spent on its own.
- Balances are derived, never stored, so devices cannot disagree about a number: gift = the existing spendable score (unchanged); collection = score points that are not gift redemptions, minus the cost of the student's active grants with `source: 'points'`. Corrections and withdrawals follow the existing correction chains.
- Chief rulings (2026-12-23): a teacher deduction lowers both accounts (a negative balance only stops further purchases; nothing is taken back); purchases are made in the teacher app only, students just see their balance and items; the reveal order follows the class's existing setting.
- Start date is a parameter: `null` counts all earlier points, a timestamp counts only points from then on (a later correction follows the date of the original record). `PERSONAL_SINCE_DEFAULT` in `src/core/accounts.js` is the app default; `collection.personal.since` overrides it per class. **The owner decided on 2026-12-23 that all earlier points count, so the default stays `null`.**
- Prices live in `collection.personal.costs` (default 10/20/35/60), separate from group energy prices; the price paid is frozen in the grant. Growth of a personal item uses the student's own points earned after the purchase, with the existing 10/25/45 steps.
- No migration: same tables, IndexedDB version, Sheets columns and backup version. Class rows are not rewritten to add defaults. v6.2.3 keeps personal grants untouched but does not show them, so only `TEACHER_APP_VERSION` rises (v6.2.4) and `MIN_COMPATIBLE_VERSION` stays v6.2.3. If a v6.2.3 device publishes, students temporarily do not see their personal collection until a v6.2.4 device publishes again.
- Students get the optional projection field `personalCollection` (balance, items with stage), returned to that student only. The old server rejects unknown fields with `invalid_projection`.
- Rollout order (Chief ruling 2026-12-23, approach B): merging to `main` updates the teacher app at once, while the server is deployed by hand. Still deploy the server first, then merge. If the order goes wrong, publishing does not stop: when the server rejects only whole student rows (`students[n]`), the teacher app resends once without `personalCollection`, says 「學生端主機尚未更新，個人收藏暫不顯示」 and keeps that notice until a publish succeeds in full. Any other rejection is reported as before, and a second rejection is not retried.
- **All teacher devices must be upgraded to v6.2.4** (reload the page). v6.2.3 is not blocked, but each publish from it hides 「我的收藏」 on the student page until a v6.2.4 device publishes again.
- The start date is compared with the effective time of a record (`confirmedAt` first), as scoring does: a point recorded before the start date but confirmed after it counts.
- Prepared for later batches: accessories can use the same table and account (`acc-…` ids); `classTotals()` keeps the two accounts apart for class monuments. The owner decided on 2026-12-23 that class monuments will use the gift account (not built in this batch).
- Known limit: two offline devices can each buy a different item with the same points; after syncing the balance may be negative (shown as such, nothing is removed). Two tabs of one browser cannot, because the purchase re-checks inside one transaction.
- Rollback: either side can be reverted alone. The server database schema is unchanged, so reverting the server needs no database restore; an old server reads data stored by the new one and drops the personal collection at the next publish. Personal grants stay in the teacher data and are ignored by the old version.

## ADR-034 — 3D characters and accessories, stage 1: shared 3D module and tablet tiers (2027-01-02, batch E1)
- Owner decisions (2027-01-02): students request accessories and the teacher confirms with one tap (D1); accessory prices are stored apart from animal prices, default 10/20/35/60 (D2); 4 hairstyles, 4 skin, 8 top and 4 trouser colours (D3); the group garden shows seat numbers only (D4); the class scene with 25–30 characters is shown on the teacher screen **and** on student tablets (D5). Chief adopted by recommendation, owner may change: requests expire after 14 days, at most 3 pending per student, the class scene shows seat numbers only. Target tablets: school Chromebooks (Chrome) and iPads (Safari/WebKit); models and loan dates not known yet.
- three.js r188 and the meshopt decoder are bundled in `src/vendor/` (MIT, unchanged except relative imports) because the app has no build step and the teacher page loads no scripts from a CDN.
- Mounting rule measured in the browser on 2027-01-02: manifest positions are Blender coordinates (Z up, -Y forward) → three `(x, z, -y)`; Blender XYZ Euler → quaternion with the same axis swap (`src/core/avatar-math.js`, cross-checked against three.js in tests). The GLB scene keeps its own root transform inside an outer group; the offset to the bone is computed from the untouched rest pose, so items can be changed while a character is animating.
- Recolouring uses one 512 px mask (R skin, G top, B trousers) and a shader patch; no extra texture per colour.
- Four quality tiers (`src/core/perf-tier.js`): high (teacher screen, single preview), standard (tablet default: LOD1, no real-time shadows, blob shadows, DPR 1, 30 Hz animation), smooth (8 nearest LOD1, the rest LOD2 with head and back only, 12 walking), lite (6 nearest animated, the rest frozen). Below 28 FPS for 3 s → one step down; back up only after 20 s above 50 FPS, never above the starting tier; at least 10 s between switches; a teacher setting can force a tier.
- Nothing is shipped to users yet: `avatar-lab.html` is an unlinked development page. The student server (CSP `'wasm-unsafe-eval'` and `blob:`, static allow-list for `/assets/3d/` and `/src/vendor/`) changes in batch E4, when student pages first show 3D, so no server update is needed before then.
- Rollback: delete the new files; no data, storage or server change.

## ADR-035 — Accessory prices, student requests and one-tap teacher confirmation (2027-01-02, batch E2)
- Owner decisions (2027-01-02): students request accessories and the teacher confirms with one tap (D1); accessory prices are stored apart from animal prices in `collection.personal.accessoryCosts`, default 10/20/35/60 (D2). Chief defaults the owner may change: a request expires after 14 days (C1); at most 3 pending requests per student (C2).
- The teacher data stays the source of truth. The student server stores only requests and the teacher's decision (`accessory_requests`, schema v7, add-only); it never computes or changes points. Points are taken by a normal grant in the teacher app: `source:'points'`, the cost frozen at confirmation, the same grants table and the same collection account as personal animals (ADR-033). Free grants use `source:'teacher'`.
- Rules are pure functions shared by both sides (`src/core/accessory-requests.js`). A request is accepted when the item is a known accessory, not owned, not already held, fewer than 3 are pending and `balance − held ≥ price`. "Held" = own pending requests plus requests the teacher approved after the last publish (the projection has not yet subtracted them). Price comes from the published projection, never from the student.
- One-tap confirm order: (1) check balance and ownership with the newest local data; (2) conditional approve on the server — only while the request is still pending, otherwise 409 and nothing is written; (3) write the grant in one IndexedDB transaction that re-reads the data, storing `requestId`. If step 3 never happens (tab closed, crash), the next open reconciles: an approved request with no grant carrying its id is written once. A retried approve returns 200 `replay`.
- Conflicts: already owned or item removed → auto-reject without charge; price changed → the lower of the request price and the current price; balance too low at confirm → the teacher rejects or gives it free; the student cancelled or the request expired → 409, nothing written. Reject reasons come from a menu (餘額不足 / 已擁有 / 老師另有安排 / 其他).
- Revoke (mistaken grant) reuses `revokeGrant`: a note is required, the record is kept and the points return. A re-activated grant keeps the old request id in `pastRequestIds`, so reconciliation never brings a revoked item back. After a revoke and a publish the student may request it again.
- Projection: optional per-student field `accessories: { costs, owned }`, returned to that student only. An older server refuses it with `students[N]`; the existing one-time resend without `personalCollection` now also drops `accessories` (rollout order unchanged: server first).
- Limits: 5 requests per minute and 30 per day per student (cancelled ones count), audit entries for request, cancel, approve and reject. Removing a student from the class cancels their pending requests; deleting the class or the student deletes them.
- Version: `TEACHER_APP_VERSION` v6.2.5; `MIN_COMPATIBLE_VERSION` stays v6.2.3. A v6.2.4 device keeps accessory grants and subtracts them from the collection account, but its publishes have no `accessories` field, so requests pause until a v6.2.5 device publishes again.
- Known limits: confirming needs a connection; two offline teacher devices can still spend the same points (batch D limit, the balance may go negative). Approved points stay held until the next publish, so the student may briefly see a lower number than the teacher.
- Rollback: revert the teacher app and the server independently. Schema v7 only adds a table; an older server refuses to open a v7 database (`SchemaTooNewError`), so restore the pre-upgrade backup when rolling the server back.

## ADR-036 — Student wardrobe: appearance and wearing owned accessories (2027-01-02, batch E4)
- New tab 「🧒 我的角色」 on the student page: hairstyle (4), skin (4), top (8), trousers (4), and one owned accessory per slot (head, face, hand, back, feet). 3D preview through the shared module (`src/art/avatar-viewer.js` on top of `avatar3d.js`, high tier, orbit only); without WebGL, or if the 3D code fails to load, a 2D colour card is shown and saving still works.
- Storage: server table `student_avatars` (schema v8), one row per class member: `appearance` and `equipped` JSON (≤ 400 chars each), `version`. The student writes it; the teacher app does not store or publish appearance (no IndexedDB, Sheets or backup change). Removing a member or deleting the class deletes the row.
- Ownership comes only from the teacher's projection (`accessories.owned`). On every read, equipped items the student no longer owns are dropped (a revoke takes effect at the next publish without a write); a save with an unowned or wrong-slot item is refused (400 `invalid_avatar`).
- Concurrency: the client sends the version it loaded; a different version → 409 `stale` with `currentVersion` (two open tabs cannot silently overwrite each other). 20 saves per minute per member; audit `avatar.save`.
- Student-server CSP for **pages** (not API responses) adds `'wasm-unsafe-eval'` (meshopt decoder is WebAssembly) and `blob:` in img-src/connect-src (GLTFLoader textures). `'unsafe-eval'` and `'unsafe-inline'` stay forbidden. Static allow-list adds `/src/vendor/three|meshoptimizer/*.js`, `/assets/3d/*.glb|png` and `/assets/3d/manifest.json` only.
- Rollback: revert the server and student page together. Schema v8 only adds a table; an older server refuses a v8 database (`SchemaTooNewError`), so restore the pre-upgrade backup when rolling back.

## ADR-037 — Group garden: groupmates as 3D characters, seat numbers only (2027-01-02, batch E5)
- 「🐾 小組園區」 now has a transparent 3D layer over the existing 2D scene (`src/art/avatar-scene.js`): every groupmate walks on the ground in their saved look, their feet-slot companion (腳邊夥伴) moves with them, and a label above the head shows **only the seat number** (D4). The layer ignores pointer events, so the animals stay clickable, and it is `aria-hidden`; a text line below the scene lists the seats (「小組同學：1號（你）、2號…」). Without WebGL, or if loading fails, only that line is shown.
- Data: `GET /api/student/zoo` gains `members: [{ seat, me, appearance, equipped }]`. The plan put `members` in the teacher's group projection; the server builds it at read time instead, from `student_projections.group_id` and `student_avatars`, because appearance lives only on the server (ADR-036). So there is no teacher-app, projection-format or schema change, and no rollout order. No names, student ids or member ids are returned; equipped items are filtered by each member's current `accessories.owned`. Students with no account or no saved look appear in the default look. At most 12 members (the requester is always kept).
- Quality: `initialTier({ scene: 'group' })` — "standard" on tablets and phones (LOD1, blob shadow, 30 Hz, DPR 1), "high" LOD on desktops; the governor steps down on slow frames by lowering animation rate, walking count and DPR, without reloading models. Rendering stops while the page is hidden and the WebGL context is released when the tab changes.
- Rollback: revert server and student page; no schema change (still v8). An older server simply returns no `members` and the page shows the 2D scene only.

## ADR-038 — Whole-class scene on the teacher's big screen and on student tablets, four quality tiers (2027-01-02, batch E6)
- One shared module `src/art/class-scene.js` (with the frame `src/art/class-scene-panel.js` and `src/art/class-scene.css`) draws the whole class (up to 40) walking on a plaza. Labels show **only seat numbers** (D4); tapping a character reports 「你點了 N號（第 G 組）」. A text line always lists every seat, and it is the only view without WebGL.
  - Teacher: 「學生系統 → 🏫 全班角色場景（大螢幕）」 opens a full-screen overlay (Esc or 「關閉」 leaves and releases WebGL). Starts at "high".
  - Student: 「小組園區 → 🏫 看全班」. Tablets start at "standard", desktops at "high". On screens narrower than 640 px only the student's own group and the tapped classmate are labelled (30 labels overlap there).
- Quality (plan section 7): the four tiers of `TIERS`; new pure `planScene` on top of `planCrowd` adds the 0.5 m distance buffer against LOD flicker, puts the student's own group first, and turns far classmates into **billboards** in "lite" (each rendered once from LOD2 into a 128 px texture, no skeleton). Automatic step-down/up uses the existing governor; buttons 自動／高／標準／流暢／精簡 force a tier. Characters outside the camera are not drawn or animated; rendering stops while the page is hidden; with nobody walking (reduced motion) it drops to 15 FPS. A tier change rebuilds only the characters whose plan changed (the GLB cache keeps it quick).
- Data: `GET /api/student/class-avatars` → `{ published, myGroup, members: [{ seat, group, me, appearance, equipped }] }`; `GET /api/teacher/classes/:classKey/avatars` → the same list without `me`, own classes only, read-only (no teacher write route). Both reuse the E5 builder: no names, student ids or member ids, equipped items filtered by each student's current `accessories.owned`. No schema, projection or teacher-data change.
- Not done in this batch (recorded for the next one): the teacher setting `avatar.classScene` that would force a tier on every student tablet (needs a new projection or server field); 2D thumbnails before 3D arrives; long HTTP cache headers for `assets/3d`. The plan 7.3 acceptance on real tablets (FPS, 10 minutes, memory, battery, first load) is **not verified** and must pass before this ships.
- Rollback: revert server and both pages; no schema change (still v8). The student page is served by the same server, so it always matches. If the teacher page (GitHub Pages) is newer than the server, the teacher route returns 404 and the button only shows an error message; nothing else changes.

## ADR-039 — Class-scene follow-ups: teacher-fixed tablet quality (schema v9), 2D before 3D, long cache for 3D files (2027-01-02, after batch E6)
Completes the three items ADR-038 left open.
- **Teacher fixes the quality on student tablets.** New table `class_scene_settings` (schema **v9**, add-only): `student_tier` ∈ `auto | standard | smooth | lite | off` (no `high` on tablets). Teacher routes `GET|PUT /api/teacher/classes/:classKey/scene-settings` (own class only, enum-checked, audit `scene.settings`); selector 「學生平板的全班場景」 in the student-system dialog. `GET /api/student/class-avatars` returns `studentTier` and `enabled`; a fixed tier hides the student's tier buttons (status 「（老師設定）」), `off` returns no members and the page says 「老師目前關閉了全班場景。」. The teacher's own big screen is not affected. Stored on the server, not in teacher data, so there is no IndexedDB, Sheets, backup or projection change and no publish is needed; a class delete removes the row. If the server is older, the selector is disabled with 「學生端主機尚未更新」.
- **2D before 3D.** The scene frame first shows a 2D card per classmate (skin, top and trousers colours from the catalog, seat number) — no download needed (about 10 ms in the test). The 3D scene is built in a hidden layer and replaces the cards when ready; without WebGL the cards stay (they replace the plain seat list as the fallback view).
- **Long cache for 3D files.** `assets/3d/versions.json` (written by `node scripts/asset-versions.mjs`, checked by a unit test) holds the first 12 hex digits of each `.glb`/`.png` SHA-256. The loader adds `?v=<hash>`; the student server answers `Cache-Control: public, max-age=31536000, immutable` **only** when `v` equals the file's own hash, and `no-cache` with an `ETag` (304 on `If-None-Match`) for everything else, including `manifest.json`, `versions.json`, pages and scripts. A changed model gets a new hash, so no device keeps an old file. GitHub Pages (teacher app) cannot set headers; the versioned URLs still work there.
- Rollback: an older server refuses a v9 database (`SchemaTooNewError`), so restore the pre-upgrade backup when rolling back. The v8 → v9 step only adds a table; E4 (v7 → v8) and this step can be deployed together with one backup.
