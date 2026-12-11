# CareBridge

CareBridge is a home nursing operations platform. The Nursing Professional, Operations, and Admin portals run in one application with shared authentication, permissions, scheduling, PostgreSQL storage, and audit logging.

## Implemented

| Phase                                   | Workflow                                                                                                                                                                                                                                                                           |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 - Foundation and Nursing Professional | Application, email verification, MFA, credential review, bench eligibility, scheduling, geofenced shift work, timesheet approval, simulated payouts, and remittance PDFs.                                                                                                          |
| 2 - Operations                          | Lead intake and business-hours callbacks, coordinator handoff, external assessment flags, complexity bands, quote versions, signed rate sheets and change orders, simulated retainer funding, and episode activation. Operations assignments appear in the Phase 1 nurse schedule. |
| 3 - Admin and Management                | Management dashboard, Monday reconciliation, executive approvals, signed-rate and NTE checks, invoice reports, configuration, and staff account administration.                                                                                                                    |

The combined implementation passed lint, type checking, 983 unit and API tests, 248 PostgreSQL tests, and all 62 desktop and mobile browser tests. The browser suite covers the Phase 1 acceptance scenarios, the Phase 2 Lead-to-Active gate, and the Phase 3 reconciliation workflow.

Read the [combined implementation report](docs/implementation-report.md), the detailed [Phase 1](docs/phase-1-report.md) and [Phase 2](docs/phase-2-report.md) reports, the [Phase 3 report](docs/phase-3-report.md), the [combined checklist](docs/phases-1-3-checklist.md), or the [master implementation plan](docs/carebridge-master-plan.pdf).

## Run the local demo

Use Node 24 and Docker Desktop. Follow the [local setup instructions](docs/progress.md#local-testing), then open [CareBridge](http://localhost:3000/). For an existing CareBridge database, apply outstanding migrations with `pnpm.cmd --filter @carebridge/db migrate:deploy`.

- [Nurse sign-up](http://localhost:3000/nurse/sign-up) and [nurse sign-in](http://localhost:3000/nurse/sign-in)
- [Operations sign-in](http://localhost:3000/ops/sign-in), [Leads](http://localhost:3000/ops/leads), and [Episodes of Care](http://localhost:3000/ops/episodes)
- [Management sign-in](http://localhost:3000/admin/sign-in), [Dashboard](http://localhost:3000/admin/dashboard), and [Reconciliation](http://localhost:3000/admin/reconciliation)
- [Mailpit demo inbox](http://localhost:8025/) for local verification emails

## Roadmap

Phases 4 and 5 deliver the Family and Referral Partner portals. Phase 6 covers live vendors, security review, and the go-live gate. Use fictional data for the demo. See the [deployment identity and email notes](docs/phase-1-report.md#deployment-identity-and-email).
