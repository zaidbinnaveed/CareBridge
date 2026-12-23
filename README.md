# CareBridge

CareBridge coordinates home nursing across five portals. Nurses, operations staff, administrators, families and referral partners share one scheduling system with role-based access and an audit log. Clinical records remain in a separate system.

[Run the local demo](#run-the-local-demo) · [Implementation report](docs/implementation-report.md) · [Project plan](docs/master-plan.md)

## Project status · December 23, 2026

**On GitHub:** Phases 1–5 are implemented with the accepted V3 frontend. Phase 6 covers live integrations and production readiness.

**In local development:** V4 unifies navigation across the five portals. The application changes and two database migrations for referral addresses and map pins are pending release.

### V4 preview

Start at the [CareBridge landing page](http://localhost:3000/) in a local V4 build.

1. Choose **Sign in** to find the appropriate sign-in screen, or **Workspaces** to resume an existing session.
2. The workspace home at `/workspaces` checks active sessions and staff permissions before showing dashboard links. Admin and Operations share a staff session. Nursing, Patient & Family, and Referral Partners each require their own session.
3. Use **Switch workspace** in the sidebar or mobile menu to change workspaces. Select the **CareBridge** logo to return to the landing page.

The preview also adds full service addresses to partner referrals. After a typing pause, the form sends the address to Google Maps to display a dark map with a pin. Partners can correct the pin with coordinates. Staff confirm postal coverage during intake. Use fictional addresses for testing.

All 38 signed-in pages passed local HTTP checks. TypeScript, lint, and formatting checks also passed. Browser interaction tests, screenshots, and a full production build remain pending.

## Accepted frontend

The December 2026 V3 frontend includes a rebuilt public homepage, responsive portal navigation, shared authentication screens, and updated nurse onboarding, scheduling, timesheets, payments, and profile views. Nurse applications use the legal name as the team-facing name and support password signup or verified Google signup. Both routes require a CareBridge authenticator before portal access.

[Desktop preview](docs/frontend-v3/evidence/screenshots/homepage-1440x900.png) · [Mobile preview](docs/frontend-v3/evidence/screenshots/homepage-mobile-390.png) · [Work completed and remaining](docs/release-status.md) · [Frontend verification](docs/frontend-v3/verification.md)

## Implemented

| Phase                                   | Workflow                                                                                                                                                                                                                                                                           |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 - Foundation and Nursing Professional | Application, email verification, MFA, credential review, bench eligibility, scheduling, geofenced shift work, timesheet approval, simulated payouts, and remittance PDFs.                                                                                                          |
| 2 - Operations                          | Lead intake and business-hours callbacks, coordinator handoff, external assessment flags, complexity bands, quote versions, signed rate sheets and change orders, simulated retainer funding, and episode activation. Operations assignments appear in the Phase 1 nurse schedule. |
| 3 - Admin and Management                | Management dashboard, Monday reconciliation, executive approvals, signed-rate and NTE checks, invoice reports, configuration, and staff account administration.                                                                                                                    |
| 4 - Patient and Family                  | Household-scoped care status and schedules, agreement and change-order signing, retainer deposits and invoices, weekly cap decisions, and messages with the care coordinator.                                                                                                      |
| 5 - Referral Partner                    | Organization-scoped referral submission, initials-only milestones, admission outcomes, and four non-monetary points tiers. Partner submissions enter the Phase 2 callback queue.                                                                                                   |

The Phase 5 baseline recorded 1,017 unit and API tests, 255 PostgreSQL tests, and 62 desktop and mobile browser tests. The combined browser workflow starts with a partner referral and follows Operations intake, family signing and funding, nursing assignments and timekeeping, executive reconciliation, and household invoicing. The [release status report](docs/release-status.md#verification) distinguishes that baseline from checks run for the accepted frontend. [Phase 5 release checklist](docs/phase-5-report.md)

Read the [Phases 1 and 2 integration report](docs/implementation-report.md), [Phase 3 report](docs/phase-3-report.md), [Phases 1–3 checklist](docs/phases-1-3-checklist.md), and the [Phase 4 plan](docs/phase-4-plan.md) and [implementation report](docs/phase-4-report.md). The [master implementation plan](docs/carebridge-master-plan.pdf) covers all six phases.

## Run the local demo

Use Node 24, pnpm 12.23.0, and Docker Desktop. Follow the [local setup instructions](docs/progress.md#local-testing), then open [CareBridge](http://localhost:3000/). For an existing CareBridge database, apply outstanding migrations with `pnpm.cmd --filter @carebridge/db migrate:deploy` before starting the updated application. An [in-memory frontend preview](docs/frontend-v3/verification.md#local-execution) is available when PostgreSQL is unavailable.

- [Nurse sign-up](http://localhost:3000/nurse/sign-up) and [nurse sign-in](http://localhost:3000/nurse/sign-in)
- [Operations sign-in](http://localhost:3000/ops/sign-in), [Leads](http://localhost:3000/ops/leads), and [Episodes of Care](http://localhost:3000/ops/episodes)
- [Management sign-in](http://localhost:3000/admin/sign-in), [Dashboard](http://localhost:3000/admin/dashboard), and [Reconciliation](http://localhost:3000/admin/reconciliation)
- [Family sign-in](http://localhost:3000/family/sign-in). In the Operations episode, the assigned coordinator provisions the primary payer under **Family access**. The payer signs in and enrolls an authenticator.
- [Referral Partner sign-in](http://localhost:3000/partner/sign-in). An Operations Executive creates the organization and provisions its contacts under [Referral partners in Admin](http://localhost:3000/admin/partners). Each contact enrolls an authenticator at first sign-in.
- [Mailpit demo inbox](http://localhost:8025/) for local verification emails

## Sign in with Google

Configure a Google OAuth web client and set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `APP_BASE_URL` on the server. Register the exact callback URL, such as `http://localhost:3000/api/auth/google/callback` locally or `https://your-domain.example/api/auth/google/callback` for production. [Google OpenID Connect setup](https://developers.google.com/identity/openid-connect/openid-connect)

Nurses can create a new account using a verified Gmail or Google Workspace address, then complete their application and enroll a CareBridge authenticator. Existing nurse, staff, family, and partner users can use Google after they have enrolled their CareBridge authenticator. Provisioned roles and portal access continue to come from CareBridge.

## Roadmap

Phase 6 covers live vendor integrations, production security and recovery checks, and go-live approval. Use fictional data for local and staging checks with `ALLOW_REAL_PHI=false`. See the [remaining work](docs/release-status.md#remaining-work), [Phase 6 proposal](docs/phase-6-plan.md), and [deployment identity and email notes](docs/phase-1-report.md#deployment-identity-and-email).
