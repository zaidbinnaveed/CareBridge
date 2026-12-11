# CareBridge

CareBridge is a home nursing operations platform. The Nursing Professional, Operations, Admin, and Family portals run in one application with shared authentication, permissions, scheduling, PostgreSQL storage, and audit logging.

## Implemented

| Phase                                   | Workflow                                                                                                                                                                                                                                                                           |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 - Foundation and Nursing Professional | Application, email verification, MFA, credential review, bench eligibility, scheduling, geofenced shift work, timesheet approval, simulated payouts, and remittance PDFs.                                                                                                          |
| 2 - Operations                          | Lead intake and business-hours callbacks, coordinator handoff, external assessment flags, complexity bands, quote versions, signed rate sheets and change orders, simulated retainer funding, and episode activation. Operations assignments appear in the Phase 1 nurse schedule. |
| 3 - Admin and Management                | Management dashboard, Monday reconciliation, executive approvals, signed-rate and NTE checks, invoice reports, configuration, and staff account administration.                                                                                                                    |
| 4 - Patient and Family                  | Household-scoped care status and schedules, agreement and change-order signing, retainer deposits and invoices, weekly cap decisions, and messages with the care coordinator.                                                                                                      |

Verification passed with 986 unit and API tests, 251 PostgreSQL tests, and 62 desktop and mobile browser tests. The browser suite covers the Phase 1 acceptance scenarios, the Phase 2 Lead-to-Active gate, and the Phases 3 and 4 workflow from family signing through Admin reconciliation and household billing. See the [Phase 4 verification results](docs/phase-4-report.md#verification).

Read the [Phases 1 and 2 integration report](docs/implementation-report.md), the [Phase 3 report](docs/phase-3-report.md), the [Phases 1–3 checklist](docs/phases-1-3-checklist.md), and the [Phase 4 plan](docs/phase-4-plan.md) and [implementation report](docs/phase-4-report.md). The [master implementation plan](docs/carebridge-master-plan.pdf) covers all six phases.

## Run the local demo

Use Node 24 and Docker Desktop. Follow the [local setup instructions](docs/progress.md#local-testing), then open [CareBridge](http://localhost:3000/). For an existing CareBridge database, apply outstanding migrations with `pnpm.cmd --filter @carebridge/db migrate:deploy`.

- [Nurse sign-up](http://localhost:3000/nurse/sign-up) and [nurse sign-in](http://localhost:3000/nurse/sign-in)
- [Operations sign-in](http://localhost:3000/ops/sign-in), [Leads](http://localhost:3000/ops/leads), and [Episodes of Care](http://localhost:3000/ops/episodes)
- [Management sign-in](http://localhost:3000/admin/sign-in), [Dashboard](http://localhost:3000/admin/dashboard), and [Reconciliation](http://localhost:3000/admin/reconciliation)
- [Family sign-in](http://localhost:3000/family/sign-in). In the Operations episode, the assigned coordinator provisions the primary payer under **Family access**. The payer signs in and enrolls an authenticator.
- [Mailpit demo inbox](http://localhost:8025/) for local verification emails

## Roadmap

Phase 5 delivers the Referral Partner portal. Phase 6 covers live vendors, security review, and the go-live gate. Use fictional data for the demo. See the [deployment identity and email notes](docs/phase-1-report.md#deployment-identity-and-email).
