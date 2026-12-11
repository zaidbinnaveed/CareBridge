# Phases 1-3 release checklist

Scope is the fictional-data release and the first three gates in the [master implementation plan](master-plan.md#phased-roadmap). The [Phase 1 report](phase-1-report.md), [Phase 2 report](phase-2-report.md), and [Phase 3 report](phase-3-report.md) provide individual requirement maps.

## Acceptance gates

- [x] Phase 1. All nine acceptance scenarios pass on desktop and mobile.
- [x] Phase 2. Lead to Active runs with fake vendors and the assigned shift appears in the Phase 1 nurse schedule on both browser projects.
- [x] Phase 3. The browser flow reconciles approved Phase 1 hours against Phase 2 signed terms. Unit and service tests verify NTE, signed rate locks and approval behavior.

## Shared foundation and Phase 1

| Check                                                                                       | Evidence                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N-1 and N-2 - Accounts, profile, mandatory MFA, documents, signatures and bench eligibility | Browser AC-1, auth and nurse screens. Service credential review, expiry, bench hold, and re-credentialing.                                                                                                            |
| N-3 and N-4 - Scheduling, scope, geofence, channel, checklist and relief                    | Browser AC-2 to AC-4 and nurse screens. Domain tests cover shift lengths, availability, fatigue, geofence decisions and channel scope.                                                                                |
| N-5 and N-6 - Timesheet approval, documentation and contractor payouts                      | Browser AC-5 and AC-6. Domain and service tests cover variance, return and resubmit, approval order, hold reasons, payout release and remittance.                                                                     |
| AC-7 to AC-9 - Expiry, record isolation and audit                                           | Desktop and mobile acceptance, API authorization, and PostgreSQL integrity checks.                                                                                                                                    |
| Shared schema and protections                                                               | Role and record scope, separate staff and portal sessions, whitelisted read models, consent checks, closed startup gate, append-only accounting and audit tables, and database protection for episodes on legal hold. |

## Phase 2 Operations

| Check                                                            | Evidence                                                                                                                                                                                      |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Leads, business-hours callback, intake, handoff and referral IDs | Lead-to-Active browser case, Operations service tests and calendar tests for weekends, holidays and a daylight-saving boundary.                                                               |
| Assessment, complexity, quote versions and signed rate sheets    | Operations service tests and browser acceptance. Signed terms use the applicable quote version and a signed change order creates a new locked sheet.                                          |
| Activation gates and shared staffing                             | Browser acceptance checks the funded retainer gate and the assigned shift in the Phase 1 nurse schedule. Service tests cover scoped commands, payment retries, and pause, resume and closure. |
| Signed effective date and historical NTE                         | Cross-week callback tests cover a Sunday signature received Monday, carry-forward caps, locked weeks and care-week reporting.                                                                 |

## Phase 3 Admin and Management

| Check                                                           | Evidence                                                                                                                                                                      |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard, financial reports and same-app navigation            | Phase 3 browser acceptance on desktop and mobile.                                                                                                                             |
| Monday draft, executive approval and duplicate-write protection | Management service tests and Phase 3 browser acceptance. Weekly draft, funding and cap gates, stale-source refresh, invoice and ledger retry, and immutable approved records. |
| NTE and rate locks                                              | Management, Operations and PostgreSQL tests. Projected threshold, one task per week, exact cap, over-cap block and signed rates used at start of work.                        |
| Pending clock exception                                         | A scheduled shift with a pending clock-in exception blocks reconciliation. Rejecting the claim requires refreshing the draft before approval.                                 |
| Config and staff                                                | Separate executive review for money-affecting changes, scoped staff provisioning and management, temporary delegation, and reassignment of open Operations work.              |

## Edge cases verified during this audit

- A pending clock-in exception stays visible to the financial review even while the shift is still scheduled. Rejecting the exception changes the inputs and requires refreshing the draft.
- A signature received after a calendar boundary applies to the care week containing the signature. It updates carried-forward caps for open weeks and preserves approved weeks. If signature times tie, the latest signed quote version takes precedence.
- Declined agreements require a fresh quote. Duplicate deposit references retain the original amount, and a retry with a different amount is rejected.
- Approval blocks unfunded charges and expired executive delegation. A rejected draft must be prepared again. An injected ledger write failure rolls back the invoice and leaves the draft available for retry.
- Removing a coordinator from Operations requires a valid replacement for open work. The transfer moves episode and lead scope and revokes the outgoing staff session.
- The browser onboarding test waits for the signup API response before checking the confirmation screen.

## Later release gates

Family and Referral Partner portal workflows belong to Phases 4 and 5. Live vendors, production encryption and storage verification, business agreements, and go-live approval belong to Phase 6. The local workflow uses the documented demo rate, retainer and weekly billing defaults.
