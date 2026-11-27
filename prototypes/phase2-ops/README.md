# CareBridge — Phase 2 Operations MVP

**Synthetic-data-only, isolated prototype. Not a production healthcare system.** Phase 1 was not present in the remote repository at implementation time. This folder is designed to be merged into the team monorepo later rather than establishing a competing production database.

## Windows quick start

From the repository root in PowerShell:

```powershell
cd prototypes/phase2-ops
pnpm install
pnpm test
pnpm dev
```

Open http://localhost:3000/ops. Node 22.15+ is recommended (the test script uses Node's experimental TypeScript stripping). If another server is using port 3000, use the URL printed by Next.js. Do not input real patient data. No Docker, database installation, or environment secrets required. To check production compilation, stop the dev server with Ctrl+C and run `pnpm typecheck` and `pnpm build`.

## Demonstration

1. Choose Medical Assistant using the demo role selector.
2. Create a new synthetic lead, mark screening complete, record the external RN assessment flag and a complexity band.
3. Switch to Care Coordinator; reopen the episode from Episodes of care.
4. Generate a quotation. Example: RN, 40 hours/week, $4,000 NTE cap. Create another version if desired.
5. Send agreement, simulate external signature; the current rate sheet is locked.
6. Attempt activation without funding: the server rejects it. Simulate payment/retainer funding and the external care-plan flag. Activate.
7. Assign a Bench Approved nurse to an 8–16 hour shift; overlapping shifts and ineligible nurses are rejected.
8. Explore Tasks, Schedule, operational messages and Timesheets; the seed contains example approvals and a documentation hold.
9. Audit activity shows actions by the selected demo role. Refresh the page to see that data persists.

The demo actor selector is **not authentication**. The fake vendor buttons are test harness controls, not actual family signatures, payment writes by coordinators, or clinical care plans. Everything is synthetic. There are no clinical content fields. Keyword filtering is only a heuristic; it cannot guarantee absence of clinical content in free text.

## Data reset

Stop the server. From this directory, run `Remove-Item -Recurse -Force .demo-data` in PowerShell (if the directory exists), then restart. Seed records will regenerate. Do not commit `.demo-data`, `.env`, `.next` or `node_modules`.

## Code map

- `app/ops/[[...section]]/`: Operations routes and UI.
- `app/api/ops/route.ts`: server-side command endpoint and demo-role cookie.
- `lib/domain.ts`: pure business rules and role/scope checks.
- `lib/service.ts`: application commands, scoped views and audit records.
- `lib/integrations.ts`: synthetic integration boundary.
- `lib/store.ts`: local JSON file persistence for a single-process demo.
- `lib/seed.ts`: synthetic example data, rates and timesheets.
- `tests/domain.test.ts`: executable Node tests for critical rules.

See `../../docs/phase-2-progress.md` for known limitations, integration work and verification status.
