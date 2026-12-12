# Phase 5 Referral Partner release

The [master plan](master-plan.md#phased-roadmap) calls for referral submission, initials-only milestones, outcomes, non-monetary points, and four tiers. Its release gate requires partner views to expose zero clinical or financial data.

## Master-plan checklist

| Requirement                            | Implementation and release evidence                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared identity and organization scope | The Operations Executive uses Admin to create organizations, provision contacts, and activate or deactivate access. Partner accounts use the shared external account store, password and mandatory authenticator flow, a distinct session cookie, and a policy that limits each contact to their own organization. Deactivation revokes that organization's sessions. |
| Referral submission                    | A partner submits initials, service postal code, and callback contact details. One transaction creates the Operations lead and its numbered referral, computes the callback using the existing business calendar, and audits both records. The submission ID makes a retry return the same referral.                                                                  |
| Initials-only milestones and outcomes  | Partners follow their referral's submitted, contacted, assessment scheduled, agreement sent, agreement signed, or care started milestone. The existing Operations close-enquiry action records not admitted. Care started records admitted.                                                                                                                           |
| Non-monetary points and four tiers     | First activation credits the organization's append-only points ledger in the same transaction. Partner starts at 0 points, Preferred at 50, Elite at 150, and Champion at 300.                                                                                                                                                                                        |
| Privacy release gate                   | Partner pages and API responses use an explicit projection of referral code, validated initials, milestone, outcome, and submission timestamp. The dashboard adds organization name, points, and tier. Callback details stay in Operations. The partner views expose zero clinical, billing, payment, staffing, and nurse data.                                       |

## How it fits into the existing platform

- Phase 1 supplies portal authentication, MFA, the policy and audit modules, and the nurse scheduling and timekeeping used after care starts.
- Phase 2 owns the lead, callback, intake, assessment, agreement and activation events that drive referral progress. The existing staff-only partner-source entry remains available for unattributed leads.
- Phase 3 supplies the shared Admin shell for partner provisioning and the reconciliation and invoicing flow that follows care delivery.
- Phase 4 supplies the household-scoped agreement and deposit workflow that satisfies the existing care-activation gate.

## Demo defaults and business decisions

An Operations Executive verifies a partner contact and shares the initial password through an established contact channel. The portal uses the existing fictional-data environment. The master plan specifies tier thresholds and leaves the award amount and trigger open. This release uses one award at care start with a default of 50 non-monetary points, configured through `partner.careStartedPoints` in Admin. Confirm the award policy with the business before go-live. Live vendors and go-live approval remain Phase 6.

## Verification

The combined browser acceptance scenario follows a partner submission through the Operations intake queue, family signing and funding, nurse scheduling and timekeeping, executive reconciliation, and household invoicing. It checks the partner's view and points after activation and after invoicing. Service and domain cases cover same-organization access, cross-organization isolation, invalid inputs, concurrent submission retries, award rollback and retry, deactivation, all four tier boundaries, and legacy initial masking.

- 1,017 unit and API tests passed under Node 24.
- 255 tests passed against the Docker Compose PostgreSQL test databases.
- All 62 Playwright tests passed in one run on desktop Chromium and mobile.
- Lint, type checking, and Prisma schema validation passed.
- A disposable Phase 4 upgrade preserved an existing referral's code, initials, and milestone. The local demo database was migrated through Phase 5 and verified with the current Prisma client.
