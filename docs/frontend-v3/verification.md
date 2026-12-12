# CareBridge V3 verification

This document records the reconstruction audit and its evidence. The [accepted release report](../release-status.md) records the subsequent signup changes, release verification, and remaining work.

## Preview

The verified homepage is `http://127.0.0.1:3000/` on the in-memory development server. Evidence was captured from running Next.js routes in Chromium using synthetic fixtures.

| Artifact                | Evidence                                                                                                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Original homepage       | [Baseline](evidence/screenshots/baseline-home.png)                                                                                                                                                                                                           |
| Reconstructed homepage  | [Full desktop](evidence/screenshots/homepage-desktop.png), [1440 × 900](evidence/screenshots/homepage-1440x900.png), [390 px full mobile](evidence/screenshots/homepage-mobile-390.png)                                                                      |
| Product selection       | [Credential view](evidence/screenshots/interactive-showcase.png), [homepage tour](evidence/motion/homepage-tour.webm)                                                                                                                                        |
| Motion                  | [Homepage entrance, artwork, scrolling and feature transitions](evidence/motion/homepage-tour.webm), [mobile drawer](evidence/motion/mobile-navigation.webm), [checkbox, toggle, workflow, loading and sidebar](evidence/motion/component-interactions.webm) |
| Brand                   | [Application ICO resource rendered in Chromium](evidence/screenshots/favicon-browser.png), [nurse sign-in](evidence/screenshots/nurse-sign-in.png)                                                                                                           |
| Authenticated workspace | [Desktop](evidence/screenshots/nurse-dashboard-1440.jpg), [mobile](evidence/screenshots/nurse-dashboard-390.jpg), [roster](evidence/screenshots/admin-nurse-roster.jpg)                                                                                      |

Chromium loaded the ICO, three PNG sizes and SVG application icon links. The nurse PWA regression verified the manifest, installable icon responses and service worker scope. The browser icon evidence depicts the application’s served ICO resource.

## Checks

- Baseline `pnpm.cmd test` passed in memory mode. Baseline lint flagged formatting in `docs/frontend-overhaul/implementation-notes.md`.
- The reconstructed frontend’s production build passed before the final profile, approval timeline and motion refinements. Final TypeScript checks passed.
- Memory unit, domain, integration and API checks passed 1,026 tests and skipped eight PostgreSQL-dependent cases.
- The production-optimized browser build with in-memory fixtures passed 66 tests across Chromium desktop and mobile emulation, with four configured skips. Coverage included passwords, MFA, role and record scoping, credentials, schedule, location exceptions, checklists, timesheet approvals, payouts, Phase 2 intake, Phase 3 reconciliation and the family/partner flow. Browser scenarios for Google configuration skipped in that run. Google-path unit and API tests ran in the memory suite.
- The dedicated synthetic workflow capture passed. The family and referral workflow also passed on a fresh in-memory server with screenshot capture enabled. Its earlier rerun against a reused fixture server was refused because that care week had already been reconciled.
- The final homepage browser regressions passed again after the last motion and content changes. The actual homepage fit 360 × 800, 390 × 844, 768 × 1024, 1024 × 768, 1440 × 900 and 1920 × 1080. The existing browser suite also checked representative authenticated screens across viewport sizes and the nurse flows at 380 px.
- Axe Core WCAG scans on the desktop and mobile homepage, nurse sign-in, mobile application and staff roster returned zero violations in the scanned states. Keyboard navigation, focus return and reduced motion were tested separately. Formal accessibility conformance remains unverified.
- The Postgres-integrated test and default E2E runs were interrupted by exhausted Windows storage. Windows reported ENOSPC and PostgreSQL reported a WAL sync error before the Docker engine became unavailable. Compression and selective cleanup of generated build caches recovered sufficient space for the in-memory checks and captures. PostgreSQL results remain unverified.

## Architecture and gates

The protected tracked diff is byte-identical to the baseline for API handlers, web server helpers, app services, domain, data schema, migrations and integration adapters. Pre-existing Google auth changes were preserved. Captures used synthetic data and `ALLOW_REAL_PHI=false`.

| Gate                      | Result                                                                                                                                                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Reconstruction         | Partial. All route groups use the V3 presentation layer. Several staff, family and referral screens retain existing route-level content compositions.                                                      |
| B. Creative direction     | Browser evidence captured for the new homepage, gradient showcase and editorial section. The Vibrant archive image was reviewed through the Lapa CDN after the archive page presented an access challenge. |
| C. Components             | Twelve source adaptations integrated. Some production loading variants, upload interaction states and tooltip checks have partial browser coverage.                                                        |
| D. Motion                 | Verified techniques are recorded above. The decorative motion switch and media preference were exercised.                                                                                                  |
| E. Functionality          | In-memory workflows passed. PostgreSQL-backed verification and live-provider browser verification remain open.                                                                                             |
| F. Technical verification | Browser, responsive, asset, type and fixture evidence exists. The final production build passed. PostgreSQL verification remains open.                                                                     |

## Local execution

From the workspace root in PowerShell, use the configured local services with:

```powershell
$env:ALLOW_REAL_PHI = 'false'
pnpm.cmd --filter @carebridge/web dev --hostname 127.0.0.1 --port 3000
```

For an isolated in-memory preview without PostgreSQL, run:

```powershell
node -e "const {spawnSync}=require('node:child_process');process.exit(spawnSync(process.execPath,['scripts/serve.ts','dev','--hostname','127.0.0.1','--port','3000'],{cwd:'apps/web',stdio:'inherit',env:{...process.env,DATABASE_URL:'',ALLOW_REAL_PHI:'false'}}).status ?? 1)"
```
