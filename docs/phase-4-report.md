# Phase 4 Patient and Family release

The [Phase 4 plan](phase-4-plan.md) implements the Family portal in the shared CareBridge application.

| Master-plan requirement        | Implementation and verification                                                                                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engagement status and schedule | The payer signs in with an authenticator and sees their household’s episodes. Schedules use Phase 1 shift assignments and display only the assigned nurse’s first name and role.                                                   |
| Agreements and e-signature     | The payer reviews the Phase 2 quote or change order and signs through the local fictional vendor. The shared callback locks signed terms and advances the existing episode.                                                        |
| Retainer and payments          | A simulated deposit uses the same Phase 2 activation gates and append-only ledger. Issued Phase 3 invoices and drawdowns appear in the household’s billing history.                                                                |
| Weekly cap responses           | The coordinator requests a higher cap. An accepted request updates the current open care week, which Admin reconciliation reads. A declined, expired or superseded request leaves the cap in place. Signed rates stay locked.      |
| Messages                       | The payer and assigned coordinator exchange operational messages. The clinical-keyword warning and acknowledgment are audited. The migration preserves earlier staff and nurse handoff messages in the team conversation.          |
| Household isolation            | The browser flow checks a second household’s episode, signing page and callbacks, deposit, cap response and messages. The service tests verify isolation in both directions and enforce separate staff, nurse and family sessions. |

## Local release assumptions

The assigned coordinator verifies the existing primary payer and provisions an initial password through an established contact channel. The payer enrolls an authenticator at first sign-in. The local flow uses fictional signatures and deposits. Live vendor integration and business sign-off remain in Phase 6.

## Verification

- The combined suites passed 986 unit and API tests and 251 tests against Docker Compose PostgreSQL.
- All 62 Playwright cases passed in one combined run on desktop Chromium and mobile. The integrated case exercised family sign-in, agreement signing, funding, workforce scheduling and approvals, the accepted weekly cap, invoice issuance, and cross-household access checks.
- The migration preserved existing Phase 3 handoff records on a disposable database, assigned them to the team conversation, and enforced one pending increase per episode and care week.
- Lint, type checking and Prisma schema validation passed.
