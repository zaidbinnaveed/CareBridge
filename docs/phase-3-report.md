# Phase 3 Admin and Management

Phase 3 extends the existing Admin portal. The [implementation plan](phase-3-plan.md) maps the work to the [master plan](master-plan.md#phased-roadmap).

| Master-plan area            | Implementation                                                                                                                                                                                                                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard                   | Management overview for active episodes, callback backlog, Bench Approved nurses, open timesheets, reconciliation drafts and recorded NTE alerts.                                                                                                                                                                   |
| Monday reconciliation       | The scheduled job drafts the preceding Monday-Sunday period. It prices approved and documented Phase 1 hours from the Phase 2 service terms signed before the shift started. Billing and executives can prepare and refresh drafts.                                                                                 |
| Approvals                   | A Clinical Executive or delegated Operations Executive can approve or reject the draft. The app checks for changed inputs, incomplete records, over-cap charges and insufficient funds before issuing invoices and posting append-only drawdowns in one transaction.                                                |
| Rates and configuration     | Executives manage versioned rates, business hours, holidays, complexity bands, postal coverage and selected settings. A separate executive reviews money-affecting changes before application. New rates apply to new quotes while signed pricing remains locked.                                                   |
| Financial reporting and NTE | Admin surfaces weekly charges, signed rate details, prepared contractor payouts, and issued invoice history. The NTE monitor creates an Operations task once per care week when approved hours reach the threshold. Invoice-linked drawdowns count toward the care week in both portals.                            |
| Staff users                 | Executives provision accounts and manage roles, activation and suspension. Existing authenticator MFA applies. Access changes revoke staff sessions. A coordinator can take over active work when an account is removed from Operations, and a Clinical Executive can grant or revoke time-limited backup approval. |

Phase 1 continues to supply workforce approvals, documentation status, and the separate contractor payout workflow. Phase 2 continues to supply the signed rates, funded retainers, and Operations episode records that the weekly review uses. Legacy shifts from the Phase 1 demo remain in workforce reporting and are counted separately from commercially managed episodes.

## Demo defaults

The billing calculation uses approved minutes at the signed rate for the shift role and rounds per shift to whole minor units. A charge funded by the retainer is issued and marked paid in the same transaction. A shift without compatible signed terms is a blocker for reconciliation. Actual metered usage and family-facing NTE actions belong to later work. Staff provision an initial password using the existing sign-in and MFA flow. The [Phase 3 plan](phase-3-plan.md#business-defaults-for-the-local-release) records the remaining business decisions.

## Verification

- Lint and type checking passed. The combined unit and API suite passed 983 tests, and the rerun against the Docker Compose PostgreSQL instance passed 248 tests.
- All 62 desktop and mobile browser cases passed in a single run after the onboarding test began waiting for the signup API response.
- The Phase 3 browser acceptance case covers an activated Phase 2 episode, an approved Phase 1 timesheet, an executive-approved reconciliation, an issued invoice and an Operations view of the care week's billed amount.
- The additive migration was applied to a disposable Phase 2 database. Existing staff and versioned rate data survived, and the database continued to enforce its rate lock.

The [Phases 1–3 release checklist](phases-1-3-checklist.md) records the acceptance gates and regression cases, including pending clock-in exceptions and signatures processed after a care-week boundary.
