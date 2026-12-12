# Progress

## Phase 5 - Referral Partner

Partner referrals enter the existing Operations intake queue. Partner accounts use shared MFA and organization-scoped access. The [Phase 5 report](phase-5-report.md) maps the implementation and verification to the master plan.

Open business decision for go-live. Confirm the referral points award policy. The local release credits 50 non-monetary points on first care activation and uses the four thresholds specified by the master plan.

## Phase 4 - Patient and Family

The Family portal uses the existing episode, staffing, agreement, retainer and invoice records. Its acceptance gate covers household-scoped reads and writes across schedules, signing, billing, cap responses and messages. [Phase 4 plan](phase-4-plan.md) · [Phase 4 report](phase-4-report.md)

## Phase 3 - Admin and Management

The [Phase 3 plan](phase-3-plan.md) and [implementation report](phase-3-report.md) cover the shared Admin dashboard, Monday reconciliation, NTE monitoring, config approvals, reports and staff administration. The [combined Phase 1 and 2 report](implementation-report.md) records the foundation and Operations release.

The [Phases 1–3 release checklist](phases-1-3-checklist.md) maps the combined acceptance gates and the cross-phase regression cases to their tests.

## M0 – Repo foundation (done, 2026-11-27)

### What was built

- **Monorepo**: pnpm workspaces + Turborepo.
  - `apps/web`: Next.js 16 App Router. Portal routes `/nurse`, `/ops`, `/admin`, `/family`,
    `/partner`, each with its own `layout.tsx` and a placeholder page; the home page links to all
    five.
  - `packages/domain`: the go-live gate rule (`src/go-live-gate.ts`) with 22 Vitest tests.
  - `packages/db`, `packages/integrations`: empty placeholders with boundary comments. **No
    schema** (M1).
  - `packages/ui`: a `PortalPlaceholder` component used by the portal pages.
- **Tooling**
  - ESLint 10 flat config (`eslint.config.mjs`): typescript-eslint, Next core-web-vitals,
    react-hooks, prettier.
  - Prettier, a strict shared `tsconfig.base.json`, and Vitest in each package.
  - Playwright config plus a smoke test (`apps/web/e2e/portals.e2e.ts`), not yet run (see open
    questions).
- **CI**: `.github/workflows/ci.yml` runs install (frozen lockfile, `--ignore-scripts`), then
  lint, typecheck and test. Actions are pinned to commit SHAs, permissions are read-only, and
  telemetry is off.
- **Local services**: `docker-compose.yml` for Postgres 18.7, MinIO and Mailpit 1.33.1. Ports
  bind to 127.0.0.1 and passwords are required from `.env`. Not run yet (Docker not installed).
- **`.env.example`** with `ALLOW_REAL_PHI=false`, database, S3 and SMTP settings.
- **Go-live gate (stub)**: `apps/web/next.config.ts` calls `assertPhiStartupGate()`, so `next dev`,
  `next build` and `next start` exit with code 1 when `ALLOW_REAL_PHI=true`. This was verified by
  hand, with the flag set both as an environment variable and in `apps/web/.env`.
  - Only the exact values `true` and `false` are accepted; any other value, such as `1` or
    `yes`, also refuses to start.
  - The gate board is hard-wired to "nothing green" until the GoLiveGate table exists.
- **CLAUDE.md**: condensed architecture, domain model, permissions, privacy rules and the six
  rules for Claude Code.

### Supply-chain controls

- Every dependency is pinned to an exact version through the `catalog:` in `pnpm-workspace.yaml`.
- `minimumReleaseAge: 20160` (14 days) applies to transitive dependencies too.
- All 210 installed package versions were checked against the npm registry: none was published
  within 14 days of install time (2026-11-27 13:48 UTC).
- **No installed package has a `preinstall`, `install` or `postinstall` script, or a native gyp
  build**, so no install-script approvals are needed. Native binaries (Next SWC, sharp, turbo,
  rolldown) come as prebuilt platform packages.
- Images: Postgres and Mailpit are pinned to specific versions. MinIO is pinned but unverified
  (see open question 1).

### Verification

`pnpm lint` (ESLint on 23 files, then Prettier), `pnpm typecheck` (5 packages) and `pnpm test` (22
tests) all pass. `next build` with `ALLOW_REAL_PHI=false` succeeds.

### M0 follow-ups (owner answers, 2026-11-27)

- **Node 24 LTS** for production and CI: added `.nvmrc` (`24`), set root `engines.node` to
  `^24.0.0`, and CI now reads the version from `.nvmrc`. Local machines on newer Node get a pnpm
  "Unsupported engine" warning but still install; CI enforces 24.
- **Playwright** Chromium is installed locally. The e2e smoke suite (`pnpm test:e2e`) passes 12/12
  on desktop Chromium and the mobile Pixel 7 profile.
- Next 16.4's `next dev` writes an `apps/web/AGENTS.md`. Set `agentRules: false` in
  `next.config.ts` so the repo's only agent guidance is `CLAUDE.md`; its one useful pointer (Next's
  version-matched docs in `node_modules/next/dist/docs/`) was added to `CLAUDE.md`.
- Resolved: TypeScript 6.0.3 accepted; portals stay as URL paths with one layout each; Tailwind and
  shadcn/ui will be added in M2; branch renamed to `main`; Turbo telemetry disabled locally.

## Must-fix

- **[M2] PHI gate must run before the server listens.** Today `assertPhiStartupGate` runs when
  Next loads `next.config.ts`, which happens after the server prints "Ready". With
  `ALLOW_REAL_PHI=true` the server is up for about 300 ms before exiting with code 1. In M2, when
  the gate board is backed by the database, move the check to a guard that runs before Next
  starts listening, and add a test proving no request is served when the gate refuses.

## M1 – Full schema and seed (database parts unverified, 2026-11-27)

Downloads (Docker, the Prisma engine) are deferred until the end by the owner's decision, and
no Prisma CLI command has been run. Everything below is written and unit-tested but has **not**
touched a database.

### Built (commit "M1 (part 1): schema and seed, unverified")

- `packages/domain`
  - `ids.ts`: format, parse and validate `EOC-YYYY-####` and `REF-YYYY-####`. The sequence is
    padded to at least 4 digits and is not capped (`EOC-2027-10000`); non-canonical forms such
    as `EOC-2026-00001` are rejected.
  - `time.ts`: calendar helpers in an explicit IANA zone. The ID year is the year in the
    business time zone: 23:30 PKT on 31 December keeps that year, and 00:30 PKT on 1 January is
    the new year even though UTC is still 31 December.
  - `settings.ts`: typed SystemSetting keys, defaults and validation. The business time zone
    defaults to `Asia/Karachi`, and runtime code reads it from the SystemSetting table
    (`readSystemSettings` in `packages/db`). A missing or invalid setting fails loudly; there is
    no silent default.
  - `privacy/clinical-keywords.ts`: the clinical keyword list and identifier matcher.
- `packages/db/prisma/schema.prisma`: 55 models covering every entity in the plan's domain
  model, plus Zone, ChecklistTemplate, SystemSetting and IdSequence.
- `packages/db/prisma/migrations/20261127000100_integrity_guards`: hand-written SQL.
  - Append-only triggers on LedgerEntry, PointsLedger and AuditLog.
  - The legal-hold delete block on Episode.
  - CHECK constraints: uncapped ID formats, 8–16 h shifts, alert thresholds 60/30/14, upload
    limits, one author per channel message, Mon–Sun periods, non-negative money.
  - A partial unique index allowing one current assignment per shift.
- `packages/db/src`
  - ID allocator: one atomic upsert per prefix and year, taking the time zone read from
    settings.
  - Settings reader, and the Prisma client factory.
  - Schema privacy test (no clinical model, field, enum or enum-value names).
  - Schema coverage test (every plan entity and Phase 1 key field).
- `packages/db/prisma/seed.ts`: inserts SystemSetting defaults first and reads the time zone back
  from the table; nothing in the seed hard-codes it.
- `packages/db` typecheck temporarily uses `tsconfig.nogen.json`, which skips the three files
  that import the generated client: `src/client.ts`, `src/index.ts` and `prisma/seed.ts`.

### Still needs the database (and the deferred downloads)

1. **Schema validation**: `prisma format` and `prisma validate` on `schema.prisma`.
2. **Client generation**: `prisma generate`, then switch the db `typecheck` script back to
   `tsconfig.json`, delete `tsconfig.nogen.json`, and typecheck `client.ts`, `index.ts` and
   `seed.ts`.
3. **Migrations**: create `20261127000000_init` from the schema, then apply it and
   `20261127000100_integrity_guards` to Postgres.
4. **Seed run**: `prisma db seed` on the migrated database.
5. **DB tests**: integration tests against Postgres.
   - The ID allocator: concurrency, plus a year rollover in Asia/Karachi.
   - Append-only triggers, the legal-hold delete block, the shift-length and other CHECK
     constraints, and the one-current-assignment index.
   - Settings read-back after seeding.

### Built without a database (Step 2, pure TypeScript, unit-tested)

Each part was committed separately after lint, typecheck and unit tests passed. The tests are
named with the plan's requirement and rule IDs.

- **(a) Policy**, `packages/domain/src/policy`, commit 2a.
  - `can()` / `authorize(actor, action, resource)` check role and scope, and deny by default.
  - One test per cell of the "Roles, portals and permissions" table, for all seven columns plus
    Billing and Auditor.
  - Scope tests: assigned coordinator; own nurse, household and partner.
  - Ops Exec reconciliation delegation and Clinical Exec dual approval.
  - Multi-role staff and a staff user with no roles.
  - The domain enum lists have a drift test against `schema.prisma`.
- **(b) Business rules BR-1 to BR-15**, `packages/domain/src/rules`, commit 2b.
  - BR-1, BR-2, BR-5: nurse stage gates (nurse stage machine).
  - BR-3, BR-14: credential ageing and the 60/30/14-day alerts, computed in the business time
    zone. This includes a day-by-day time-travel test.
  - BR-4: Bench Hold impact.
  - BR-6: shift length.
  - BR-7, BR-8: haversine geofence (150 m default), clock-in window, and clock-out checklist and
    handover.
  - BR-9, BR-10, BR-11: variance goes to Exception, the three-step approval chain (which uses the
    policy module), and the documentation hold.
  - BR-12: payout hold reasons with plain-language messages.
  - BR-13: fatigue warnings.
  - BR-15: channel access.
  - Mutation checks confirmed the tests catch a broken tolerance and a weakened re-credentialing
    rule.
- **(c) State machines**, `packages/domain/src/state-machines`, commit 2c.
  - Explicit transition tables for episode, timesheet, payout and nurse.
  - Tests pin the exact transition list, and every unlisted (state, event) pair is refused.
  - Gates: episode Contracted → Active (signed agreement, verified payment method, funded
    retainer from the ledger balance); payout Ready blocked while any hold reason remains.
- **(d) Nurse read models**, `packages/domain/src/read-models/nurse.ts`, commit 2d.
  - Whitelisted serializers for profile, credentials, shift summary and detail, timesheets,
    payouts and channel messages.
  - The test pads every input with clinical and sensitive fields and fails if any of their values
    or any clinical key name reaches the output. It also pins the exact key paths of each DTO.
  - A mutation check (serializer spreading the input row) is caught by all three guards.
- **(e) Integrations**, `packages/integrations`, commit 2e.
  - Interfaces and in-memory fakes for e-signature, the clinical record system, the payout rail,
    SMS/email, file storage and background checks. No SDKs and no new dependencies.
  - The clinical record system returns only booleans and timestamps (`toFlag` strips vendor
    data).
  - Messaging goes through `ConsentGuardedMessenger`.
  - Signed URLs are capped at 15 minutes, and payout submissions are idempotent.
  - Fakes take an injectable clock and use deterministic IDs.
- **Tooling fix:** Turbo's `test` task now depends on its workspace dependencies' tests. Before
  this, a change in `packages/domain` could replay cached db and integrations test results
  locally; CI was unaffected. An uncached run (`turbo run test typecheck --force`) passed
  before the fix.

Unit tests: 465 domain, 105 db, 16 integrations, 586 in total. Lint, typecheck and Playwright are
unchanged and green.

### Still needs downloads

- **Docker:** the Postgres, MinIO and Mailpit images. Verifying the MinIO tag also needs Docker.
- **Prisma Schema Engine binary:** for `prisma format`, `validate`, `generate` and `migrate`.
- Then do items 1 to 5 above.
- Database-backed checks still to add:
  - The nurse DTOs mapped from real Prisma rows.
  - The ID allocator's concurrency.
  - The integrity-guard triggers.

## Open questions

1. **Country.** Does CareBridge operate in Pakistan or the US? This affects currency (PKR vs
   USD), postal codes vs ZIP, the privacy law, and nurse credential types. Nothing has been
   changed yet; the seed still uses US-style ZIPs, US holidays and NY-style fictional addresses.
2. **MinIO image.** Left marked unverified in `docker-compose.yml` until downloads are allowed.
3. **TypeScript 7.** Revisit once typescript-eslint supports it.
4. **Assumptions made in M1 (please confirm):**
   - `serviceLine` is free text for now.
   - Lead statuses are NEW / IN_PROGRESS / CONVERTED / CLOSED_LOST.
   - Referral milestones are SUBMITTED, CONTACTED, ASSESSMENT_SCHEDULED, QUOTED, CONTRACTED,
     CARE_STARTED, CLOSED_NOT_ADMITTED.
   - Surcharge tags are HOLIDAY and RUSH.
   - The payment-method-verified flag sits on FamilyPayerContact.
   - Rate lines are JSON until Phase 2 designs them.
   - One Credential row per nurse per type; history is kept in documents and alerts.
   - Auth columns (password hash, MFA timestamp) are included now so M2 adds no tables.
5. **Generated Prisma client in CI.** `typecheck` will need `prisma generate`, which downloads the
   engine binary in CI too, unless it's cached or `PRISMA_SCHEMA_ENGINE_BINARY` points to a
   vetted copy.
6. **Permission-table interpretations still open (please confirm):**
   - Care Coordinator final sign-off is allowed on any timesheet. Should it be limited to assigned
     episodes?
   - The Care Coordinator cannot view nurse stage/status (row "Force Bench Hold / Inactive");
     bench eligibility is enforced by the domain when assigning.
   - Billing payout runs: Billing prepares; Clinical Exec and Ops Exec both prepare and release.
     Which executive(s) should release?
   - Auditor reads everything operational EXCEPT assessment recordings (CE/OE only in the table).
     Should the Auditor see those too?
   - Only the Auditor can read the audit log. Should executives read it too?
7. **Rule interpretations still open (please confirm):**
   - Applied → Credentialing needs documents for all four credentials.
   - BR-3 auto-hold applies to Bench Approved nurses only. The credential-impact Task is created
     only when a nurse is moved to hold.
   - A credential is Expiring within 60 days and Expired on its expiry date. If the nightly job
     misses days, every crossed threshold is recorded but only the most urgent alert is sent.
   - GPS accuracy is stored but not used in the geofence decision. A late clock-in is allowed
     until the shift ends.
   - The handover checklist item is required only on replacement-required shifts.
   - Variance must be strictly greater than 15 min to become an Exception.
   - A Rejected approval is handled exactly like a Returned one.
   - Payouts: Failed → Ready retry is allowed, and Ready → Held when a new hold reason appears.
   - Episodes close only from Active or Paused; is there a pre-contract cancellation path? Gates
     for the other forward moves are left to Phase 2.
   - Fatigue: a shift counts on the date it starts, and a "16 h day" is a shift of 16 h or more.
   - Background-check outcomes are CLEAR / CONSIDER / CANCELLED (vendor-dependent).
   - An executive hold can be forced on a nurse mid-onboarding; lifting it still requires BR-2 (both
     agreements and four credentials), so it cannot shortcut onboarding.

## Owner decisions (2026-11-27), implemented in commit "Domain: open-question decisions"

1. **Country (Pakistan vs US):** still open; nothing changed.
2. **Billing:** reads invoices, retainers, ledgers and payouts. It can prepare payout runs, but not
   release them, approve reconciliation or edit rates. **Auditor:** read-only on all operational
   data plus the audit log; no writes. Both are columns in the policy and its tests.
3. **Dual approval:** a money-affecting rate/band/calendar change needs two DIFFERENT executives,
   one proposing and the other approving.
   - Applies whichever executive proposes.
   - Enforced by the policy (`config.approve` refuses the proposer) and by a database CHECK on
     the new `ConfigChangeRequest` table.
4. **Returned timesheets:** when any approver returns (or rejects) a timesheet, all earlier
   approvals are cleared (`TimesheetApproval.clearedAt`), the timesheet is unlocked, and the
   nurse can edit it. Resubmission restarts the chain.
   - `Timesheet.exceptionReason` distinguishes VARIANCE from RETURNED.
   - The Care Coordinator can accept only a variance exception.
5. **Bench Hold:** `NurseProfile.benchHoldSource` records where a hold came from.
   - A credential-expiry hold needs full re-credentialing (BR-5).
   - An executive hold is lifted by an executive with a recorded reason. The executive chooses
     which credentials (if any) must be re-verified first; the lift stays pending until they are.
6. **Inactive:** an executive can reactivate (Inactive → Credentialing, `reactivatedAt`). Only
   credential verifications and agreement signatures after reactivation count, so all four are
   re-verified and both agreements re-signed.

Resolved: business time zone is `Asia/Karachi` (stored in SystemSetting); intensity
`SCHEDULED_HOURS` / `ROUND_THE_CLOCK` confirmed; IDs are uncapped.

## Phase 1 run (2026-11-28)

### Packages added in this run

| Package | Version | Licence | Why                                          | Install scripts |
| ------- | ------- | ------- | -------------------------------------------- | --------------- |
| zod     | 4.6.7   | MIT     | Shared input schemas (approved by the owner) | none            |

### Stage 1: repositories, services, API (in-memory, no database)

- **New package `packages/app`** (`@carebridge/app`): repository interfaces for every Phase 1
  aggregate (`src/repositories.ts`), in-memory implementations (`src/memory/store.ts`), the
  application services (`src/services/*`) and the in-memory development seed. The plan lists four
  packages; this fifth one holds the layer between the pure rules and the web app so that the
  Prisma repositories (Stage 6) can implement the same interfaces. Logged as a structure note.
  - The in-memory store enforces what the database will: unique keys, one current assignment per
    shift, the 8-16 h CHECK, an append-only audit log, and atomic transactions (snapshot and
    rollback, serialized; nested calls join the outer transaction).
  - Every service write runs in a transaction with its audit entry. A test harness proxies the
    repositories and fails any service call that writes without auditing.
- **Shared Zod schemas** in `packages/domain/src/schemas` (`@carebridge/domain/schemas`). Every
  object schema is strict: unknown keys (e.g. a smuggled `diagnosis`) are rejected.
- **New domain rules**: free-text clinical keyword matching, pay calculation, Mon-Sun pay
  periods, relief-shift selection (N-4.4), timesheet split = clocked minutes (N-5.1).
- **New settings** (SystemSetting): `money.currency` (default UNSET, flagged; payout release
  refuses until it is set), `address.postalCodePattern` (default 5 digits), surcharge
  multipliers (default 100 % = no uplift), and the auth lockout/session tunables.
- **New policy actions** for the minimal staff surface (tested per role): credential
  verification, variance review, geolocation-exception review, tasks, staff channel, fake-vendor
  controls, setting a contractor's hourly rate.
- **Schema**: `CredentialDocument` gained `issuedOn`, `expiresOn`, `reviewedAt` (a renewal keeps
  the verified credential valid until staff review the new document) and a dates CHECK.
- **API**: `/api/nurse/*` (19 handlers) and `/api/staff/*` (22 handlers), Zod-validated, answering
  whitelisted DTOs; errors map to 400/401/403/404/409/422. Another nurse's records answer 404 so
  nothing can be enumerated.
- **Fake e-signature** signs on an in-app page (`/dev/fake-esign/:id`), which then runs the same
  sync a vendor callback would.
- **PHI must-fix closed**: `apps/web/scripts/serve.ts` reads the same `.env` files Next would and
  evaluates the Go-Live Gate before starting Next, so with `ALLOW_REAL_PHI=true` nothing listens.
  `dev`, `build`, `start` and the Playwright web server use it; `next.config.ts` keeps its check as
  a second line of defence. `serve.test.ts` proves the port never opens.
- Stage 1 used a development-only fake session cookie; Stage 2 replaces it with real auth.

### Stage 2: real auth (M2), in-memory

- **No new packages.** Passwords use scrypt (N=2^17, r=8, p=1) and TOTP uses HMAC-SHA1, both from
  `node:crypto`; MFA secrets are AES-256-GCM encrypted at rest. TOTP is checked against the RFC
  6238 test vectors.
- **Auth.js swapped for a small in-house module** (`packages/app/src/auth`). Auth.js v5 is still a
  beta and its credentials provider does not support database sessions with a second factor;
  the plan allows swaps with a note. Logged as an open question.
- **Separate staff and portal accounts and sessions**: `StaffSession` / `PortalSession` tables,
  cookies `cb_staff` / `cb_nurse` (httpOnly, SameSite=Lax, Secure in production or over https),
  opaque 256-bit tokens stored only as SHA-256. A staff token is never a nurse session.
- **MFA is mandatory**: a correct password yields only a 10-minute pending session; the TOTP code
  (enrolled on first sign-in) replaces it with a NEW full session (no fixation). Codes cannot be
  replayed.
- **Lockout and rate limits**: 5 failed attempts (password or code) lock the account for 15
  minutes (SystemSetting `auth.*`); 30 attempts per IP and 10 per email per 15 minutes. Failed
  attempts are committed before the error is returned (a bug the tests caught: the rollback was
  erasing the failure counter). Unknown emails and wrong passwords get the same answer and the
  same work.
- **Sessions**: 30 minutes idle, 12 hours absolute (SystemSetting).
- **Sign-up** (`/api/auth/sign-up`) creates the account, the Applied nurse and four empty
  credentials, and emails a verification link; signing in waits for verification. An already
  registered email gets the same answer and nothing is created.
- **Email change** (N-1.3) is held as `pendingEmail` until the emailed link is used; verifying a
  change revokes the account's other sessions.
- **Writes from another origin** answer 403 (on top of SameSite).
- **The dev fake session is gone.** Test mode (`CAREBRIDGE_TEST_MODE=1`, refused in production and
  with real PHI) adds `/api/test/session`, `/api/test/outbox` and `/api/test/settings` for
  automated tests only; outside test mode they answer 404.
- **Development seed credentials** (fictional data only): every seeded account uses the password
  and TOTP secret in `apps/web/server/dev-credentials.ts`.
- **Schema**: auth columns on `StaffUser` / `PortalAccount`, consent flags on `PortalAccount`, and
  the `StaffSession`, `PortalSession` and `EmailVerificationToken` tables.
- **Authorization tests on every endpoint** (`apps/web/api-tests/authorization.test.ts`): the
  route table is checked against the files on disk; nurse B gets 404 (and none of nurse A's ids,
  names, email or address) on every endpoint that targets nurse A's records; own-scope endpoints
  return only B's data; every nurse endpoint refuses anonymous and staff sessions and every staff
  endpoint refuses anonymous and nurse sessions.

### Stage 3: screens

- **Tailwind v4 + shadcn/ui-style components.** shadcn/ui is a copy-the-source pattern; the
  components (Button, Card, Badge, Alert, Field, Input, Select, Textarea, Checkbox, ...) are
  written in `packages/ui` with Tailwind and native elements, without Radix or the shadcn CLI, so
  no further packages were needed.
- **Design tokens** in `apps/web/app/globals.css`: light by default, dark following the system
  or a manual choice (Theme toggle, stored on the device only), AA contrast, visible focus rings,
  44 px targets, reduced-motion respected, skip link.
- **12 nurse screens** (`apps/web/app/nurse`), mobile-first, checked at 380 px with no horizontal
  scroll: sign-in + MFA (and applicant sign-up, email confirmation), onboarding checklist with
  signing buttons, home (today's shift, clock button, alerts), schedule (list and month
  calendar), shift detail (address with map link, instructions, checklist, handover status),
  clock in/out (location permission, refusal reasons, exception request), episode channel
  (clinical-keyword soft warning with "Post anyway"), credentials and documents (plus tax
  forms), timesheets list and detail, payments and remittance download, profile and
  availability, Hold/Inactive status page. Forms validate with the shared Zod schemas first.
- **Installable PWA**: web manifest (scope `/nurse/`), generated icons
  (`scripts/make-icons.ts`), and a service worker that caches only static build assets and an
  offline page. Pages and `/api` responses (addresses, pay) are never cached on the device.
- **Staff screens** (`/admin`, `/ops`): staff sign-in; nurse stages and credential verification
  (verify/reject, tax forms, hourly rate, force Bench Hold / Inactive, lift with
  re-verification, reactivate); create and assign shifts with the BR-13 fatigue warning; the
  three-step timesheet approval queue (each role sees only its own step); variance acceptance;
  geolocation-exception review; the fake documentation-complete toggle; payout runs (prepare,
  release, fake rail settlement) with the currency-unset warning; tasks; audit log (Auditor).
- Times are always shown in the episode or business time zone, never the browser's.

### Stage 4: background jobs and documents

- **`JobScheduler` interface** (`packages/app/src/jobs/scheduler.ts`) with an in-memory
  implementation (process timers). pg-boss comes in Stage 6 behind the same interface; `toCron`
  already maps each schedule to a cron expression.
- **Schedules are in the business time zone** read from SystemSetting (tested across a DST
  change). Each run is a SYSTEM principal named after the job, never overlaps itself, records its
  outcome and is audited (`job.run`). `runNow` takes an explicit "now" for time travel.
- **Jobs**
  - `credential-expiry`, daily 00:15: status ageing, 60/30/14-day alerts once per credential per
    threshold (in the portal always, by email only with consent), automatic Bench Hold on expiry,
    release of future assignments, credential-impact and re-staffing Tasks (BR-3, BR-4, BR-14).
  - `payout-run`, Mondays 06:00: prepares the payout run for the Monday to Sunday week that just
    ended. Releasing money stays an executive action.
  - `payout-rail-sync` and `documentation-sync`, every 15 minutes: settlement results (Paid +
    remittance PDF) and documentation-complete flags (BR-11).
- Timers start from `apps/web/instrumentation.ts` (once per server, before requests), except in
  test mode where the e2e suite runs jobs explicitly through `/api/test/jobs/:name/run`
  (time-travelled, optionally limited to given nurses so other tests are not disturbed).
- **Admin Jobs page** (`/admin/jobs`): schedules, next runs, recent outcomes and "Run now"
  (Clinical Exec / Ops Exec, new policy action `job.run`).
- **Remittance PDF**: generated when the rail reports a payout Paid (pure-TypeScript PDF writer,
  no dependency), stored in private file storage, downloadable only by the nurse it belongs to
  (`/api/nurse/payouts/:id/remittance.pdf`, audited).

### Stage 5: proof

- **Playwright**: 24 tests, each run on desktop Chrome and Pixel 7 (48 runs), all passing, twice
  in a row with no flaky results. Every acceptance criterion has its own test named `AC-1` to
  `AC-9`, driven through the screens where the criterion is about a person (sign-up, uploads,
  verification, signing, assignment, clock, approvals, payouts). Requirement tests cover the
  channel warning (N-3.4/N-3.5), profile and email re-verification (N-1.2 to N-1.4), the calendar
  (N-3.1), keyboard-only sign-in, 380 px layout, dark mode and PWA installability.
- Every test builds its own nurses through the real endpoints, so the two viewports run in
  parallel without sharing state. Time travel uses the test-mode clock header (signed-in work
  only; sessions always use the real clock) and the test job runner.
- **Bugs the suite caught and fixed in this stage**
  - The relief-shift rule picked any shift starting during the current one (for example another
    nurse's overlapping shift). It is now the shift whose start is closest to the current shift's
    end, within `clock.handoverWindowMin` (new SystemSetting, default 60 min).
  - The sign-in form reused the password input for the code step, so the typed password
    appeared in the "6-digit code" box. Each step now mounts its own inputs.
  - A submitted timesheet said "locked by an approver"; it now says it is waiting for approval.
- **Report**: `docs/phase-1-report.md` maps every N-x, BR-x and acceptance criterion to its code,
  its tests and its status.

## Open questions (Phase 1 run; 1 to 9 answered 2026-11-28, see the next section, except the country)

1. **Country** (Pakistan vs US) is still open. The currency setting is unset, so payouts cannot
   be released until it is set (tests use `XTS`, the ISO code reserved for testing). The postal
   code format defaults to 5 digits (valid for both).
2. **lightningcss (MPL-2.0)** comes with Tailwind v4. It was already installed through Vitest;
   is the licence acceptable?
3. **Auth.js was replaced** by a small in-house module on `node:crypto` (Auth.js v5 is still
   beta and does not support database sessions plus a second factor). OK to keep?
4. **New package `packages/app`** (repositories, services, auth, jobs) between the rules and the
   web app. OK?
5. **SMS as a second factor** (N-1.1 says "TOTP or SMS"): only TOTP is built. SMS codes are
   weaker and need an SMS vendor; add later?
6. **Session length**: 30 minutes idle, 12 hours absolute (SystemSetting). A nurse who does not
   use the app during a 12 h shift must sign in again (with a code) to clock out. Longer idle
   time for the nurse portal, or a trusted-device option?
7. **Who verifies credentials and tax forms?** Built as Clinical Exec and Ops Exec only. Should
   Care Coordinators or Medical Assistants verify too?
8. **Relief shift** = same episode, start closest to the shift's end, within 60 minutes (new
   setting). Correct?
9. **Role tier must match** the shift's tier exactly (an RN is not offered for an LPN shift).
   Correct?
10. **Timesheet split**: the nurse only splits the clocked minutes between clinical and
    non-clinical; the total cannot be changed (corrections go through a return or a variance
    review). Correct?
11. **Surcharges**: multipliers default to 100 % (no uplift) and, with several tags, the highest
    applies (not compounded). Values?
12. **Pay periods**: a timesheet belongs to the Monday-Sunday period of its shift's start date
    (business time zone). Nurses with no hourly rate are skipped and listed on the run.
    Releasing money stays a manual executive action; the Monday job only prepares. Correct?
13. **Transactional emails** (email verification, "you already have an account") go out
    without the alert-consent flag, because the person asked for them; credential alerts need
    consent. Correct?
14. **Geolocation exceptions** are reviewed only by the episode's Care Coordinator (executives
    cannot). Correct?
15. **Background checks**: the vendor adapter exists but is not called; the BACKGROUND
    credential is verified by staff from an uploaded document. Call the vendor in Phase 1?
16. **Past shifts**: the service address is shown only while the assignment is current; a
    completed shift shows the summary only. Correct?
17. **Credential-impact Tasks** are unowned (an ops queue); re-staffing Tasks go to the
    episode's coordinator. Who should own credential-impact Tasks?
18. **Fake vendor pages** (e-signature signing page, rail settlement, documentation flag) exist
    only while fakes are active; they disappear in Phase 6 with real vendors.

## Owner decisions (2026-11-28), implemented in commit "Phase 1: open-question decisions"

1. **Country / currency:** answered later the same day: PKR (see the next section).
2. **Licences, auth module, `packages/app`: accepted.**
   - `lightningcss` (MPL-2.0) is accepted for unmodified dependencies only. That rule is now in
     `CLAUDE.md`.
   - The in-house auth module stays. **Phase 6 go-live item: a security review of the auth module**
     (see "Phase 6 go-live items" below).
   - `packages/app` is documented in `CLAUDE.md` (stack table and package layout).
3. **Sessions**
   - **Staff portals:** 30 min idle and 12 h absolute, as before.
   - **Nurse portal:** 14 h idle (`auth.nurseSessionIdleMinutes` = 840). The maximum lifetime is
     `auth.nurseSessionAbsoluteHours` = 24 (confirmed by the owner, see the next section).
   - **Trusted device (nurse only, optional):** a "Remember this device for 30 days" checkbox on
     the code step (`auth.trustedDeviceDays` = 30).
     - New table `PortalTrustedDevice` (token stored as SHA-256) and an httpOnly cookie
       `cb_nurse_device`.
     - On that device the password is still required; only the code is skipped.
     - Listed on the profile screen with a "Forget" button (`GET /api/nurse/devices`,
       `POST /api/nurse/devices/:id/revoke`). Every add, use and revoke is audited.
     - Staff can never trust a device (the request is refused).
   - **Step-up MFA:** changing the email (`PATCH /api/nurse/me`) and changing the password (new
     `POST /api/auth/{nurse|staff}/password`) always need a fresh code, even on a trusted device.
     - A wrong code counts towards lockout and is audited, and codes cannot be replayed.
     - A password change also needs the current password. It ends every other session and every
       trusted device.
   - **Payout details** are not stored anywhere in Phase 1: there is no bank or payout-destination
     field, and the fake rail needs none. `verifyStepUp(..., 'payout.details.change')` is ready;
     whatever endpoint first stores payout details (Phase 6, real rail) must call it.
   - Cookie lifetimes now follow the server's session and device expiry instead of a fixed 12 h.
4. **SMS MFA:** TOTP only in Phase 1. Logged as a later item (below).
5. **Credential verification** by Clinical Exec and Ops Exec only: confirmed, unchanged.
6. **Relief shift:** `findReliefShift` now ignores shifts on any other episode, even if one is
   passed in. Test: `packages/domain/src/rules/geo-clock.test.ts`, "must be on the same episode".
7. **Role tier**
   - Domain rule `checkRoleTier` (`packages/domain/src/rules/shifts.ts`).
     - An exact match passes.
     - A HIGHER tier (RN > LPN > CNA) passes only with a non-blank reason.
     - A LOWER tier is always refused, with or without a reason.
   - Policy: new action `shift.assign.tierOverride`, Care Coordinator on assigned episodes only
     (tested per role).
   - The reason is stored on `ShiftAssignment.tierOverrideReason` and in the `shift.assigned`
     audit entry.
   - The assign screen offers higher-tier nurses after exact matches and asks for the reason.
   - Tests: `rules/role-tier.test.ts`, policy rows, and four service tests in
     `services/shifts.test.ts`.
8. **Development credentials**
   - `apps/web/server/dev-credentials.ts` throws when it is loaded with NODE_ENV other than
     development or test, or with `ALLOW_REAL_PHI=true`, so any app that loads it refuses to start.
   - `runtime.ts` imports it only outside production, so production never loads it.
   - Tests: `apps/web/server/dev-credentials.test.ts`. A production import throws, and the
     production runtime starts without it (seeded accounts have no password).
   - The Playwright runner sets `NODE_ENV=test` for itself and `development` for `next dev`.

Unit tests after this commit: 661 domain, 108 db, 16 integrations, 88 app, 34 web (907 in total).
Playwright: 50/50 on desktop Chromium and mobile.

- Fixed before commit: the profile form sent an empty `mfaCode`, so the email change stopped at a
  bare schema error instead of the server's "enter a code" step-up prompt. It now omits an empty
  code. The e2e locator for that field is scoped to "Contact details" because the new
  Change password form uses the same label.
- **Flaky under load:** in one full local run, AC-3, AC-4 and AC-5 missed 5 s assertion timeouts
  while `next dev` compiled routes. Fixed in the next commit by running e2e on a production build.

### Phase 6 go-live items

- Security review of the auth module (`packages/app/src/auth`: passwords, TOTP, sessions,
  trusted devices, step-up, lockout, rate limits).
- SMS as a second factor (N-1.1 "TOTP or SMS"), behind the SMS adapter, with consent.
- Step-up MFA on the first endpoint that stores nurse payout details (real payout rail).

## Owner decisions (2026-11-28, second batch), commit "Phase 1: currency PKR, session max, e2e on prod build"

1. **Currency: PKR.**
   - `money.currency` defaults to `PKR` in SystemSetting and stays configurable. Both seeds write
     it from the defaults. If an admin clears it, payout release refuses and staff screens warn,
     as before.
   - One formatter, `formatMoney` in `packages/domain/src/money.ts` (also `@carebridge/domain/money`),
     replaces the two copies in the web app and the payouts service. PKR shows as `Rs 12,500`, with
     paisa only when present (`Rs 12,500.50`). Other ISO codes show `USD 1,234.56`.
   - Tests: `XTS` replaced by the PKR default in the payout service, authorization and AC-6 tests;
     the "currency unset" path is now tested by clearing the setting. AC-6 checks the nurse's
     payments screen shows an `Rs` amount. `XTS` remains only in the formatter test, to prove other
     codes still work.
   - Time zone stays `Asia/Karachi`.
2. **Nurse session maximum: 24 h confirmed** (14 h idle, 30-day trusted device unchanged).
3. **E2E on a production build.**
   - Playwright now runs `next build` then `next start` (through `scripts/serve.ts`), so no page
     compiles during a test. Full suite: about 1.2 min, down from 3.6 min. CI retries stay at 2.
   - Next inlines `NODE_ENV=production` into every build, which would remove the test hooks and the
     development seed. So the e2e build is a separate one: `CAREBRIDGE_E2E_BUILD=1` with
     `NODE_ENV=test`, written to `apps/web/.next-e2e` (git-ignored). `next.config.ts` inlines the
     flag at build time; it is `''` in every other build, so that code is still removed there.
   - Checked: a normal production build contains neither the development password nor the TOTP
     secret; the e2e build does.
   - Decision 8 still holds at runtime: the dev credentials module throws unless the process
     NODE_ENV is development or test. The launcher refuses `CAREBRIDGE_E2E_BUILD=1` without
     `NODE_ENV=test`, for both build and start (new tests in `scripts/serve.test.ts`).
   - Test fixes the faster server exposed: N-3.1 counted calendar links before the calendar had
     rendered. AC-5 assumed its payout stayed Ready, but AC-6 (in parallel on the same server)
     releases whole pay periods; it now asserts "no holds, Ready or Paid" on the run response.
   - Three consecutive full runs: 50/50 each.
   - CI does not run Playwright yet (it never has); it runs lint, typecheck and unit tests.

### New open question

- **Seed geography and holidays.** With PKR decided, the fictional seed still uses US-style data:
  New York ZIPs (`10001`), region `NY`, NYC coordinates, `+1-555` phones and US federal holidays.
  Postal codes are 5 digits in both countries, so validation is unaffected. Shall I switch the seed
  to fictional Karachi addresses and Pakistan's public holidays? (Islamic holidays move each year
  and need the official dates for 2027.) Privacy law and nurse credential types (open question 1)
  also still assume nothing country-specific.

## Stage 6: Postgres and background jobs

Implementation resumed from the 2026-11-28 handoff at commit `3dbf15f`.

### Infrastructure and repositories

1. **Images**: `postgres:18.7-alpine` and `axllent/mailpit:v1.33.1` pulled. The MinIO tag does not
   exist on quay.io ("no such manifest"), so per the owner's rule it was replaced by **SeaweedFS
   4.53** (`chrislusf/seaweedfs:4.53@sha256:ccad23e1...`, published 2026-11-08, cosign `.sig` tags
   exist but were not verified locally because cosign is not installed). Compose service
   `objectstore`, S3 API on `127.0.0.1:9000`. Checked: signed PUT/DELETE work, anonymous GET → 403.
   `CLAUDE.md`, `.env.example` and `file-storage.ts` comment updated.
2. **Stack up**: `docker compose up -d --wait`, all three healthy. Root `.env` created (git-ignored,
   random local passwords).
3. **Prisma**: `allowBuilds` in `pnpm-workspace.yaml`: `@prisma/engines: true` (engine downloaded via
   `pnpm.cmd rebuild @prisma/engines`), `prisma: false` (its preinstall only checks versions).
   `prisma validate` OK, `prisma format` (whitespace only), `prisma generate` OK. db typecheck back
   on `tsconfig.json`; `tsconfig.nogen.json` deleted.
4. **Migrations**: `20261127000000_init` written with `prisma migrate diff --from-empty` (so it sorts
   before `..._integrity_guards`), plus `migration_lock.toml`. `prisma migrate deploy` applied both;
   drift check empty. `prisma db seed` ran OK on the dev database.
5. **pg-boss 12.38.2** installed (MIT, 2026-11-10, no scripts). New transitive packages all ≥14 days,
   no install scripts; licences MIT, Apache-2.0 (`@opentelemetry/api`, `temporal-spec`),
   MIT/CC0 (`type-fest`). `packages/app` now depends on `@carebridge/db` and `pg-boss`.
6. **Prisma repositories**: `packages/app/src/prisma/store.ts` (`PrismaStore`) implements every
   repository interface, mirroring `memory/store.ts`: exact record shapes, insertion order via
   monotonic UUIDv7 (`prisma/ids.ts`), app-clock timestamps, Conflict/NotFound error mapping,
   serialized transactions (in-process queue + `pg_advisory_xact_lock`).
7. **Shared seed and tables**: `src/tables.ts` (`DataTables`, async raw tables on both stores);
   seed moved to `src/seed.ts` (`seedDevelopmentData`, async) plus `applyDevelopmentSignIn` (gives
   dev passwords to `prisma db seed` accounts). `createInMemoryApp` is now async; new
   `createPostgresApp` (seeds an empty DB, or applies dev sign-in).
8. **Test databases**: `@carebridge/db/testing` (template `carebridge_test_template`, rebuilt on
   migration checksum change; per-test clones; refuses names other than `carebridge_test_*` /
   `carebridge_e2e`). Harness is async; `CAREBRIDGE_TEST_DB=postgres` selects Postgres.
   **App suite: 88/88 on memory and 88/88 on Postgres.**

### Web runtime and verification

- The web launcher reads the repo-root `.env`. Next initializes the app in instrumentation,
  using Postgres when `DATABASE_URL` is set. Development installs sign-in credentials only on
  the fictional seed accounts. Production skips development seeding and test hooks.
- pg-boss schedules the four Phase 1 jobs in the configured business time zone. Scheduled and
  manual runs use the same audited execution path. A PostgreSQL advisory lock serializes runs
  of the same job across workers.
- `pnpm.cmd test:db` runs the app and web API suites on isolated Postgres databases and checks
  the ID allocator, seeded settings, integrity guards and pg-boss worker. The browser suite
  also uses a disposable database and exercises all nine acceptance criteria.
- CI generates the Prisma client and runs lint, typecheck and the default tests. Adding a
  Postgres service for `test:db` and Playwright remains an open CI decision.

### Local testing

Use Node 24 and Docker Desktop. On a fresh checkout, copy `.env.example` to `.env`, then run
the following from the repo root in PowerShell. Keep an existing local `.env` when reusing the
current Docker volumes.

```powershell
pnpm.cmd install --frozen-lockfile --ignore-scripts
pnpm.cmd rebuild @prisma/engines
docker compose up -d --wait
pnpm.cmd --filter @carebridge/db generate
pnpm.cmd --filter @carebridge/db migrate:deploy
pnpm.cmd dev
```

Open `http://localhost:3000/nurse/sign-in` and use the fictional nurse
`bella.bench@nurse.test`. The password and TOTP setup key are in
`apps/web/server/dev-credentials.ts`. Staff can use `ops.exec@carebridge.test` at
`/admin/sign-in` with the same development credentials.

The Compose services can stay running while you test. The app uses fake vendor adapters
for Phase 1, including in-process uploads, email and payouts. Use fictional data only.
