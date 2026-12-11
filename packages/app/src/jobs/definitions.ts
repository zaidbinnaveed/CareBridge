/**
 * The Phase 1 background jobs. Schedules are in the business time zone.
 *   credential-expiry   nightly: BR-3, BR-14, N-2.3 (60/30/14-day alerts, auto Bench Hold,
 *                       release of future assignments, re-staffing Tasks)
 *   payout-run          Mondays: prepare the payout run for the Mon-Sun week just ended
 *                       (release stays an executive decision)
 *   payout-rail-sync    every 15 min: settlement results from the payout rail
 *   documentation-sync  every 15 min: documentation-complete flags (BR-11)
 */
import { addDays, localDateInZone } from '@carebridge/domain';
import { loadSettings } from '../context.ts';
import { runCredentialExpiryReview } from '../services/credential-expiry.ts';
import { preparePayoutRun, syncPayoutRail } from '../services/payouts.ts';
import { checkCurrentNte, prepareWeek, previousPeriod } from '../services/reconciliation.ts';
import { syncPendingDocumentation } from '../services/timesheets.ts';
import type { JobDefinition, JobScheduler } from './scheduler.ts';

export const credentialExpiryJob: JobDefinition<{ nurseIds?: readonly string[] }> = {
  name: 'credential-expiry',
  description: 'Credential expiry alerts (60/30/14 days) and automatic Bench Hold on expiry',
  schedule: { kind: 'daily', at: '00:15' },
  run: (ctx, params) =>
    runCredentialExpiryReview(ctx, params.nurseIds ? { nurseIds: params.nurseIds } : {}),
};

export const payoutRunJob: JobDefinition = {
  name: 'payout-run',
  description: 'Prepare payouts for the Monday-Sunday week that just ended',
  schedule: { kind: 'weekly', weekday: 1, at: '06:00' },
  run: async (ctx) => {
    const settings = await loadSettings(ctx.repos);
    const yesterday = addDays(localDateInZone(ctx.now(), settings.businessTimeZone), -1);
    const r = await preparePayoutRun(ctx, yesterday);
    return { period: r.period, payouts: r.payouts.length, skippedNoRate: r.skippedNoRate.length };
  },
};

export const payoutRailSyncJob: JobDefinition = {
  name: 'payout-rail-sync',
  description: 'Fetch settlement results from the payout rail',
  schedule: { kind: 'every', minutes: 15 },
  run: (ctx) => syncPayoutRail(ctx),
};

export const documentationSyncJob: JobDefinition = {
  name: 'documentation-sync',
  description: 'Fetch documentation-complete flags from the clinical record system',
  schedule: { kind: 'every', minutes: 15 },
  run: (ctx) => syncPendingDocumentation(ctx),
};

export function registerPhase1Jobs(scheduler: JobScheduler): void {
  for (const job of [credentialExpiryJob, payoutRunJob, payoutRailSyncJob, documentationSyncJob]) {
    scheduler.register(job as JobDefinition<never>);
  }
}

export function registerPhase3Jobs(scheduler: JobScheduler): void {
  scheduler.register({
    name: 'monday-reconciliation',
    description: 'Prepare the preceding Monday-Sunday reconciliation for executive review',
    schedule: { kind: 'weekly', weekday: 1, at: '06:15' },
    run: async (ctx) => {
      const draft = await prepareWeek(ctx, await previousPeriod(ctx));
      return { id: draft.id, start: draft.start, end: draft.end, status: draft.status };
    },
  });
  scheduler.register({
    name: 'weekly-nte-monitor',
    description: 'Create an Operations task when approved hours reach a weekly NTE threshold',
    schedule: { kind: 'every', minutes: 15 },
    run: (ctx) => checkCurrentNte(ctx),
  });
}
