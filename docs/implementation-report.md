# CareBridge implementation report

**Phases 1 and 2 have passed their masterplan acceptance gates with fictional data.** The Nursing Professional and Operations portals share one PostgreSQL database, staff and portal authentication, role and record permissions, scheduling, and audit logging. See the [master implementation plan](carebridge-master-plan.pdf).

## Phase 1 - Foundation and Nursing Professional

- Nurses can apply, verify their email, enrol in MFA, manage contact details and availability, and sign contractor and privacy agreements.
- Executives review credentials and tax forms through scoped staff screens. Credential expiry alerts, bench holds, and re-staffing tasks protect assignment eligibility.
- Care Coordinators can assign Bench Approved nurses. Nurses can view their schedule, use the episode channel, clock in and out with geofence checks, complete checklists, and request location exceptions.
- Nurses submit timesheets for executive approval and coordinator sign-off. Documentation and tax-form holds feed into simulated payout settlement and downloadable remittance PDFs.
- Staff and portal accounts are separate. Sensitive reads and writes are audited. The nurse portal supports mobile use and installation as a PWA.

The [Phase 1 report](phase-1-report.md) maps the implementation to the nurse requirements, business rules, and nine acceptance scenarios.

## Phase 2 - Operations

- Staff can capture enquiries, track business-hours callback deadlines, record contact, screen the enquiry, and hand intake off to a Care Coordinator. Intake creates linked lead, household, member, payer, and episode records. Partner-sourced leads receive referral IDs and milestones.
- Coordinators can record external RN assessment completion and select a configured complexity band. The platform stores operational flags and timestamps.
- Versioned quotes record rates in integer cents, a weekly not-to-exceed cap, and a zero-quantity metered add-on. Signing locks the rate sheet. A signed change order creates a new locked sheet while preserving prior terms.
- Activation requires a signed agreement and locked sheet, a verified payment method, and a funded retainer ledger. Active episodes use the Phase 1 staffing rules and nurse schedule. Staff can pause, resume, and close episodes.
- Local vendor simulators cover assessments, signatures, and payments. Demo defaults include illustrative PKR rates, a 120-business-minute callback SLA, and a retainer target of one quoted week.

The [Phase 2 report](phase-2-report.md) includes the implementation map and a local walkthrough.

## Combined verification

| Check                                  | Result                                                                                         |
| -------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Lint and TypeScript                    | Passed                                                                                         |
| Unit and API suite                     | 929 passed                                                                                     |
| Isolated PostgreSQL suite              | 241 passed                                                                                     |
| Desktop Chromium and mobile Playwright | 60 passed, including all nine Phase 1 acceptance scenarios and Lead to Active on both projects |
| Phase 1 database upgrade               | Existing settings preserved and the callback SLA setting backfilled by the additive migration  |

The Phase 2 browser scenario verifies the handoff from intake to the assigned coordinator, the funding gate, and the assigned shift in the Phase 1 nurse schedule.

## Remaining roadmap

- **Phase 3 - Admin and Management.** Monday reconciliation, financial approvals and NTE verification, rate and configuration management, reporting, and staff administration.
- **Phase 4 - Patient and Family.** Household-scoped engagement status, schedule, signing, retainer wallet, payments, NTE responses, and messaging.
- **Phase 5 - Referral Partner.** Referral submission, privacy-limited milestones, outcomes, points, and tiers.
- **Phase 6 - Go-live.** Live vendors, business agreements, security and load testing, and approval of the go-live gate before real patient data is used.
