# Phase 2 Operations

The Operations portal extends the Phase 1 application and uses its staff sessions, policy module, scheduling services, audit log and Postgres database. The [master plan](carebridge-master-plan.pdf) defines the Phase 2 gate as Lead to Active on fake integrations.

| Plan requirement               | Integrated workflow                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Leads, callback SLA and intake | The Leads queue accepts web, phone, email and partner enquiries. Callback deadlines follow the configured calendar and holidays. Staff record first contact, complete structured screening, and hand the lead off to an active Care Coordinator. Intake persists separate household, member, payer contact and episode records. Partner-sourced leads receive a referral ID and milestone history. |
| Assessment and complexity      | The assigned coordinator records an external completion flag and selects a configured complexity band. The platform keeps flags and timestamps.                                                                                                                                                                                                                                                    |
| Quotes and contracts           | Effective rate versions price weekly care in integer cents. Each revision retains its prices, cap and zero-quantity metered line. Sending freezes the selected quote version. Signing locks the rate sheet. A signed change order creates a new locked sheet and preserves the earlier one.                                                                                                        |
| Stage gates                    | Shared transitions enforce intake, quote readiness and signature. Activation requires the signed agreement and locked sheet, a verified payer method and an adequately funded retainer ledger. Pause, resume and close are available through episode details.                                                                                                                                      |
| Staffing and Operations        | Active episodes use the existing shift, bench eligibility, role, overlap, fatigue and handover rules. Assigned shifts appear in the Phase 1 nurse schedule. The Operations workspace retains tasks, timesheets and geolocation exceptions and uses the existing episode channel.                                                                                                                   |

## Local workflow

Use the [Phase 1 local setup](progress.md#local-testing). On an existing Phase 1 database, apply the additive migration with `pnpm.cmd --filter @carebridge/db migrate:deploy`. Open **Operations > Leads**. Record a callback, complete intake and assign a Care Coordinator, then open the episode as that coordinator. The episode links to a local vendor simulator for the RN assessment signal, agreement signature and verified retainer deposit. For the seeded RN rate, a 40-hour week with a PKR 80,000 cap needs a PKR 72,000 deposit. Return to the episode to activate it and create a shift. Production builds exclude the Operations simulator.

## Demo defaults and scope

- Callback SLA defaults to 120 business minutes. Existing calendars, holidays and postal coverage are preserved.
- The local demo seeds illustrative rates in the configured currency, PKR by default. The synthetic retainer target is one quoted week. Commercial rates, service geography, and the funding formula require business confirmation before launch.
- Care-plan creation is displayed as a separate external readiness flag. The master plan's hard activation gate uses agreement, payment verification and retainer funding.
- The Operations episode shows weekly NTE utilization from ledger drawdowns. Monday reconciliation, full financial approvals, and organization-wide rate and configuration management are Phase 3. The family wallet and NTE response are Phase 4. The partner portal and points are Phase 5. Real vendor delivery and live patient data are gated by Phase 6.

## Verification

- Lint and type checking passed. The combined unit and API run passed 929 tests.
- The isolated PostgreSQL run passed all 241 database, service and API tests.
- The combined Playwright run passed 60 tests on desktop Chromium and mobile, including all nine Phase 1 acceptance scenarios and the Phase 2 Lead-to-Active scenario on both.
- The upgrade check applied the new migration to a Phase 1 database, preserved its configured settings and backfilled the callback SLA.
- [Operations service tests](../packages/app/src/services/operations.test.ts) exercise role scope, hard gates, quote locks, payment retry, signed change orders and episode transitions.
- [Browser acceptance](../apps/web/e2e/acceptance/phase2-operations.e2e.ts) exercises the staff handoff and Lead to Active on fake vendor adapters, then verifies that the Phase 1 nurse sees the assigned shift.
