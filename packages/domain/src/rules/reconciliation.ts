import { z } from 'zod';
import { localDateInZone } from '../time.ts';
import { MAX_COMMERCIAL_CENTS } from './operations.ts';

const cents = z.number().int().safe();
export const reconciliationSnapshot = z.object({
  currency: z.string().nullable(),
  excludedShifts: z.number().int().nonnegative(),
  contractorPayoutCents: cents,
  episodes: z.array(
    z.object({
      episodeId: z.uuid(),
      episodeCode: z.string(),
      walletId: z.uuid().nullable(),
      retainerBalanceCents: cents,
      spentCents: cents,
      proposedCents: cents,
      capCents: cents.nullable(),
      thresholdPct: z.number().int(),
      blockers: z.array(z.string()),
      lines: z.array(
        z.object({
          shiftId: z.uuid(),
          timesheetId: z.uuid(),
          rateSheetId: z.uuid(),
          minutes: z.number().int(),
          hourlyCents: cents,
          totalCents: cents,
        }),
      ),
    }),
  ),
});

export type ReconciliationSnapshot = z.infer<typeof reconciliationSnapshot>;

export function chargeForMinutes(hourlyCents: number, minutes: number): number | null {
  if (
    !Number.isInteger(hourlyCents) ||
    hourlyCents < 0 ||
    hourlyCents > MAX_COMMERCIAL_CENTS ||
    !Number.isInteger(minutes) ||
    minutes <= 0 ||
    minutes > 24 * 60
  )
    return null;
  const cents = Math.round((hourlyCents * minutes) / 60);
  return cents <= MAX_COMMERCIAL_CENTS ? cents : null;
}

export function weeklyRetainerSpend(
  entries: readonly {
    kind: string;
    amountCents: number;
    invoiceId: string | null;
    occurredAt: Date;
  }[],
  invoices: readonly { id: string; periodStart: Date }[],
  period: { start: string; end: string },
  timeZone: string,
): number {
  const starts = new Map(
    invoices.map((invoice) => [invoice.id, invoice.periodStart.toISOString().slice(0, 10)]),
  );
  return entries.reduce((sum, entry) => {
    if (entry.kind !== 'DRAWDOWN') return sum;
    const day =
      (entry.invoiceId ? starts.get(entry.invoiceId) : undefined) ??
      localDateInZone(entry.occurredAt, timeZone);
    return day >= period.start && day <= period.end ? sum - entry.amountCents : sum;
  }, 0);
}

export function atNteThreshold(spentCents: number, capCents: number, percent: number): boolean {
  return spentCents * 100 >= capCents * percent;
}
