# CareBridge release status

The owner accepted the V3 frontend on 13 December 2026. This report records the five implemented phases, the accepted frontend changes, and the work remaining before production use. The Phase 5 repository baseline is `420d2de`.

## Work completed

| Phase                                  | Delivered workflows                                                                                                                                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Foundation and Nursing Professional | Shared authentication and MFA, scoped access, audit logging, applications, credential review, agreements, nurse eligibility, assigned shifts, geofenced clock events, timesheets, simulated payouts, and remittance. |
| 2. Operations                          | Intake and callback queue, coordinator handoff, assessment flags, quotes, agreements and change orders, simulated funding, episode activation, and shift assignment.                                                 |
| 3. Administration and Management       | Executive dashboards and approvals, weekly reconciliation, rate and cap checks, reporting, staff provisioning, and configuration.                                                                                    |
| 4. Patient and Family                  | Household-scoped status and schedules, agreement signing, retainer deposits, invoices, cap decisions, and messaging with the care coordinator.                                                                       |
| 5. Referral Partner                    | Organization-scoped referral submission, initials-only milestones, outcomes, non-monetary points, and handoff to Operations intake.                                                                                  |

The [Phases 1–2 integration report](implementation-report.md), [Phase 3 report](phase-3-report.md), [Phase 4 report](phase-4-report.md), and [Phase 5 report](phase-5-report.md) describe the workflows in detail.

### Accepted frontend

- Rebuilt the homepage, authentication artwork, and shared portal navigation. Added new brand assets and PWA icons, responsive layouts, reduced-motion controls, and the interactive product showcase.
- Updated nurse dashboards, onboarding and approval timelines, credentials, schedules, profile and payments, and the administrative nurse roster. The [route inventory](frontend-v3/route-coverage.md) records where existing screens use the shared presentation layer.
- Finalized the nurse application with a vertically centered hero stack, legal name as the team-facing name for new accounts, required-field asterisks, inline email validation, Pakistan `+92` phone entry, optional alert buttons, and a live password checklist. Shared validation enforces the new signup rules on the server.
- Added Google OAuth support across the portal sign-in screens and verified Google signup for nurses. The release includes the provider routes, account mapping, and migration required by those screens. Roles and the CareBridge authenticator step use the existing access rules.
- Fixed signup hydration issues from stale development assets. The PWA worker caches immutable build assets, old development registrations are removed, and saved theme and motion preferences apply through the Next.js client bootstrap.

[Homepage evidence](frontend-v3/evidence/screenshots/homepage-1440x900.png) · [Mobile evidence](frontend-v3/evidence/screenshots/homepage-mobile-390.png) · [Accepted nurse application](frontend-v3/evidence/screenshots/nurse-sign-up-accepted.png) · [Design and verification](frontend-v3/verification.md)

## Verification

- Release lint, type checks, and the production build passed. The in-memory unit, domain, integration, and API run passed 1,026 tests with eight PostgreSQL-dependent skips.
- The Phase 5 baseline recorded 1,017 unit and API tests, 255 PostgreSQL tests, and 62 browser tests. Those results describe the earlier Phase 5 release.
- Release browser verification used a production-optimized build with in-memory fixtures. The full run passed 64 cases, skipped six configured cases, and exposed an ambiguous approval assertion. After the assertion was scoped to the timesheet status badge, the affected workflow passed in both desktop and mobile Chromium. The full run exercised legal-name-only signup and its five required markers. Google signup also passed with a mocked provider.
- The local checks ran on Windows with Node 26. The repository targets Node 24 in CI. Docker was unavailable, so PostgreSQL, migration-upgrade and live-provider verification remain open for this release. [V3 verification and screenshots](frontend-v3/verification.md)

## Remaining work

1. **Verify the release end to end.** Run the PostgreSQL and migration-upgrade suites against an isolated copy of representative data. Repeat the combined desktop and mobile browser workflows against the release backed by PostgreSQL.
2. **Configure deployment identity and messaging.** Verify Google OAuth with the deployment domain, callback, and consent screen. Connect transactional email and SMS providers through the existing adapters and check deliveries, retries, and consent enforcement.
3. **Complete Phase 6 integration and operations.** Confirm launch requirements, approved vendors and production configuration. Connect the approved integrations, test backup restoration and recovery, run staging load and security checks, and document monitoring and rollback.
4. **Close go-live approvals.** Complete the persisted Go-Live Gate, document evidence and approvers, and obtain separate cutover authorization. Keep `ALLOW_REAL_PHI=false` until approval and the required conditions are met.

[Phase 6 proposal and exit criteria](phase-6-plan.md) · [Master plan](master-plan.md)
