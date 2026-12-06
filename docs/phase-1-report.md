# Phase 1 report: Nursing Professional Portal

Scope covers N-1 to N-6, BR-1 to BR-15 and all nine acceptance criteria in
`docs/master-plan.md`. The browser suite runs on the production-optimized test build against
PostgreSQL, with fake vendor adapters.

## Result

| Suite                                                        | Passed |
| ------------------------------------------------------------ | ------ |
| Default Vitest suite (domain, db checks, adapters, app, web) | 915    |
| PostgreSQL db migration and schema suite                     | 115    |
| PostgreSQL app suite, including the pg-boss worker           | 89     |
| Web suite with PostgreSQL authorization tests                | 36     |
| Playwright on desktop Chromium and Pixel 7                   | 50     |

The PostgreSQL checks cover seeded settings, concurrent record ID allocation at the Karachi
year boundary, append-only guards, legal hold, CHECK constraints and the partial unique
index for current shift assignments.

How to read the tables:

- **Where** names the main files. `domain/` = `packages/domain/src`, `app/` =
  `packages/app/src`, `web/` = `apps/web`.
- **Tests** names the Vitest file or `describe` block and the Playwright test (e2e titles start
  with their ID).

## Acceptance criteria

| ID   | Criterion                                                                                                                                                          | Where                                                                                                                                                                              | Tests                                                                                                                                                                                                            | Status |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| AC-1 | Applicant signs up, uploads four credentials, signs both agreements, is verified and reaches Bench Approved                                                        | `app/auth/service.ts` (sign-up), `app/services/onboarding.ts`, `app/services/nurse-stage.ts`, screens `web/app/nurse/sign-up`, `/credentials`, `/onboarding`, `/admin/nurses/[id]` | e2e `AC-1 ...` (all through the screens, MFA enrolment included); `onboarding.test.ts` "Acceptance 1"; `auth/service.test.ts` "Acceptance 1"                                                                     | Pass   |
| AC-2 | A Bench Approved nurse is assigned a shift and sees it, with address and instructions but no clinical fields in any API response (schema test on the DTO)          | `app/services/shifts.ts`, `domain/read-models/nurse.ts`, `/ops/shifts`, `/nurse/shifts/[id]`                                                                                       | e2e `AC-2 ...` (live DTO key scan); `read-models/nurse.test.ts` (poisoned-input and pinned-key schema tests); `shifts.test.ts` "Acceptance 2"                                                                    | Pass   |
| AC-3 | Clock-in fails outside the geofence; an exception request creates a Task; staff approval records the clock event                                                   | `app/services/shifts.ts` (clockIn, requestGeoException, reviewGeoException), `/nurse/shifts/[id]/clock`, `/ops/geo-exceptions`                                                     | e2e `AC-3 ...`; `shifts.test.ts` "Acceptance 3"                                                                                                                                                                  | Pass   |
| AC-4 | Clock-out blocked until the checklist is done and, when required, the relief nurse has clocked in                                                                  | `domain/rules/geo-clock.ts` (evaluateClockOut, findReliefShift), `app/services/shifts.ts`                                                                                          | e2e `AC-4 ...`; `shifts.test.ts` "Acceptance 4"; `geo-clock.test.ts`                                                                                                                                             | Pass   |
| AC-5 | A submitted timesheet goes through Clinical Exec or Ops Exec approval, then Care Coordinator sign-off, then waits for the documentation flag, then becomes payable | `domain/rules/timesheets.ts`, `app/services/timesheets.ts`, `/nurse/timesheets`, `/admin/timesheets`, `/ops/timesheets`                                                            | e2e `AC-5 ...` (every step in the screens); `money.test.ts` "Acceptance 5"; `timesheets.test.ts`                                                                                                                 | Pass   |
| AC-6 | A payout is held with a visible reason when tax forms are missing, and released once they are submitted                                                            | `domain/rules/payouts.ts`, `app/services/payouts.ts`, `/admin/payouts`, `/nurse/payments`, `/nurse/credentials`                                                                    | e2e `AC-6 ...` (also release, settlement and remittance download); `money.test.ts` "Acceptance 6"                                                                                                                | Pass   |
| AC-7 | Expiry alerts at 60, 30 and 14 days (time travel); on expiry Bench Hold and future assignments released                                                            | `domain/rules/credentials.ts`, `app/services/credential-expiry.ts`, `app/jobs/*`                                                                                                   | e2e `AC-7 ...` (job time-travelled through `/api/test/jobs`); `money.test.ts` "Acceptance 7"; `credentials.test.ts` (day-by-day time travel); `jobs/scheduler.test.ts`                                           | Pass   |
| AC-8 | A nurse cannot read another nurse's profile, shifts, timesheets or pay (authorization tests for every endpoint)                                                    | `app/services/*` (own-scope reads, 404 for others), `web/server/principal.ts`                                                                                                      | `web/api-tests/authorization.test.ts` (every route file on disk is in the table; 404 and no leaked ids/names/address); e2e `AC-8 ...` over HTTP and the screens; `money.test.ts`/`shifts.test.ts` "Acceptance 8" | Pass   |
| AC-9 | Every write appears in the audit log                                                                                                                               | `app/audit.ts`; every service writes its audit entry in the same transaction                                                                                                       | Unit harness (`app/test/harness.ts`) fails any service call that writes without auditing; e2e `AC-9 ...` (nurse, staff and system writes found by the Auditor); `store.test.ts` (append-only, rollback)          | Pass   |

## Requirements N-1 to N-6

| ID    | Requirement                                                                           | Where                                                                                                                | Tests                                                                                                                                 | Status                                                       |
| ----- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| N-1.1 | Sign in: email + password + mandatory MFA; session sees only own profile, shifts, pay | `app/auth/*` (scrypt, TOTP, sessions, lockout, rate limits), `web/app/api/auth/*`, `web/components/sign-in-form.tsx` | `auth/service.test.ts`, `auth/totp.test.ts` (RFC 6238 vectors), `authorization.test.ts`; e2e `N-1.1 ...`, keyboard-only sign-in, AC-1 | Pass (TOTP; SMS second factor not built, see open questions) |
| N-1.2 | View profile: name, role tier, contact, scheduling tags                               | `onboarding.getMe`, `/nurse/profile`                                                                                 | `onboarding.test.ts` "N-1.2 to N-1.4"; e2e `N-1.2 N-1.3 N-1.4 ...`                                                                    | Pass                                                         |
| N-1.3 | Update phone, email, weekly availability; email change re-verified                    | `onboarding.updateMe`, `services/email-verification.ts`                                                              | `onboarding.test.ts`; e2e `N-1.2 N-1.3 N-1.4 ...`                                                                                     | Pass                                                         |
| N-1.4 | Zone and language tags, read only                                                     | profile DTO; no write path exists                                                                                    | e2e `N-1.2 N-1.3 N-1.4 ...`; strict schemas reject other keys (`schemas.test.ts`)                                                     | Pass                                                         |
| N-1.5 | Sign contractor agreement via e-signature at Contract Sent                            | `onboarding.startSigning` / `syncEnvelope`, fake e-signature page                                                    | `onboarding.test.ts` "Acceptance 1"; e2e AC-1                                                                                         | Pass                                                         |
| N-1.6 | Sign privacy acknowledgement, required before Bench Approved                          | same; BR-2 gate                                                                                                      | same                                                                                                                                  | Pass                                                         |
| N-2.1 | Credential checklist with six statuses                                                | `domain/rules/credentials.ts`, `/nurse/credentials`                                                                  | `credentials.test.ts`, `onboarding.test.ts`; e2e AC-1                                                                                 | Pass                                                         |
| N-2.2 | Upload PDF/JPG/PNG up to 10 MB with dates; status Submitted                           | `onboarding.uploadCredentialDocument` (content sniffing), `schemas/nurse.ts`                                         | `onboarding.test.ts`, `schemas.test.ts`; e2e AC-1                                                                                     | Pass                                                         |
| N-2.3 | Alerts at 60/30/14 days, in-portal and by email, once per threshold                   | `credential-expiry.ts`, `onboarding.getAlerts`, home screen                                                          | `money.test.ts` "Acceptance 7" (incl. no email without consent); e2e AC-7                                                             | Pass                                                         |
| N-2.4 | Bench Hold / Inactive banner; expired credential needs full re-credentialing          | portal shell banner, `/nurse/status`, `getAlerts`                                                                    | `onboarding.test.ts` "N-2.4"; e2e AC-7                                                                                                | Pass                                                         |
| N-2.5 | Tax forms complete before first paid shift; payout held otherwise                     | `onboarding.uploadTaxForm` / `reviewTaxForms`, `payouts.ts`                                                          | `onboarding.test.ts` "N-2.5", `money.test.ts` "Acceptance 6"; e2e AC-6                                                                | Pass                                                         |
| N-3.1 | Upcoming and past shifts, list and calendar                                           | `shifts.listMyShifts`, `/nurse/schedule`                                                                             | `shifts.test.ts`; e2e `N-3.1 ...`                                                                                                     | Pass                                                         |
| N-3.2 | Shift detail: date, times, role, address, checklist, handover                         | `shifts.getMyShift`, `/nurse/shifts/[id]`                                                                            | `shifts.test.ts` "Acceptance 2"; e2e AC-2, AC-4                                                                                       | Pass                                                         |
| N-3.3 | Patient: display name or working ID, address, instructions only                       | `domain/read-models/nurse.ts` (whitelist)                                                                            | `nurse.test.ts`; e2e AC-2                                                                                                             | Pass                                                         |
| N-3.4 | Episode team channel while assigned                                                   | `services/channel.ts`                                                                                                | `shifts.test.ts` "BR-15"; e2e `N-3.4 N-3.5 ...`                                                                                       | Pass                                                         |
| N-3.5 | Operational handoff notes with the clinical-keyword soft warning                      | `domain/privacy/clinical-keywords.ts` (`clinicalKeywordsInText`), `channel.ts`, `channel-composer.tsx`               | `clinical-keywords.test.ts`, `shifts.test.ts`; e2e `N-3.4 N-3.5 ...`                                                                  | Pass                                                         |
| N-4.1 | Clock in only inside the geofence and the clock window                                | `geo-clock.ts`, `shifts.clockIn`                                                                                     | `geo-clock.test.ts`, `shifts.test.ts` "Acceptance 3"; e2e AC-3                                                                        | Pass                                                         |
| N-4.2 | Checklist complete before clock-out                                                   | `evaluateClockOut`, `tickChecklistItem`                                                                              | `shifts.test.ts` "Acceptance 4"; e2e AC-4                                                                                             | Pass                                                         |
| N-4.3 | Clock out only from the site                                                          | `evaluateClockOut` (geofence)                                                                                        | `shifts.test.ts` (exception on clock-out); `geo-clock.test.ts`                                                                        | Pass                                                         |
| N-4.4 | Replacement-required: relief clocked in and handover ticked                           | `findReliefShift` (closest start to the shift end, within `clock.handoverWindowMin`)                                 | `geo-clock.test.ts` "N-4.4", `shifts.test.ts`; e2e AC-4                                                                               | Pass                                                         |
| N-4.5 | Geolocation exception: Task for the coordinator, event pending                        | `shifts.requestGeoException` / `reviewGeoException`                                                                  | `shifts.test.ts` "Acceptance 3"; e2e AC-3                                                                                             | Pass                                                         |
| N-5.1 | Submit for a completed shift; prefill from clock events; clinical / non-clinical      | `timesheets.createMyTimesheet` / `updateMyTimesheet`, `validateTimesheetSplit`                                       | `money.test.ts` "Acceptance 5", `timesheets.test.ts`; e2e AC-5                                                                        | Pass                                                         |
| N-5.2 | Status view                                                                           | nurse timesheet DTO, `/nurse/timesheets`                                                                             | e2e AC-5                                                                                                                              | Pass                                                         |
| N-5.3 | History of prior timesheets                                                           | `listMyTimesheets`                                                                                                   | `money.test.ts`; e2e AC-5                                                                                                             | Pass                                                         |
| N-5.4 | Edit only in Draft or Exception; locked after first approval                          | `canNurseEditTimesheet`, approval lock                                                                               | `money.test.ts` (locked after approval, unlocked on return); e2e AC-5                                                                 | Pass                                                         |
| N-6.1 | Own payout history                                                                    | `payouts.listMyPayouts` (audited view)                                                                               | `money.test.ts`; e2e AC-6, AC-8                                                                                                       | Pass                                                         |
| N-6.2 | Held payout reasons in plain language                                                 | stored `holdReasons` + `PAYOUT_HOLD_MESSAGES`                                                                        | `payouts.test.ts`, `money.test.ts`; e2e AC-6                                                                                          | Pass                                                         |
| N-6.3 | Remittance per pay period, downloadable PDF                                           | `documents/pdf.ts`, `payouts.generateRemittance`, `/api/nurse/payouts/:id/remittance.pdf`                            | `pdf.test.ts` (valid xref), `money.test.ts`; e2e AC-6 (download)                                                                      | Pass                                                         |

## Business rules BR-1 to BR-15

| ID    | Rule                                                                                 | Where                                                                        | Tests                                                                               | Status |
| ----- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------ |
| BR-1  | Only Bench Approved nurses can be assigned; Hold and Inactive never                  | `domain/rules/nurse-onboarding.ts` `isAssignableStage`, `shifts.assignShift` | `nurse-onboarding.test.ts`, `shifts.test.ts` "BR-1"                                 | Pass   |
| BR-2  | Both agreements signed and four credentials verified before Bench Approved           | `benchApprovalGate`, nurse stage machine                                     | `nurse-onboarding.test.ts`, `onboarding.test.ts`; e2e AC-1                          | Pass   |
| BR-3  | Expiry moves the nurse to Bench Hold (nightly) and creates a credential-impact Task  | `nightlyCredentialReview`, `credential-expiry.ts`, `nurse-stage.ts`          | `credentials.test.ts`, `money.test.ts` "Acceptance 7"; e2e AC-7                     | Pass   |
| BR-4  | Hold mid-episode: current shift finishes, future released, re-staffing Task          | `benchHoldImpact`, `nurse-stage.releaseFutureAssignments`                    | `scheduling.test.ts` "BR-4", `money.test.ts`; e2e AC-7                              | Pass   |
| BR-5  | Leaving an expiry hold needs all four re-verified                                    | `releaseFromExpiryHoldGate`                                                  | `nurse-onboarding.test.ts`, `onboarding.test.ts` "BR-5"                             | Pass   |
| BR-6  | Shift length 8 h to 16 h                                                             | `validateShiftLength`, store CHECK, DB CHECK                                 | `scheduling.test.ts`, `shifts.test.ts` "BR-6", `store.test.ts`                      | Pass   |
| BR-7  | Clock in/out inside the geofence or with an approved exception                       | `evaluateClockIn` / `evaluateClockOut`                                       | `geo-clock.test.ts`, `shifts.test.ts`; e2e AC-3                                     | Pass   |
| BR-8  | Clock-out needs the checklist and, if required, the relief nurse                     | `evaluateClockOut`                                                           | `geo-clock.test.ts`; e2e AC-4                                                       | Pass   |
| BR-9  | Variance beyond tolerance goes to Exception for the coordinator                      | `submitTimesheet`, `acceptVarianceException`                                 | `timesheets.test.ts`, `money.test.ts` "BR-9"                                        | Pass   |
| BR-10 | Clinical Exec / Ops Exec approval, then CC final; a family never approves            | `recordApproval` + policy                                                    | `timesheets.test.ts`, `policy.test.ts`, `money.test.ts`; e2e AC-5                   | Pass   |
| BR-11 | Held for documentation until the clinical record system reports complete             | `onDocumentationComplete`, `syncDocumentationFlag`, documentation-sync job   | `timesheets.test.ts`, `money.test.ts`; e2e AC-5                                     | Pass   |
| BR-12 | Payout held for unapproved hours, missing documentation or tax forms; reasons stored | `payoutHoldReasons`, `refreshPayout` (stored), payout state machine          | `payouts.test.ts`, `money.test.ts`; e2e AC-6                                        | Pass   |
| BR-13 | Fatigue soft warning to staff, never a block                                         | `fatigueWarnings`, `assignShift` (409 until acknowledged)                    | `scheduling.test.ts`, `shifts.test.ts` "BR-13"                                      | Pass   |
| BR-14 | Alerts once per credential at 60, 30, 14 days                                        | `credentialAlertsDue`                                                        | `credentials.test.ts`, `money.test.ts`; e2e AC-7                                    | Pass   |
| BR-15 | Channel readable only while holding a current assignment                             | `canNurseAccessEpisodeChannel`, `channel.ts`                                 | `scheduling.test.ts` "BR-15", `shifts.test.ts` "BR-15"; e2e AC-8, `N-3.4 N-3.5 ...` | Pass   |

## Other plan items covered

| Item                                                                  | Where                                                         | Tests                                              |
| --------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------- |
| Permissions table, every row (plus the Phase 1 staff-surface actions) | `domain/policy/policy.ts`                                     | `policy.test.ts` (one test per cell)               |
| Privacy #1: no clinical columns                                       | `db/prisma/schema.prisma`                                     | `schema-privacy.test.ts`                           |
| Privacy #3: whitelisted DTOs                                          | `domain/read-models/nurse.ts`, staff DTOs in `app/services/*` | `nurse.test.ts`, e2e AC-2                          |
| Privacy #5: audit of writes, logins, address and payout views         | `app/audit.ts`                                                | harness, e2e AC-9                                  |
| Privacy #7: consent before messaging                                  | `integrations/messaging.ts`, consent flags                    | `money.test.ts` (no email without consent)         |
| Privacy #8: Go-Live Gate before the server listens                    | `web/scripts/serve.ts`                                        | `serve.test.ts`                                    |
| Installable PWA, light/dark, keyboard, 380 px                         | `web/app/manifest.ts`, `public/sw.js`, `globals.css`          | e2e `PWA`, `themes`, `accessibility`, `responsive` |

## Known limits

- The production go-live gate continues to block real patient data. Phase 1 uses fake
  vendor adapters, with in-process email, file content and payout state.
- Sign-in rate limits and the admin page's recent job history are per process. Scheduled
  delivery and audit entries persist in PostgreSQL.
- Playwright uses test-mode sessions for staff and setup. AC-1, the keyboard test and
  N-1.1 exercise user sign-in and MFA through the app.

## Phase 1 demo audit

Reviewed against `master-plan.md` and the supplied PDF copy. The grid above describes the
original Phase 1 acceptance run. The following checks distinguish the demo from production.

| Plan area             | Demo coverage                                                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0 to M3              | Workspace, migrations, fictional seed, email/password, authenticator MFA, role and record scope, audit, and fake vendor adapters                                                   |
| N-1                   | Application, email confirmation, mandatory authenticator MFA, profile, weekly availability, staff-managed zone/languages, contractor and privacy signatures                        |
| N-2                   | Credential uploads, private executive review downloads, review outcomes, 60/30/14-day alerts, bench holds and tax-form review                                                      |
| N-3 and N-4           | Schedule, limited patient details, operational channel with keyword warning, geofence checks, checklist, relief handover and exceptions                                            |
| N-5 and N-6           | Timesheets, role-specific approvals, documentation hold, payout holds and fake settlement, and remittance PDFs                                                                     |
| Minimal staff surface | Executive nurse and credential management, current availability, coordinator-owned assignments and exceptions, approval chain, billing and payout workflows, and Auditor-only logs |

### Identity and demo access

Nurse registration creates a PostgreSQL UUID for `NurseProfile.id`. The separate login
account has its own UUID in `PortalAccount.id` and the relationship lives in
`NurseProfile.portalAccountId`. The profile ID is visible to the nurse and to authorized
staff in the nurse detail view. Signup audits use the profile ID as the entity ID.

The local PostgreSQL-backed development app captures confirmation email in Mailpit
at `http://127.0.0.1:8025`. Signup presents a link to the local inbox. Confirmation still
uses a single-use token stored as a hash, and opening the link only displays the confirmation
screen. The user confirms it explicitly. Automated tests continue to use an isolated fake outbox.

Google sign-in is outside N-1.1. The approved Phase 1 MFA method is authenticator-app
TOTP. Real provider email, SMS MFA and any future Google sign-in require a separate
provider and security decision.

### Staff access

- Clinical and Operations Executives can review and download credentials and tax forms,
  change scheduling tags, put nurses on hold or make them inactive, and view staffing
  availability. Clinical and Operations approval decisions remain separate.
- Availability is a snapshot for the business time zone. It combines Bench Approved status,
  a nurse's declared weekly hours and active shift assignments. Missing hours, outside
  hours and existing assignments are shown separately.
- Care Coordinators assign shifts on their episodes and manage exceptions and final
  timesheet sign-off. Billing prepares payouts and the authorized executive releases them.
- The Auditor opens `/admin/audit` to see the append-only audit trail. The role is read-only.
  Executive credentials do not grant audit-log access under the approved policy.

### Privacy and release gates

The schema excludes clinical-detail fields. Portal responses use scoped, allowlisted
read models. Operational messaging has a configurable clinical-keyword warning.
Reviewer downloads are staff-only, bound to the owning nurse, audited and served without
cache permission. The automated authorization suite checks that another nurse cannot read
someone else's records and that nurse or anonymous sessions cannot access staff endpoints.

Use synthetic data for client demonstrations. The consent checks, access controls and
tests are evidence for specific behaviors. They are not a security certification. Production
transport and storage encryption, durable private object storage and expiring signed URLs,
live vendor integrations, jurisdiction review, agreements, security assessment and load
testing remain Phase 6 work. The real-patient-data startup gate remains in place. Full
Operations, Admin management, Family and Partner features belong to their respective
later phases.

### Deployment identity and email

Before deploying the account flows, configure a production transactional email sender on a
verified CareBridge sending domain, with SPF, DKIM and DMARC. Connect it to the existing mail
adapter and verify that signup and email-change confirmations arrive on the public domain.

For Google sign-in, configure a Google Cloud OAuth web client and consent screen for the
deployment domain. Register the exact HTTPS callback URL after the Google sign-in route is
implemented. Store credentials in the deployment secret store. Link Google accounts by
verified identity without creating staff roles through public signup, and preserve CareBridge's
role and MFA controls. Google sign-in credentials and transactional-email credentials are
separate. See the [Google OpenID Connect setup guide](https://developers.google.com/identity/openid-connect/openid-connect).
