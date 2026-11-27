# CareBridge Operations Platform — Master Implementation Plan

Nov 27, 2026 · Architect: Syed Zaid

## How to use this plan

Build one platform with five portals, delivered in phases; Phase 1 ships the shared foundation plus the complete Nursing Professional Portal. Every later portal reuses the same database, domain rules and permission system, so Phase 1 must model the whole domain correctly even where it only exposes the nurse's slice.

Rules for Claude Code:

1. Read this whole plan before writing code. Put a condensed copy of sections 3 to 6 in `CLAUDE.md` at the repo root so every session sees the architecture, permissions and privacy rules.
2. Work milestone by milestone (section "Phase 1 build sequence"). Finish each milestone's tests before starting the next.
3. Business rules live in `packages/domain` as pure, tested functions. UI and API code call them; they never re-implement them.
4. Every external system (e-signature, clinical record system, payout rail, SMS, background checks) sits behind an interface with a fake implementation. Phase 1 runs entirely on fakes.
5. Never store clinical content (diagnoses, medications, vitals, notes, allergies, labs, care plans) anywhere in this platform. Only flags and counts.
6. When a requirement is ambiguous, follow the "Assumptions and open questions" section and log new questions there instead of guessing silently.

Source documents: Business Overview, and the five portal checklists (Admin/Management, Operations, Patient/Family, Nursing Professional, Referral Partner).

## Business context

CareBridge is a private-pay home nursing company that coordinates independent contractor nurses (RN, LPN, CNA) to care for patients at home, funded by an advance retainer from the family. The platform replaces scattered manual tools with one operations system.

The three problems the platform must solve:

| Problem | What the platform does about it |
| --- | --- |
| Financial and service control (revenue leakage, scope creep) | Locked, versioned rate sheets; weekly Not-To-Exceed (NTE) caps; metered add-ons at qty 0; weekly reconciliation approved by an executive |
| Operational coordination | One record per Episode of Care with hard stage gates, staffing roster, tasks and timesheet approval chain |
| Referral and partner management | Referral IDs, milestone tracking, non-monetary points and tiers |

The patient journey the system models end to end: Enquiry or referral → Initial screening → RN assessment → Quotation and agreement → Payment and care preparation → Active care → Timesheet and financial review → Engagement closure.

People and where they work:

| Person | Internal / external | Portal |
| --- | --- | --- |
| Clinical Executive | Internal | Admin / Management |
| Operations Executive | Internal | Admin / Management |
| Care Coordinator (owns about 7–10 patients) | Internal | Operations |
| Medical Assistant (first contact, intake) | Internal | Operations |
| Billing, Auditor | Internal | Admin (restricted roles) |
| Nurse (RN / LPN / CNA contractor) | External | Nursing Professional |
| Family / Payer, Member (patient) | External | Patient / Family |
| Referral Partner and its staff | External | Referral Partner |

## Architecture and tech stack

One TypeScript monorepo, one web app with a route group per portal, one Postgres database; the portals differ only in screens and read models.

```text
Portals: Nurse (Phase 1) | Operations (P2) | Admin (P3) | Family (P4) | Partner (P5)
                         |
            Web app and API (Next.js, TypeScript)
   Auth with MFA, RBAC policy module, per-portal read models, audit middleware
          |                     |                        |
   Domain rules           Background jobs         Integration adapters
   packages/domain        Credential expiry        One interface per vendor
   State machines,        alerts; payout runs,     Fakes in Phase 1
   pay, approvals         SLA timers                     |
          |                     |                  External systems
   PostgreSQL (Prisma) + private file storage      E-signature, payout rail,
   Encrypted at rest; append-only ledger + audit   Clinical record (flags only),
                                                   SMS, email, background checks
```

Every portal calls the same API; business rules sit in one package, and vendors sit behind adapters so Phase 1 runs on fakes.

| Layer | Choice | Why |
| --- | --- | --- |
| Repo | pnpm workspaces + Turborepo: `apps/web`, `packages/domain`, `packages/db`, `packages/integrations`, `packages/ui` | Shared rules and types across portals |
| Web and API | Next.js (App Router) with route groups `/nurse`, `/ops`, `/admin`, `/family`, `/partner`; route handlers for the API | One deployable; separate layouts per portal |
| Validation | Zod schemas shared by API and forms | One source of truth for inputs |
| Database | PostgreSQL + Prisma | Relational data, migrations, strong typing |
| Auth | Auth.js with password + TOTP MFA; separate staff and portal account tables | External and internal users never share a login model |
| Jobs | pg-boss (Postgres-backed queue) | No extra infrastructure; nightly expiry checks, payout runs |
| Files | S3-compatible private bucket (MinIO locally) with signed URLs | Credential documents, remittance PDFs |
| UI | Tailwind + shadcn/ui; nurse portal as installable PWA | Mobile-first for clock-in on site |
| Tests | Vitest (domain, API), Playwright (end to end) | Rules tested in isolation, flows tested in browser |
| Local dev | Docker Compose (Postgres, MinIO, Mailpit) | One command to run everything |

Swap any choice only with a note in the Assumptions section; the package boundaries matter more than the specific libraries.

## Core domain model

The Episode of Care is the hub record; households, nurses, money and referrals all hang off it. Create the full schema in Phase 1 (migrations for every table below) so later portals add screens, not schema rewrites. Tables marked P1 get full read/write logic in Phase 1.

| Area | Entity | Key fields and notes | P1 logic |
| --- | --- | --- | --- |
| Identity | StaffUser, Role | Roles: CLINICAL\_EXEC, OPS\_EXEC, CARE\_COORDINATOR, MEDICAL\_ASSISTANT, BILLING, AUDITOR | Yes |
| Identity | PortalAccount | One login per external person; type NURSE, FAMILY, PARTNER | Yes |
| Household | Household, Member, FamilyPayerContact | Service address, consent flags (SMS, email), masked display name | Read only |
| Intake | Lead, Referral | Source (web, phone, email, partner), ZIP, SLA timer; Referral ID `REF-YYYY-####` | No |
| Episode | Episode | Episode ID `EOC-YYYY-####`, stage, complexity band (Green/Yellow/Red), service line, intensity, coordinator, care-plan-created flag, documentation flags | Read only |
| Commercial | RateTable, RateVersion, Quote, QuoteVersion, RateSheet, Agreement, ChangeOrder | Rate sheet locked after signature; change only via signed change order | No |
| Money in | RetainerWallet, LedgerEntry, Payment, Invoice, NteCap | Ledger is append-only; NTE notify threshold about 80% | No |
| Reconciliation | ReconciliationDraft | Mon–Sun period, never auto-approved | No |
| Workforce | NurseProfile | Role tier, stage, zone, languages, specialties, availability pattern, tax-forms-complete | Yes |
| Workforce | Credential, CredentialDocument | Type: LICENCE, CPR, TB, BACKGROUND; status, expiry, alert log (60/30/14 days) | Yes |
| Workforce | ContractorAgreement, PrivacyAcknowledgement | E-signature envelope ID, signed at | Yes |
| Scheduling | Shift, ShiftAssignment | Start/end (8h min, 16h max), role, episode, checklist template, replacement-required flag | Yes |
| Scheduling | ClockEvent, ChecklistCompletion, GeoException | Lat/lng, distance from site, accuracy, status | Yes |
| Timesheets | Timesheet, TimesheetApproval | Hours type CLINICAL / NON\_CLINICAL, surcharge tags, approval steps | Yes |
| Money out | Payout, PayoutItem, Remittance | Hold reasons; payout rail reference | Yes |
| Collaboration | EpisodeChannel, ChannelMessage | Operational notes only, per episode | Yes |
| Ops | Task | Type (handoff, credential impact, geo exception, timesheet exception…), owner, due | Yes |
| Partners | ReferralPartner, PartnerContact, PointsLedger | Tiers Partner / Preferred / Elite / Champion at 0 / 50 / 150 / 300 points | No |
| Config | HolidayCalendar, BusinessHoursCalendar, ZipAllowlist, ComplexityBandConfig, GoLiveGate | Admin-maintained | Seed only |
| Audit | AuditLog | Who, what, when, before/after, for every write and every sensitive read | Yes |

State machines (implement as explicit transition tables in `packages/domain`, never as free-text status updates):

1. Episode: Intake → Discovery → Quoted → Contracted → Active ⇄ Paused → Closed. Each forward move is hard-blocked until its gate is met (for example, Contracted → Active needs a signed agreement, a verified payment method and a funded retainer).
2. Nurse: see the Phase 1 section.
3. Timesheet: Draft → Submitted → In review → Approved, with side states Exception and Held for documentation.
4. Payout: Pending → Held (with reason) → Ready → Paid, or Failed.

## Roles, portals and permissions

Every request is checked twice: by role (what kind of thing you may do) and by scope (which records you may touch). External users are always scoped to their own records: a nurse to their own profile, assigned shifts and pay; a family to its household; a partner to its organisation's referrals.

| Capability | Clinical Exec | Ops Exec | Care Coord. | Med. Assistant | Nurse | Family | Partner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Create / work Leads and intake | View | View | Yes | Yes | No | No | Submit referral |
| Quote and send contract | View | View | Yes (assigned) | No | No | Sign | No |
| Edit rate table, bands, calendars | Yes (dual approval if money-affecting) | Yes | No | No | No | No | No |
| Approve Monday reconciliation | Yes | Backup only when delegated | No | No | No | No | No |
| Approve clinical timesheet hours | Yes | No | Final sign-off after | No | Submit own | No | No |
| Approve non-clinical hours | No | Yes | Final sign-off after | No | Submit own | No | No |
| Assign nurses to shifts | View | View | Yes (assigned episodes) | No | View own | View first name + role | No |
| Force Bench Hold / Inactive | Yes | Yes | No | No | See own status | No | No |
| Contractor pay amounts | Yes | Yes | No | No | Own only | No | No |
| Family retainer and invoices | Yes | Yes | Read only | No | No | Own household | No |
| Assessment recordings | Yes | Yes | No | No | No | No | No |
| Patient detail level | Operational profile, flags | Same | Same | Same | Display name or working ID, address, operational instructions | Own household | Initials or masked name, milestones |
| Clinical note text | Never (stays in clinical record system) | Never | Never | Never | Never | Never | Never |

Implement permissions as a single policy module (`packages/domain/policy`) with functions like `can(actor, action, resource)`. API handlers call it; tests cover every row of this table.

## Privacy and compliance boundaries

This platform is an operations system, not a clinical record; the schema must make storing clinical detail impossible, not just discouraged.

1. No clinical columns. No table may have fields for diagnoses, medications, vitals, allergies, labs, clinical notes or care-plan text. From the clinical record system the platform receives only booleans and timestamps: `carePlanCreated`, `documentationComplete`, and questionnaire-completed.
2. Free-text guard. Episode channel messages, handoff notes and family messages are operational. Add a soft warning when text matches clinical keywords (a configurable list), and log the warning; never block silently.
3. Minimum-necessary views. Build separate read models (DTOs) per portal. The nurse DTO for a patient contains display name or working ID, service address and operational instructions only. Serializers must whitelist fields, never blacklist.
4. Partner view. Initials or masked name plus milestone status only. Never diagnosis, money or nurse data.
5. Audit everything. Every write, every login, every view of an address or payout is written to `AuditLog`.
6. Encryption. TLS everywhere; database and file storage encrypted at rest; credential documents in private storage with short-lived signed URLs.
7. Consent before messaging. SMS or email goes out only when the matching consent flag is recorded.
8. Go-live gate. Real patient data is blocked until the Go-Live Gate board shows signed business-associate agreements with every vendor that touches the data (hosting, database, e-signature, SMS, payments, payouts), plus clinical connection, payment merchant, payout rail, background-check vendor and rate seed. Enforce with an environment flag `ALLOW_REAL_PHI=false` that the app checks at startup.
9. Legal hold. An episode under legal hold can never be deleted; implement soft delete everywhere and refuse hard delete when held.

## Phased roadmap

Six phases, each closed by a gate; Phase 1 carries the foundation every later portal reuses.

1. **Phase 1 - Foundation + Nursing Professional portal**: full schema, auth, RBAC, audit, adapters on fakes; nurse onboarding through payout.
   Gate: all Phase 1 acceptance tests pass.
2. **Phase 2 - Operations portal**: leads, callback SLA, intake, assessment, complexity bands, quotes, contracts, stage gates, staffing.
   Gate: Lead to Active runs end to end on fakes.
3. **Phase 3 - Admin / Management portal**: dashboard, Monday reconciliation, approvals, rate tables, configuration, reports, staff users.
   Gate: reconciliation, NTE and rate locks verified.
4. **Phase 4 - Patient / Family portal**: engagement status, schedule, e-signature, retainer wallet, payments, NTE raise response, messages.
   Gate: household sees only its own records.
5. **Phase 5 - Referral Partner portal**: referral submit, initials-only milestones, outcomes, points and four tiers.
   Gate: no clinical or money data in partner views.
6. **Phase 6 - Go-live hardening**: real vendors, business-associate agreements, security review, load test, ALLOW_REAL_PHI on.
   Gate: every item on the Go-Live Gate board green -> **first live patient**.

Operations comes before Admin because the patient journey must work before executives can approve its outputs; Phase 2 seeds the rate table so quoting works before the Admin rate editor exists.

## Phase 1 – Nursing Professional Portal requirements

Phase 1 delivers a nurse who can apply, get credentialed, sign, be put on the bench, see shifts, clock in and out on site, submit timesheets and see their pay, with every rule enforced. Requirement IDs (N-x.y) map one-to-one to the checklist and should be used in commit messages and test names.

```text
Applied --(documents uploaded)--> Credentialing --(4 credentials verified)--> Contract Sent
        --(agreement + privacy signed)--> Bench Approved   [only assignable stage]
Bench Approved --(credential expires or exec hold)--> Bench Hold
Bench Hold     --(full re-credentialing)-----------> Bench Approved
Bench Hold     --(exec decision)-------------------> Inactive
```

Executives can also force Bench Hold or Inactive at any stage; a mid-episode hold lets the current shift finish and releases future assignments (BR-4).

### N-1 Account and professional profile

- N-1.1 Sign in. Email + password with mandatory MFA (TOTP or SMS). Session sees only the nurse's own profile, shifts and pay.
- N-1.2 View profile: name, role tier (RN / LPN / CNA), contact details, scheduling tags.
- N-1.3 Update phone, email and weekly availability pattern (day-of-week × time windows). Email change requires re-verification.
- N-1.4 View geographic zone and language tags (read only; staff edit them).
- N-1.5 Sign contractor agreement via e-signature when stage is Contract Sent.
- N-1.6 Sign privacy acknowledgement; required before Bench Approved.

### N-2 Qualifications and documents

- N-2.1 Credential checklist: licence, CPR, TB, background check, each with status (Missing, Submitted, Verified, Expiring, Expired, Rejected).
- N-2.2 Upload documents (PDF, JPG, PNG; max 10 MB each) with issue and expiry dates; status becomes Submitted pending staff verification.
- N-2.3 Expiry dates and alerts: alerts at 60, 30 and 14 days before expiry, in-portal and by email; each alert sent once per credential per threshold.
- N-2.4 Bench Hold / Inactive banner explaining that new assignments are blocked and that an expired credential requires full re-credentialing (not just a new upload of that one item).
- N-2.5 Tax-form package must be complete before the first paid shift; payout is held otherwise.

### N-3 Assignments and schedules

- N-3.1 List of upcoming and past assigned shifts (list and calendar views).
- N-3.2 Shift detail: date, start/end, role, service address, checklist requirements, whether a replacement handover is required.
- N-3.3 Patient operational details: display name or working ID, service address, operational instructions only. No diagnosis, medications, vitals or notes.
- N-3.4 Episode team channel for each episode the nurse is currently assigned to; access ends when the assignment ends.
- N-3.5 Post operational handoff notes (non-clinical, with the clinical-keyword soft warning).

### N-4 Shift status and geolocation clock

- N-4.1 Clock in only when device location is within the geofence of the service address (default radius 150 m, configurable) and within the clock window (default 15 minutes before start).
- N-4.2 Complete the shift checklist before clock-out is enabled.
- N-4.3 Clock out only from the site (same geofence).
- N-4.4 When the shift is marked replacement-required, clock-out is blocked until the relief nurse has clocked in and the handover checklist item is ticked.
- N-4.5 Request a geolocation exception when GPS drift blocks a valid clock event; it creates a Task for the Care Coordinator and records the event as pending.

### N-5 Timesheets

- N-5.1 Submit a timesheet for a completed shift; hours prefill from clock events; nurse marks hours clinical or non-clinical.
- N-5.2 Status view: Submitted, In review, Approved, Exception, Held for documentation.
- N-5.3 History of prior timesheets and outcomes.
- N-5.4 Edit only while Draft or returned as Exception; locked after first approval.

### N-6 Payments

- N-6.1 Own payout history: amounts and dates for approved timesheets.
- N-6.2 Held payout reasons, shown in plain language: missing documentation-complete flag, unapproved hours, missing tax forms.
- N-6.3 Remittance summary per pay period (downloadable PDF).

### Out of scope for the nurse

Clinical charting, family billing, rate configuration, other nurses' data, and approving any timesheet.

### Minimal staff surface needed in Phase 1

Nurse features cannot be tested without some staff actions, so Phase 1 also builds these back-office functions as the first screens of the Admin and Operations portals (Phase 2 and 3 extend them):

- Move a nurse through stages, verify or reject credentials, force Bench Hold / Inactive.
- Create shifts on a seeded episode and assign bench nurses (blocking Bench Hold and Inactive).
- Approve clinical hours (Clinical Exec), non-clinical hours (Ops Exec), Care Coordinator final sign-off, review geolocation exceptions.
- Toggle the fake clinical record system's documentation-complete flag, and run payouts against the fake payout rail.

## Phase 1 data model, API and screens

Phase 1 exposes about 30 endpoints and 12 nurse screens on top of the full schema. Money is stored in integer cents; all timestamps in UTC with the episode's time zone stored alongside.

### Key Phase 1 tables (fields beyond id, createdAt, updatedAt)

| Table | Fields |
| --- | --- |
| NurseProfile | portalAccountId, legalName, displayName, roleTier, stage, zoneId, languages\[\], specialties\[\], availability (JSON), taxFormsComplete, benchHoldReason |
| Credential | nurseId, type, status, issuedOn, expiresOn, verifiedBy, verifiedAt, rejectionReason |
| CredentialDocument | credentialId, storageKey, mimeType, sizeBytes, uploadedAt |
| CredentialAlert | credentialId, threshold (60/30/14), sentAt |
| ContractorAgreement / PrivacyAcknowledgement | nurseId, envelopeId, status, signedAt, documentVersion |
| Shift | episodeId, roleTier, startsAt, endsAt, checklistTemplateId, replacementRequired, status |
| ShiftAssignment | shiftId, nurseId, assignedBy, status |
| ClockEvent | shiftId, nurseId, kind (IN/OUT), at, lat, lng, accuracyM, distanceM, accepted, geoExceptionId |
| GeoException | clockEventDraft, reason, status, reviewedBy |
| ChecklistCompletion | shiftId, itemKey, completedAt |
| Timesheet | shiftId, nurseId, clinicalMinutes, nonClinicalMinutes, surchargeTags\[\], status, varianceMinutes, submittedAt |
| TimesheetApproval | timesheetId, step (CLINICAL\_EXEC, OPS\_EXEC, CC\_FINAL), decision, by, at, note |
| Payout / PayoutItem | nurseId, periodStart, periodEnd, status, holdReasons\[\], railReference / timesheetId, amountCents |
| EpisodeChannel / ChannelMessage | episodeId / channelId, authorId, body, clinicalWarning, createdAt |

### Nurse API (all under `/api/nurse`, scoped to the signed-in nurse)

| Method and path | Purpose | Req. |
| --- | --- | --- |
| GET /me, PATCH /me | Profile; update contact and availability | N-1.2–1.4 |
| GET /onboarding | Stage, outstanding steps, signing links | N-1.5–1.6 |
| POST /agreements/contractor/sign, POST /agreements/privacy/sign | Start e-signature envelope | N-1.5–1.6 |
| GET /credentials, POST /credentials/:type/documents | Checklist; upload | N-2.1–2.2 |
| GET /alerts | Expiry and status alerts | N-2.3–2.4 |
| POST /tax-forms | Submit tax package | N-2.5 |
| GET /shifts?range=, GET /shifts/:id | Schedule; detail with operational patient view | N-3.1–3.3 |
| GET /channels/:episodeId/messages, POST same | Episode team channel | N-3.4–3.5 |
| POST /shifts/:id/clock-in, POST /shifts/:id/clock-out | Geofenced clock events | N-4.1–4.4 |
| POST /shifts/:id/checklist/:itemKey | Tick checklist item | N-4.2 |
| POST /shifts/:id/geo-exceptions | Request exception | N-4.5 |
| GET /timesheets, POST /timesheets, PATCH /timesheets/:id, POST /timesheets/:id/submit | Timesheets | N-5.x |
| GET /payouts, GET /payouts/:id/remittance.pdf | Pay history and remittance | N-6.x |

Staff endpoints for the minimal staff surface live under `/api/staff/...` and use the same domain services.

### Nurse screens (mobile-first; nurses clock in on phones)

1. Sign in and MFA
2. Onboarding checklist (stage, steps, sign buttons)
3. Home: today's shift card, clock button, alerts
4. Schedule (list and calendar)
5. Shift detail (address with map link, instructions, checklist, handover status)
6. Clock in / out flow with location permission and exception request
7. Episode channel
8. Credentials and documents
9. Timesheets list and detail
10. Payments and remittance
11. Profile and availability
12. Hold / Inactive status page

## Phase 1 business rules and acceptance criteria

Each rule below is a function in `packages/domain` with unit tests; each acceptance criterion is an end-to-end (Playwright) test named with its requirement ID.

### Business rules

| ID | Rule |
| --- | --- |
| BR-1 | Only nurses in stage Bench Approved can be assigned to new shifts. Bench Hold and Inactive are never assignable. |
| BR-2 | Privacy acknowledgement and contractor agreement must both be signed, and all four credentials Verified, before Bench Approved. |
| BR-3 | A credential reaching its expiry date moves the nurse to Bench Hold automatically (nightly job) and creates a credential-impact Task. |
| BR-4 | Bench Hold mid-episode: the current shift may finish; future assignments are released and a re-staffing Task is created for the Care Coordinator. |
| BR-5 | Leaving Bench Hold after an expiry requires full re-credentialing: all four credentials re-verified. |
| BR-6 | Shift length is at least 8 h and at most 16 h. |
| BR-7 | Clock in and out require a location inside the geofence, or an approved geolocation exception. |
| BR-8 | Clock-out requires all checklist items complete; for replacement-required shifts, the relief nurse must have clocked in first. |
| BR-9 | Variance between clocked time and scheduled time beyond tolerance (default 15 min) sends the timesheet to Exception for Care Coordinator review. |
| BR-10 | Approval chain: clinical hours need Clinical Exec approval, non-clinical hours need Ops Exec approval, then Care Coordinator final sign-off. A family never approves. |
| BR-11 | A timesheet stays Held for documentation until the clinical record system reports documentation complete for that shift. |
| BR-12 | Payout is held if any of: hours not fully approved, documentation flag missing, tax forms incomplete. Hold reasons are stored, not computed on the fly. |
| BR-13 | Fatigue soft warning to staff (not a block) for three consecutive 16 h days or a long same-nurse streak (threshold configurable). |
| BR-14 | Credential alerts fire once per credential at 60, 30 and 14 days before expiry. |
| BR-15 | A nurse can read an episode channel only while holding a current assignment on that episode. |

### Acceptance criteria (Phase 1 is done when all pass)

- [ ] A new applicant signs up, uploads four credentials, signs both agreements, is verified by staff and reaches Bench Approved.
- [ ] A Bench Approved nurse is assigned a shift and sees it, with address and instructions but no clinical fields in any API response (verified by a schema test on the DTO).
- [ ] Clock-in fails outside the geofence; an exception request creates a Task; staff approval records the clock event.
- [ ] Clock-out is blocked until checklist is done and, when required, the relief nurse has clocked in.
- [ ] A submitted timesheet goes through Clinical Exec or Ops Exec approval, then Care Coordinator sign-off, then waits for the documentation flag, then becomes payable.
- [ ] A payout is held with a visible reason when tax forms are missing, and released once they are submitted.
- [ ] Expiry alerts arrive at 60, 30 and 14 days (time-travel test); on expiry the nurse moves to Bench Hold and future assignments are released.
- [ ] A nurse cannot read another nurse's profile, shifts, timesheets or pay (authorization tests for every endpoint).
- [ ] Every write appears in the audit log.

## Phase 1 build sequence for Claude Code

Phase 1 runs as eight milestones in order; each ends with green tests and a short summary in `docs/progress.md`.

1. M0 – Repo foundation. Monorepo, lint, format, CI, Docker Compose for Postgres and object storage, `.env.example` with `ALLOW_REAL_PHI=false`, `CLAUDE.md` with sections 3–6 of this plan.
2. M1 – Full schema and seed. Prisma schema for every entity in the domain model, migrations, ID generators (`EOC-YYYY-####`, `REF-YYYY-####`), seed: staff users for each role, 2 households, 2 Active episodes (one round-the-clock), 10 nurses across all stages, config tables.
3. M2 – Auth, RBAC, audit. Staff and portal logins, MFA, policy module with tests for every row of the permission table, audit middleware.
4. M3 – Integration adapters with fakes. Interfaces and fake implementations for e-signature, clinical record system (documentation flag), payout rail, SMS / email, file storage, background check; a dev-only page to flip fake states.
5. M4 – Onboarding and credentials. Nurse stages, uploads, staff verification, agreements, tax forms, nightly expiry job with 60/30/14 alerts and auto Bench Hold (N-1, N-2, BR-1 to BR-5, BR-14).
6. M5 – Shifts and clock. Staff shift creation and assignment, nurse schedule and shift detail, geofenced clock, checklist, replacement handover, geolocation exceptions, episode channel (N-3, N-4, BR-6 to BR-8, BR-13, BR-15).
7. M6 – Timesheets and approvals. Timesheet submit and edit rules, variance exceptions, three-step approval chain, documentation hold (N-5, BR-9 to BR-11).
8. M7 – Payouts and polish. Payout runs, holds and reasons, remittance PDF, nurse payments screens, accessibility pass, full Playwright suite for every acceptance criterion (N-6, BR-12).

Kickoff prompt to paste into Claude Code:

```markdown
Read docs/master-plan.md fully. Then do milestone M0 only.
Follow the architecture, permission, and privacy sections exactly.
Put business rules in packages/domain with unit tests.
When M0 is done, update docs/progress.md, list any open questions, and stop.
```

For each later milestone, use the same prompt with the next milestone name.

## Assumptions and open questions

The source documents leave these points open; the defaults below let Claude Code proceed, and each should be confirmed with the business before go-live.

| # | Topic | Default used in this plan | To confirm |
| --- | --- | --- | --- |
| 1 | Nurse stages between Applied and Inactive | Applied → Credentialing → Contract Sent → Bench Approved → Bench Hold → Inactive | Exact stage names and who moves each |
| 2 | Geofence radius and clock window | 150 m; clock-in opens 15 min before start | Real values; handling for apartment buildings |
| 3 | Clock variance tolerance | 15 min | Business tolerance |
| 4 | Pay calculation | Hourly rate per nurse × approved minutes, plus surcharge multipliers (holiday, rush) | Contractor pay basis and whether surcharges pass through to nurse pay |
| 5 | Payout cadence | Weekly, Mon–Sun, aligned with reconciliation | Actual pay-period cadence |
| 6 | Clinical vs non-clinical hours | Nurse tags hours on the timesheet; RN/LPN default clinical, CNA default non-clinical | Who decides and whether one shift can be split |
| 7 | Fatigue streak threshold | 7 consecutive days same nurse, same episode | Number |
| 8 | Tax forms | Upload of required forms marks complete after staff check | Which forms, by jurisdiction |
| 9 | Country and regulations | US-style healthcare privacy (HIPAA-like) | Operating jurisdiction and its rules |
| 10 | Clinical record system | Unknown vendor; integrate via adapter (likely FHIR or vendor API) | Vendor name and API |
| 11 | Hosting | A cloud provider that signs a business-associate agreement | Provider choice |
| 12 | Native app | Responsive web app (PWA) for nurses; native app later if geolocation reliability requires it | Acceptable for launch |
