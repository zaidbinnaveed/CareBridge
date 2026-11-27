# Progress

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

## M1 – Full schema and seed (part 1 committed, unverified, 2026-11-27)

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

Resolved: business time zone is `Asia/Karachi` (stored in SystemSetting); intensity
`SCHEDULED_HOURS` / `ROUND_THE_CLOCK` confirmed; IDs are uncapped.
