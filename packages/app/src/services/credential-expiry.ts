/**
 * Nightly credential review: BR-3, BR-14, N-2.3, N-2.4.
 *
 * For every nurse: age credential statuses (Verified -> Expiring -> Expired)
 * in the business time zone, record and send the 60 / 30 / 14-day alerts once
 * per credential per threshold (in portal always; by email only with
 * consent), and move a Bench Approved nurse with an expired credential to
 * Bench Hold (which releases future assignments and creates the
 * credential-impact and re-staffing Tasks, BR-4).
 *
 * `now` is a parameter so the job can be time-travelled in tests.
 */
import { credentialAlertsDue, nightlyCredentialReview, type SentAlert } from '@carebridge/domain';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { applyNurseEvent } from './nurse-stage.ts';
import { credentialFacts, localOf } from './support.ts';

export interface CredentialReviewSummary {
  readonly asOf: string;
  readonly statusChanges: number;
  readonly alertsRecorded: number;
  readonly emailsSent: number;
  readonly movedToBenchHold: string[];
}

export async function runCredentialExpiryReview(
  ctx: ServiceContext,
  /** Tests only: limit the run to some nurses (time travel must not disturb others). */
  options: { readonly nurseIds?: readonly string[] } = {},
): Promise<CredentialReviewSummary> {
  const settings = await loadSettings(ctx.repos);
  const now = ctx.now();
  const tz = settings.businessTimeZone;
  const window = Math.max(...settings.credentialAlertThresholdsDays);
  let statusChanges = 0;
  let alertsRecorded = 0;
  let emailsSent = 0;
  const moved: string[] = [];

  for (const nurse of await ctx.repos.nurses.list()) {
    if (nurse.deletedAt) continue;
    if (options.nurseIds && !options.nurseIds.includes(nurse.id)) continue;
    // One transaction per nurse: a failure for one nurse never blocks the others.
    await ctx.repos.transaction(async () => {
      const creds = await ctx.repos.credentials.listByNurse(nurse.id);
      const review = nightlyCredentialReview(nurse, creds.map(credentialFacts), now, tz, window);
      for (const u of review.statusUpdates) {
        const before = creds.find((c) => c.id === u.credentialId);
        await ctx.repos.credentials.update(u.credentialId, { status: u.to });
        await audit(ctx, {
          action: 'credential.status.aged',
          entityType: 'Credential',
          entityId: u.credentialId,
          before: { status: before?.status },
          after: { status: u.to },
        });
        statusChanges++;
      }

      const account = await ctx.repos.portalAccounts.get(nurse.portalAccountId);
      for (const c of await ctx.repos.credentials.listByNurse(nurse.id)) {
        const sent: SentAlert[] = (await ctx.repos.credentials.listAlerts(c.id)).map((a) => ({
          threshold: a.threshold,
          expiresOn: localOf(a.expiresOn),
        }));
        const due = credentialAlertsDue(
          credentialFacts(c),
          sent,
          now,
          tz,
          settings.credentialAlertThresholdsDays,
        );
        for (const threshold of due.record) {
          const row = await ctx.repos.credentials.insertAlert({
            credentialId: c.id,
            threshold,
            expiresOn: c.expiresOn as Date,
            sentAt: now,
          });
          await audit(ctx, {
            action: 'credential.alert.recorded',
            entityType: 'CredentialAlert',
            entityId: row.id,
            after: {
              credentialId: c.id,
              type: c.type,
              threshold,
              notified: threshold === due.notify,
            },
          });
          alertsRecorded++;
        }
        if (due.notify !== null && account) {
          const result = await ctx.integrations.messenger.email(
            {
              to: account.email,
              subject: `Your ${c.type} credential expires in ${due.notify} days or less`,
              text: `Your ${c.type} credential expires on ${localOf(c.expiresOn as Date)}. Upload a renewed document in the CareBridge nurse portal before then to stay on the bench.`,
            },
            { emailConsent: account.emailConsent, smsConsent: account.smsConsent },
          );
          if (result.sent) emailsSent++;
        }
      }

      if (review.moveToBenchHold) {
        // BR-3 (+ BR-4 inside applyNurseEvent): Bench Hold, releases, Tasks.
        await applyNurseEvent(ctx, nurse.id, 'CREDENTIAL_EXPIRED');
        moved.push(nurse.id);
      }
    });
  }
  return {
    asOf: now.toISOString(),
    statusChanges,
    alertsRecorded,
    emailsSent,
    movedToBenchHold: moved,
  };
}
