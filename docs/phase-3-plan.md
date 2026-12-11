# Phase 3 Admin and Management plan

The [master plan](master-plan.md#phased-roadmap) calls for an Admin dashboard, Monday reconciliation, approvals, rate tables, configuration, reports and staff users. The acceptance gate is verification of reconciliation, weekly not-to-exceed caps and signed rate locks.

## Implementation sequence

1. Extend the existing Admin navigation and shared policy. Keep the Phase 1 nurse roster, timesheet approvals, payouts, jobs and audit routes available. Add executive, Billing and Auditor views according to their responsibilities.
2. Prepare the preceding Monday-Sunday reconciliation automatically on Monday. Use approved Phase 1 timesheets and documentation flags, and price Phase 2 episodes from the signed rate sheet effective when work began. Review pending hours, projected NTE and the funded retainer before approval. Clinical Executives approve, with a time-limited delegation for an Operations Executive. Approval records issued invoices and append-only retainer drawdowns in one transaction. Retrying approval returns the same result.
3. Version rates for future quotations through audited, separate executive approval. Preserve existing quotations and signed rate sheets. Make complexity bands, business hours, holidays, postal coverage and applicable system settings editable through Admin. Require two different executives for money-affecting changes.
4. Add an Admin dashboard, weekly reconciliation reports, and staff account provisioning, role changes and suspension through shared staff authentication. Verify Phases 1 through 3 together in the browser and both repository implementations.

## Business defaults for the local release

- Reconciliation uses the business calendar shared by the Phase 1 payout period. Weekly invoices group work by the local date the shift begins. Bill approved minutes at the signed service rate and round to whole minor units per shift. Contractor payout remains a separate calculation. Metered items remain at zero until an actual usage workflow is defined.
- Block approval if completed managed care has outstanding timesheets or documentation, a missing compatible signed rate, insufficient retainer funds, or a cap breach. The reconciliation view shows the reason and supports a fresh draft after correction.
- Flag projected NTE utilization in the review. A background check creates an internal follow-up task once per week when approved work reaches the threshold. Family-facing NTE requests and responses belong to Phase 4.
- Staff start with a provisioned password and enrol in the existing authenticator MFA flow. Temporary reconciliation delegation is a clinical executive decision and applies only to active Operations Executives.
- The workflow runs with fictional data. Confirm invoice timing, approved pricing and operational escalation rules with the business before go-live.
