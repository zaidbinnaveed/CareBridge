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

## Open questions

1. **MinIO image.** MinIO no longer publishes on Docker Hub, and the quay.io tag in
   `docker-compose.yml` is still unverified. Verify it once Docker works, or pick an alternative
   S3-compatible store; the owner chooses.
2. **TypeScript 7.** Revisit once typescript-eslint supports it.
