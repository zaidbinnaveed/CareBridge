# CareBridge

CareBridge is a home nursing operations platform. Phase 1 covers the nurse journey from application through credential review, shift work, timesheet approval and simulated payout.

## Phase 1 report

**Status: Complete for a local demo with fictional data.** All nine Phase 1 acceptance scenarios passed on desktop Chromium and mobile. The subsequent account-page redesign passed 36 focused browser checks, and [GitHub CI passed](https://github.com/zaidbinnaveed/CareBridge/actions/runs/47632460740) on the published Phase 1 commit.

| Area                   | Verified Phase 1 behavior                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Accounts               | Nurse sign-up, single-use email confirmation, authenticator MFA, PostgreSQL nurse IDs and administrator-provisioned staff accounts |
| Credentials            | Uploads, private staff review, expiry alerts, bench eligibility, holds and tax-form review                                         |
| Scheduling             | Staff availability view, shift assignment, nurse schedule, geofence checks, checklists and location exceptions                     |
| Timesheets and payouts | Submission, role-based approvals, documentation and payout holds, simulated settlement and remittance downloads                    |
| Privacy and audit      | Scoped access, cross-nurse isolation checks, audited document downloads and an append-only log for the Auditor role                |

The [full Phase 1 report](docs/phase-1-report.md) maps the implementation and tests to the [master plan](docs/master-plan.md).

## Run the local demo

Use Node 24 and Docker Desktop. Follow the [local setup instructions](docs/progress.md#local-testing), then open [CareBridge](http://localhost:3000/).

- [Nurse sign-up](http://localhost:3000/nurse/sign-up) and [nurse sign-in](http://localhost:3000/nurse/sign-in)
- [Management sign-in](http://localhost:3000/admin/sign-in) and [operations sign-in](http://localhost:3000/ops/sign-in)
- [Mailpit demo inbox](http://localhost:8025/) for local verification emails

## Before production deployment

Use fictional data in the demo. The app blocks real patient data. Production work includes Google sign-in, a transactional email sender, durable private document storage, production encryption, live vendor integrations and the go-live security review. See the [deployment identity and email notes](docs/phase-1-report.md#deployment-identity-and-email).
