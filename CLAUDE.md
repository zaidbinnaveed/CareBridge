# CareBridge Operations Platform: guide for Claude Code

Condensed from `docs/master-plan.md` (the source of truth). Read the full plan before starting any
milestone. Progress and open questions live in `docs/progress.md`.

CareBridge is a private-pay home nursing company. This platform is its **operations system, not a
clinical record**: one monorepo, one web app, five portals, one Postgres database.

## Rules for Claude Code

1. Read the whole plan before writing code. This file condenses its architecture, domain,
   permissions and privacy sections.
2. Work milestone by milestone (plan: "Phase 1 build sequence"). Finish each milestone's tests
   before starting the next, then update `docs/progress.md` and stop.
3. Business rules live in `packages/domain` as pure, tested functions. UI and API code call them;
   they never re-implement them.
4. Every external system (e-signature, clinical record system, payout rail, SMS, background checks)
   sits behind an interface with a fake implementation. Phase 1 runs entirely on fakes.
5. Never store clinical content (diagnoses, medications, vitals, notes, allergies, labs, care
   plans) anywhere in this platform. Only flags and counts.
6. When a requirement is ambiguous, follow the plan's "Assumptions and open questions" section and
   log new questions in `docs/progress.md` instead of guessing silently.

### Repo working rules (from the project owner)

- Windows + PowerShell: call `pnpm.cmd` / `npm.cmd` (PowerShell blocks `.ps1` shims).
- Install with `pnpm.cmd install --ignore-scripts`. Any dependency needing install scripts must be
  listed with a reason and approved by the owner first.
- Well-known packages only; exact versions via the `catalog:` in `pnpm-workspace.yaml`;
  `minimumReleaseAge` blocks versions published in the last 14 days.
- Licences: MPL-2.0 packages (e.g. `lightningcss`, pulled in by Tailwind v4) are accepted only
  as **unmodified** dependencies. Never patch, fork, vendor or copy their source into this repo.
- No git hooks (Husky / lint-staged) until the owner asks.
- Verify with `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test` before declaring done.
- Local commits are fine; never push or otherwise touch GitHub (the owner does that).
- Never hard-code the business time zone (default `Asia/Karachi`) or other tunables: read them
  from SystemSetting (`readSystemSettings`) and pass them into the pure rules.
- Stage 6 uses the pinned Docker Compose stack and the approved Prisma engine build.
  See `docs/progress.md` for local setup and the Postgres test commands.
- Next.js 16.4 may differ from your training data: check the version-matched docs in
  `apps/web/node_modules/next/dist/docs/` before using a Next API you're unsure of.

## Architecture and tech stack

All portals call the same API. Business rules sit in one package. Vendors sit behind adapters.

```text
Portals: Nurse (P1) | Operations (P2) | Admin (P3) | Family (P4) | Partner (P5)
                         |
            Web app and API (Next.js, TypeScript)
   Auth with MFA, RBAC policy module, per-portal read models, audit middleware
          |                     |                        |
   Domain rules           Background jobs         Integration adapters
   packages/domain        credential expiry,      one interface per vendor,
   state machines,        payout runs,            fakes in Phase 1
   pay, approvals         SLA timers
          |
   PostgreSQL (Prisma) + private file storage; encrypted at rest; append-only ledger + audit
```

| Layer      | Choice                                                                                                                                    |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Repo       | pnpm workspaces + Turborepo: `apps/web`, `packages/domain`, `packages/app`, `packages/db`, `packages/integrations`, `packages/ui`         |
| Web + API  | Next.js App Router; portal routes `/nurse`, `/ops`, `/admin`, `/family`, `/partner`, each with its own layout; route handlers for the API |
| Validation | Zod schemas shared by API and forms                                                                                                       |
| Database   | PostgreSQL + Prisma                                                                                                                       |
| Auth       | In-house module on `node:crypto` (owner-approved swap for Auth.js), password + TOTP MFA; **separate** staff and portal account tables     |
| Jobs       | pg-boss (Postgres-backed queue)                                                                                                           |
| Files      | S3-compatible private bucket (SeaweedFS locally), short-lived signed URLs                                                                 |
| UI         | Tailwind + shadcn/ui; nurse portal is a mobile-first installable PWA                                                                      |
| Tests      | Vitest (domain, API); Playwright end to end (`*.e2e.ts`, named with requirement IDs)                                                      |
| Local dev  | Docker Compose: Postgres, SeaweedFS (S3), Mailpit                                                                                         |

Swap a choice only with a note in the open questions. Package boundaries matter more than libraries.

**Packages (owner-approved layout).**

- `packages/domain`: pure business rules, state machines, the policy module, schemas. No I/O.
- `packages/app`: the layer between the rules and the web app. Repository interfaces (one per
  Phase 1 aggregate) with in-memory and Prisma implementations, the application services (every
  write runs in a transaction with its audit entry), auth and the job scheduler interface.
- `packages/db`: Prisma schema, migrations, seed, settings reader, ID allocator.
- `packages/integrations`: vendor interfaces and fakes. `packages/ui`: shared components.
- `apps/web`: route handlers and screens. They call `packages/app` services and never re-implement
  rules.

**Sessions (owner decision 2026-11-28, values in SystemSetting).** Staff portals: 30 min idle,
12 h absolute. Nurse portal: 14 h idle, 24 h absolute, plus an optional 30-day trusted device
(MFA remembered on that device, the password is always required, and the nurse can revoke it).
Changing email, password or payout details always needs a fresh MFA code (`verifyStepUp`).
Money is integer cents. Timestamps are UTC, with the episode's time zone stored alongside.

## Core domain model

The **Episode of Care** is the hub record. Create the full schema in M1 (every table below) so
later portals add screens, not schema rewrites. "P1" = full read/write logic in Phase 1.

| Area           | Entities                                                                               | Key notes                                                                                                                                     | P1        |
| -------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Identity       | StaffUser, Role                                                                        | CLINICAL_EXEC, OPS_EXEC, CARE_COORDINATOR, MEDICAL_ASSISTANT, BILLING, AUDITOR                                                                | Yes       |
| Identity       | PortalAccount                                                                          | One login per external person; type NURSE, FAMILY, PARTNER                                                                                    | Yes       |
| Household      | Household, Member, FamilyPayerContact                                                  | Service address, consent flags (SMS, email), masked display name                                                                              | Read only |
| Intake         | Lead, Referral                                                                         | Source (web/phone/email/partner), ZIP, SLA timer; Referral ID `REF-YYYY-####`                                                                 | No        |
| Episode        | Episode                                                                                | `EOC-YYYY-####`, stage, complexity band (Green/Yellow/Red), service line, intensity, coordinator, care-plan-created flag, documentation flags | Read only |
| Commercial     | RateTable, RateVersion, Quote, QuoteVersion, RateSheet, Agreement, ChangeOrder         | Rate sheet locked after signature; change only via signed change order                                                                        | No        |
| Money in       | RetainerWallet, LedgerEntry, Payment, Invoice, NteCap                                  | Ledger append-only; NTE notify threshold ~80%                                                                                                 | No        |
| Reconciliation | ReconciliationDraft                                                                    | Mon–Sun period, never auto-approved                                                                                                           | No        |
| Workforce      | NurseProfile                                                                           | Role tier, stage, zone, languages, specialties, availability, tax-forms-complete                                                              | Yes       |
| Workforce      | Credential, CredentialDocument                                                         | LICENCE, CPR, TB, BACKGROUND; status, expiry, alert log (60/30/14 days)                                                                       | Yes       |
| Workforce      | ContractorAgreement, PrivacyAcknowledgement                                            | E-signature envelope ID, signed at                                                                                                            | Yes       |
| Scheduling     | Shift, ShiftAssignment                                                                 | 8 h min / 16 h max, role, episode, checklist template, replacement-required flag                                                              | Yes       |
| Scheduling     | ClockEvent, ChecklistCompletion, GeoException                                          | Lat/lng, distance from site, accuracy, status                                                                                                 | Yes       |
| Timesheets     | Timesheet, TimesheetApproval                                                           | CLINICAL / NON_CLINICAL minutes, surcharge tags, approval steps                                                                               | Yes       |
| Money out      | Payout, PayoutItem, Remittance                                                         | Stored hold reasons; payout rail reference                                                                                                    | Yes       |
| Collaboration  | EpisodeChannel, ChannelMessage                                                         | Operational notes only, per episode                                                                                                           | Yes       |
| Ops            | Task                                                                                   | Type (handoff, credential impact, geo exception, timesheet exception…), owner, due                                                            | Yes       |
| Partners       | ReferralPartner, PartnerContact, PointsLedger                                          | Tiers Partner / Preferred / Elite / Champion at 0 / 50 / 150 / 300 points                                                                     | No        |
| Config         | HolidayCalendar, BusinessHoursCalendar, ZipAllowlist, ComplexityBandConfig, GoLiveGate | Admin-maintained                                                                                                                              | Seed only |
| Audit          | AuditLog                                                                               | Who, what, when, before/after, for every write and every sensitive read                                                                       | Yes       |

**State machines** are explicit transition tables in `packages/domain`, never free-text status updates:

1. Episode: Intake → Discovery → Quoted → Contracted → Active ⇄ Paused → Closed. Each forward move
   is hard-blocked until its gate is met (e.g. Contracted → Active needs a signed agreement, a
   verified payment method and a funded retainer).
2. Nurse: Applied → Credentialing (docs uploaded) → Contract Sent (4 credentials verified) →
   Bench Approved (agreement + privacy signed; **the only assignable stage**). Bench Approved →
   Bench Hold (credential expiry or exec hold); Bench Hold → Bench Approved (full
   re-credentialing); Bench Hold → Inactive (exec). Execs may force Bench Hold / Inactive from any
   stage; a mid-episode hold lets the current shift finish and releases future assignments.
3. Timesheet: Draft → Submitted → In review → Approved; side states Exception, Held for documentation.
4. Payout: Pending → Held (with reason) → Ready → Paid, or Failed.

## Roles, portals and permissions

Every request is checked twice: by **role** (what kind of action) and by **scope** (which records).
External users are always scoped to their own records: a nurse to own profile, assigned shifts
and pay; a family to its household; a partner to its organisation's referrals.

| Capability                        | Clinical Exec                          | Ops Exec                   | Care Coord.             | Med. Asst. | Nurse                                                         | Family                 | Partner                             |
| --------------------------------- | -------------------------------------- | -------------------------- | ----------------------- | ---------- | ------------------------------------------------------------- | ---------------------- | ----------------------------------- |
| Create / work Leads and intake    | View                                   | View                       | Yes                     | Yes        | No                                                            | No                     | Submit referral                     |
| Quote and send contract           | View                                   | View                       | Yes (assigned)          | No         | No                                                            | Sign                   | No                                  |
| Edit rate table, bands, calendars | Yes (dual approval if money-affecting) | Yes                        | No                      | No         | No                                                            | No                     | No                                  |
| Approve Monday reconciliation     | Yes                                    | Backup only when delegated | No                      | No         | No                                                            | No                     | No                                  |
| Approve clinical timesheet hours  | Yes                                    | No                         | Final sign-off after    | No         | Submit own                                                    | No                     | No                                  |
| Approve non-clinical hours        | No                                     | Yes                        | Final sign-off after    | No         | Submit own                                                    | No                     | No                                  |
| Assign nurses to shifts           | View                                   | View                       | Yes (assigned episodes) | No         | View own                                                      | View first name + role | No                                  |
| Force Bench Hold / Inactive       | Yes                                    | Yes                        | No                      | No         | See own status                                                | No                     | No                                  |
| Contractor pay amounts            | Yes                                    | Yes                        | No                      | No         | Own only                                                      | No                     | No                                  |
| Family retainer and invoices      | Yes                                    | Yes                        | Read only               | No         | No                                                            | Own household          | No                                  |
| Assessment recordings             | Yes                                    | Yes                        | No                      | No         | No                                                            | No                     | No                                  |
| Patient detail level              | Operational profile, flags             | Same                       | Same                    | Same       | Display name or working ID, address, operational instructions | Own household          | Initials or masked name, milestones |
| Clinical note text                | **Never**                              | **Never**                  | **Never**               | **Never**  | **Never**                                                     | **Never**              | **Never**                           |

Billing and Auditor are restricted internal roles in the Admin portal. A family never approves
timesheets. Implement permissions as one policy module, `packages/domain/policy`, with
`can(actor, action, resource)`. API handlers call it. Tests cover every row of this table.

## Privacy and compliance boundaries

The schema must make storing clinical detail **impossible**, not just discouraged.

1. **No clinical columns.** No table may have fields for diagnoses, medications, vitals,
   allergies, labs, clinical notes or care-plan text. From the clinical record system the platform
   receives only booleans and timestamps: `carePlanCreated`, `documentationComplete`,
   questionnaire-completed.
2. **Free-text guard.** Channel messages, handoff notes and family messages are operational. Show
   a soft warning when text matches clinical keywords (configurable list) and log it. Never block
   silently.
3. **Minimum-necessary views.** Separate read models (DTOs) per portal. The nurse's patient DTO
   holds display name or working ID, service address and operational instructions only.
   Serializers **whitelist** fields, never blacklist.
4. **Partner view.** Initials or masked name plus milestone status only. Never diagnosis, money or
   nurse data.
5. **Audit everything.** Every write, every login, every view of an address or payout goes to
   `AuditLog`.
6. **Encryption.** TLS everywhere. Database and file storage encrypted at rest. Credential
   documents in private storage behind short-lived signed URLs.
7. **Consent before messaging.** SMS or email only when the matching consent flag is recorded.
8. **Go-live gate.** Real patient data is blocked until the Go-Live Gate board shows signed
   business-associate agreements with every vendor touching the data (hosting, database,
   e-signature, SMS, payments, payouts), plus clinical connection, payment merchant, payout rail,
   background-check vendor and rate seed. Enforced by `ALLOW_REAL_PHI=false`, checked at startup:
   `apps/web/next.config.ts` calls `assertPhiStartupGate` from `packages/domain/src/go-live-gate.ts`.
   The board is a stub (nothing green) until the GoLiveGate table is wired in.
9. **Legal hold.** An episode under legal hold can never be deleted. Soft delete everywhere;
   refuse hard delete when held.
