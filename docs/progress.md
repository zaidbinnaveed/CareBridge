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

## Open questions

1. **MinIO image.** MinIO no longer publishes on Docker Hub, and the quay.io tag in
   `docker-compose.yml` could not be checked from here (registry needs auth). Either confirm the
   tag when Docker is installed, or switch to another S3-compatible store; the plan allows swaps
   with a note.
2. **TypeScript 6.0.3, not 7.x.** typescript-eslint 8.x supports TypeScript `<6.1`, and
   TypeScript 7 (the native port) is not yet supported by lint tooling. Revisit when
   typescript-eslint supports 7.
3. **"Route groups".** The plan says route groups `/nurse` etc. I built them as URL segments with
   one layout per portal, not Next.js `(group)` folders, which don't appear in URLs. Confirm this
   matches the intent.
4. **Gate fires just after "Ready".** Next loads its config right after printing "Ready", so the
   server is up for about 300 ms before exiting with code 1. There is no data in M0, but before
   real data exists (M2, with a database-backed gate board), add a guard that runs before the
   server starts listening.
5. **Playwright not yet run.** It needs a one-off browser download
   (`pnpm.cmd --filter @carebridge/web exec playwright install chromium`, about 170 MB). CI
   doesn't run end-to-end tests yet; add an e2e job once there are real flows. OK to download?
6. **Tailwind + shadcn/ui** are not installed yet. Proposal: add them at the first real screens
   (M2 sign-in).
7. **Node version.** CI uses Node 24 LTS; local is Node 26; `engines` is `>=24`. Confirm the
   production runtime.
8. **Default branch.** The repo's branch is `master`; confirm whether it should be `main`. (Claude Code
   commits locally only; the owner handles pushing to GitHub.)
9. **Local telemetry.** Turborepo enabled anonymous telemetry on this machine. To opt out, run
   `pnpm.cmd exec turbo telemetry disable` and set `NEXT_TELEMETRY_DISABLED=1`. CI already opts
   out.
