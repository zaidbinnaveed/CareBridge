# Phase 4 Patient and Family plan

The [master plan](master-plan.md#phased-roadmap) calls for engagement status, schedule, e-signature, the retainer wallet, payments, NTE raise responses, and messages. The acceptance gate is household isolation.

1. Extend shared portal authentication with family sessions and mandatory authenticator MFA. The assigned coordinator provisions the existing primary payer after verifying their identity and email. Resolve household membership from the payer record on each request.
2. Build the household dashboard and episode details from shared Operations records. Show shift dates, times, role and the assigned nurse's first name. Display issued invoices, retainer activity and deposit history with family-specific fields.
3. Open Phase 2 agreements and change orders from the payer's episode. Route local signing through the existing fictional vendor and commercial state transitions. Reuse the Phase 2 deposit transaction for simulated family funding and the Phase 3 invoice and ledger for billing history.
4. Let the assigned coordinator request a higher cap for the current care week. The payer can accept or decline a pending request. Validate the current cap, week and reconciliation state before applying an accepted request. Preserve signed rate sheets.
5. Add a family and coordinator conversation per episode. Apply the configured clinical-keyword warning and audit acknowledgment. Keep family messages out of the nurse and staff handoff thread.
6. Verify that two households can access only their own schedules, documents, billing, cap responses and messages. Run the combined Phases 1–4 unit, PostgreSQL and desktop and mobile browser suites before publishing.

For the local release, coordinators issue initial credentials through an established contact channel. Deposits and signatures use fictional vendors. The business still needs to confirm the production enrollment process, payment merchant and NTE escalation policy before go-live.
