# Phase 2 — Operations implementation status

## Scope and acceptance target

Based on the CareBridge Master Implementation Plan (Nov 27, 2026), Phase 2 must deliver the Lead-to-Active journey on fakes, reusing Phase 1's shared schema, permissions and domain services. Since the remote repository only had a README on main, this is an isolated functional prototype under `prototypes/phase2-ops`, not a claim that the integrated Phase 2 gate is passed.

## Implemented

- Desktop-first responsive operations workspace; dashboard, leads, episode records, staffing, shift list, timesheets, tasks and audit activity.
- Lead intake, screening, external RN assessment flag, complexity bands and explicit stage transitions.
- Seeded illustrative integer-cent rate table; quote versions and metered add-on quantity zero; weekly NTE cap and 80% utilization display; current quote locked after fake signing.
- Synthetic e-signature, funding and clinical care-plan flag adapters. Activation blocked until required gates pass. Pause, resume and closure.
- Bench Approved staffing, 8–16-hour shift duration, overlapping assignment check, relief-required flag and simplified fatigue warning.
- Seeded timesheets, exception review and CC final sign-off after applicable executive approvals, documentation hold status.
- Episode-scoped operational tasks, messages, local audit records and role-specific server-side record access. Medical Assistant does not receive actual family financial data or nurse workforce data.
- Local JSON persistence; no real PHI allowed. No clinical data fields.

## Assumptions made without the original Operations checklist

- Synthetic US ZIPs and USD rates, RN $85/h, LPN $65/h, CNA $45/h; add-on $25 per unit, seeded quantity zero. None are business-approved. Two-hour callback placeholder is elapsed time, not a business-hours SLA.
- Intake automatically creates an episode assigned to a single demo coordinator. MA sees Intake/Discovery records and may record screening and assessment flags. Exact assignment/handoff and permissions must be confirmed.
- Weekly retainer threshold equals one quoted week; care-plan-created flag is an additional demo activation requirement. Actual funding formulas and full gates need business confirmation.
- Sent quotes are frozen, signed quotes locked; signed change-order workflow not implemented. NTE utilization uses synthetic seeded spend; no actual billing or append-only ledger. No invoice editing.
- Soft fatigue warning is a simplified count of existing assignments, not actual consecutive-day or 16-hour streak logic. Shift calendar is a table, not a calendar grid.
- Clinical keyword guard rejects flagged text with a visible explanation rather than allowing it to persist; exact warning and logging workflow needs alignment. No heuristic can make free text inherently safe.

## Blockers / remaining integration

- Phase 1 database migrations, Postgres/Prisma, Auth.js, MFA, production RBAC, API endpoints, pg-boss, S3, shared UI (Tailwind/shadcn) and audit service not available. This prototype uses Next.js, TypeScript, React, Zod and custom CSS with a temporary local JSON store and selectable synthetic roles. Never deploy with patient data.
- Fake integrations are local test functions, not the actual shared interfaces. Move pure rules into `packages/domain`, storage to `packages/db`, integrations to `packages/integrations`, and routes/UI to `apps/web` when Phase 1 arrives.
- No real Phase 1 nurse portal sync, credential impact/re-staffing jobs, geo-exception review, detailed staffing calendar, referral ID workflow, separate household/member/payer entities, signed change orders, payment/ledger/invoice processing, executive reconciliation, real clinical system or vendor webhooks. Family and admin portals remain later phases. Full legal-hold/retention, address-level audit and encryption controls are not implemented.
- The file store is single-process and local, not transactional or encrypted at rest; demo actors are not authenticated and can be switched by the user. Do not expose publicly or use real data.

## Verification

- `node --experimental-strip-types --test tests/*.test.ts`: passed all 7 tests in the creation environment.
- TypeScript strict checking of `lib/*.ts` and `tests/*.ts`: passed using available Node type definitions and local TypeScript compiler.
- TS/TSX syntax transpilation: passed. This does not establish React/Next.js full type correctness.
- `pnpm install`, full Next.js `pnpm typecheck`, browser/Playwright test and `pnpm build`: not run in creation environment; package registry DNS unavailable. Run these locally before merging. No claim of production readiness or integrated acceptance.
