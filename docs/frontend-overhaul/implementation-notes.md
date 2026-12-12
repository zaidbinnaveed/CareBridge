# Frontend overhaul implementation notes

This document describes the earlier overhaul. See the [accepted V3 release](../release-status.md) for the current frontend.

## Delivered

- Public landing, portal entry and nurse application use the shared indigo and ivory palette, local home-nursing imagery, layered section backgrounds, staged hero transitions and once-per-load scroll reveals. The product preview is labeled as a demonstration.
- All five portal groups use `WorkspaceShell` for role-scoped navigation, breadcrumbs, account actions and responsive navigation. The existing nurse bottom bar is retained for frequent actions. Loading states share the same skeleton treatment. Notification menus link to existing alerts and work queues where those are available.
- The nurse dashboard foregrounds the next shift and onboarding actions. Schedule supports calendar, upcoming and past views. Shift and clock screens surface the existing eligibility, checklist and location responses. Credentials have status cards and drag-and-drop over the existing upload form. Timesheets, payouts, channels, profile and stage pages use the shared workspace and page hierarchy.
- Operations and Management use the shell for real intake, staffing, approvals, nurse management, finance and exception workflows. Family uses household-scoped data and Partner uses the existing masked referral milestones. Test controls retain their existing environment restrictions.
- Focus visibility, native input labels, a keyboard-dismissible mobile dialog, status announcements and reduced motion are built into the shared components. See [design system](design-system.md) and [Uiverse attributions](uiverse-attributions.md).

## Boundaries

The frontend continues to use the existing routes, server authorization, API actions and shared validation. This overhaul leaves database migrations, domain policy, integrations, Google OAuth, MFA and the Go-Live Gate in their existing working-tree state. The original public photo and system fonts required no new runtime dependencies.

Password recovery, a unified notification inbox and Phase 6 production providers depend on capabilities outside this frontend work. The UI uses existing account guidance and operational alert destinations. The visual and keyboard checks cover representative screens and common interactions. A formal WCAG 2.2 conformance audit is outside this verification.

## Verification

The screenshot test is `apps/web/e2e/frontend-overhaul.e2e.ts`. It captures the landing page, nurse sign-in, nurse dashboard, schedule, shift detail, clock, credentials, timesheets, both staff landing pages and workspace navigation at 1440×900, 1024×768 and 390×844. It also checks the nurse dashboard at 360, 768 and 1680 pixels, closing the mobile menu with Escape, focus restoration and desktop rail collapse. Screenshots write to `CAREBRIDGE_CAPTURE_DIR` when set.

The 33 captures were reviewed at all three sizes. The review led to a higher-contrast hero accent, clearer onboarding progress and a clock action earlier in the mobile layout. A separate Chromium check confirmed that the three below-fold landing sections reveal on scroll and stay visible in reduced-motion mode. The captures and gallery are in `E:/CareBridge-Frontend-QA` on the review machine.

| Check                                                                | Result                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm.cmd lint`                                                      | Passed ESLint and Prettier.                                                                                                                                                                                                                                  |
| `pnpm.cmd typecheck --concurrency=2`                                 | Passed in all six workspace packages.                                                                                                                                                                                                                        |
| `pnpm.cmd test --concurrency=2`                                      | Passed 1,026 unit and API tests.                                                                                                                                                                                                                             |
| `pnpm.cmd --filter @carebridge/web exec playwright test --workers=2` | Passed 65 desktop and mobile tests with isolated PostgreSQL. The duplicate responsive capture in the mobile project was intentionally skipped because the Chromium project exercises all requested sizes. Google coverage used synthetic test configuration. |
