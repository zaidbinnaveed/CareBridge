/**
 * Payouts: N-6.1 to N-6.3, N-2.5, BR-12.
 *
 * A payout covers one nurse and one Mon-Sun period (assumption 5). Its hold
 * reasons are computed by the domain rule and STORED (BR-12); they are
 * recomputed whenever a fact behind them changes (an approval, the
 * documentation flag, tax forms) and the stored status follows the payout
 * state machine. Releasing sends READY payouts to the payout rail; the rail's
 * settlement marks them Paid and produces the remittance PDF.
 */
import {
  localDateInZone,
  payPeriodContaining,
  payoutHoldReasons,
  timesheetPayCents,
  toNursePayoutDto,
  transitionPayout,
  type LocalDate,
  type NursePayoutDto,
  type PayoutEvent,
  type PayoutHoldReason,
  type SystemSettings,
} from '@carebridge/domain';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { renderTextPdf, type PdfLine } from '../documents/pdf.ts';
import { BlockedError, NotFoundError } from '../errors.ts';
import type { NurseProfileRow, PayoutRow, TimesheetRow } from '../records.ts';
import { dateOnly, getNurseOrThrow, localOf, requireCan, requireNurse } from './support.ts';

const OPEN: readonly PayoutRow['status'][] = ['PENDING', 'HELD', 'READY'];

const snapshot = (p: PayoutRow) => ({
  status: p.status,
  holdReasons: p.holdReasons,
  totalCents: p.totalCents,
  railReference: p.railReference,
});

async function timesheetsInPeriod(
  ctx: ServiceContext,
  nurseId: string,
  period: { start: LocalDate; end: LocalDate },
  timeZone: string,
) {
  const rows = await ctx.repos.timesheets.listByNurse(nurseId);
  const out: { t: TimesheetRow; documentationComplete: boolean }[] = [];
  for (const t of rows) {
    const shift = await ctx.repos.shifts.get(t.shiftId);
    if (!shift) continue;
    const day = localDateInZone(shift.startsAt, timeZone);
    if (day >= period.start && day <= period.end) {
      out.push({ t, documentationComplete: shift.documentationComplete });
    }
  }
  return out;
}

/** Builds or refreshes one payout; stores hold reasons and moves the status. */
async function refreshPayout(
  ctx: ServiceContext,
  nurse: NurseProfileRow,
  period: { start: LocalDate; end: LocalDate },
  settings: SystemSettings,
): Promise<PayoutRow | null> {
  const existing = await ctx.repos.payouts.findByNurseAndPeriod(nurse.id, dateOnly(period.start));
  if (existing && (!OPEN.includes(existing.status) || existing.railReference)) return existing;
  const entries = await timesheetsInPeriod(ctx, nurse.id, period, settings.businessTimeZone);
  if (entries.length === 0 || nurse.hourlyRateCents === null) return existing;

  const items = entries.map(({ t }) => ({
    timesheetId: t.id,
    amountCents: timesheetPayCents({
      hourlyRateCents: nurse.hourlyRateCents as number,
      clinicalMinutes: t.clinicalMinutes,
      nonClinicalMinutes: t.nonClinicalMinutes,
      surchargeTags: t.surchargeTags,
      multiplierPct: settings.surchargeMultiplierPct,
    }),
  }));
  const totalCents = items.reduce((sum, i) => sum + i.amountCents, 0);
  const holdReasons = payoutHoldReasons({
    taxFormsComplete: nurse.taxFormsComplete,
    timesheets: entries.map((e) => ({
      status: e.t.status,
      documentationComplete: e.documentationComplete,
    })),
  });

  const payout =
    existing ??
    (await ctx.repos.payouts.insert({
      nurseId: nurse.id,
      periodStart: dateOnly(period.start),
      periodEnd: dateOnly(period.end),
      status: 'PENDING',
      holdReasons: [],
      totalCents: 0,
      railReference: null,
      paidAt: null,
    }));
  let status = payout.status;
  const event: PayoutEvent | null =
    holdReasons.length > 0
      ? status === 'HELD'
        ? null
        : 'HOLD'
      : status === 'PENDING'
        ? 'MARK_READY'
        : status === 'HELD'
          ? 'RELEASE'
          : null;
  if (event) {
    const r = transitionPayout(status, event, { holdReasons });
    if (!r.ok) throw new BlockedError(r.reason);
    status = r.to;
  }
  await ctx.repos.payouts.replaceItems(payout.id, items);
  const updated = await ctx.repos.payouts.update(payout.id, { status, holdReasons, totalCents });
  const changed =
    !existing ||
    existing.status !== updated.status ||
    existing.totalCents !== updated.totalCents ||
    existing.holdReasons.join() !== updated.holdReasons.join();
  if (changed) {
    await audit(ctx, {
      action: existing ? 'payout.recomputed' : 'payout.created',
      entityType: 'Payout',
      entityId: payout.id,
      before: existing ? snapshot(existing) : null,
      after: { ...snapshot(updated), periodStart: period.start, items: items.length },
    });
  }
  return updated;
}

/** BR-12: re-evaluate every open payout of a nurse after a fact changed. */
export async function recomputePayoutHoldsForNurse(ctx: ServiceContext, nurseId: string) {
  const nurse = await getNurseOrThrow(ctx, nurseId);
  const settings = await loadSettings(ctx.repos);
  for (const p of await ctx.repos.payouts.listByNurse(nurseId)) {
    if (OPEN.includes(p.status) && !p.railReference) {
      await refreshPayout(
        ctx,
        nurse,
        { start: localOf(p.periodStart), end: localOf(p.periodEnd) },
        settings,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Staff: payout runs
// ---------------------------------------------------------------------------

export interface StaffPayoutDto {
  readonly id: string;
  readonly nurse: { readonly id: string; readonly displayName: string };
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly status: PayoutRow['status'];
  readonly holdReasons: readonly PayoutHoldReason[];
  readonly totalCents: number;
  readonly railReference: string | null;
  readonly paidAt: string | null;
  readonly items: number;
}

async function staffDto(ctx: ServiceContext, p: PayoutRow): Promise<StaffPayoutDto> {
  const nurse = await ctx.repos.nurses.get(p.nurseId);
  return {
    id: p.id,
    nurse: { id: p.nurseId, displayName: nurse?.displayName ?? '' },
    periodStart: localOf(p.periodStart),
    periodEnd: localOf(p.periodEnd),
    status: p.status,
    holdReasons: p.holdReasons,
    totalCents: p.totalCents,
    railReference: p.railReference,
    paidAt: p.paidAt?.toISOString() ?? null,
    items: (await ctx.repos.payouts.listItems(p.id)).length,
  };
}

export interface PayoutRunResult {
  readonly period: { readonly start: LocalDate; readonly end: LocalDate };
  readonly payouts: StaffPayoutDto[];
  /** Nurses with timesheets in the period but no hourly rate set. */
  readonly skippedNoRate: { readonly nurseId: string; readonly displayName: string }[];
  readonly currency: string | null;
}

/** Billing, Clinical Exec or Ops Exec prepare the run for one Mon-Sun period. */
export async function preparePayoutRun(ctx: ServiceContext, periodContaining: LocalDate) {
  requireCan(ctx, 'payout.prepare', {});
  return ctx.repos.transaction(async (): Promise<PayoutRunResult> => {
    const settings = await loadSettings(ctx.repos);
    const period = payPeriodContaining(periodContaining);
    const skippedNoRate: PayoutRunResult['skippedNoRate'][number][] = [];
    const payouts: StaffPayoutDto[] = [];
    for (const nurse of await ctx.repos.nurses.list()) {
      const entries = await timesheetsInPeriod(ctx, nurse.id, period, settings.businessTimeZone);
      if (entries.length === 0) continue;
      if (nurse.hourlyRateCents === null) {
        skippedNoRate.push({ nurseId: nurse.id, displayName: nurse.displayName });
        continue;
      }
      const p = await refreshPayout(ctx, nurse, period, settings);
      if (p) payouts.push(await staffDto(ctx, p));
    }
    await audit(ctx, {
      action: 'payout.run.prepared',
      entityType: 'PayoutRun',
      entityId: period.start,
      after: { period, payouts: payouts.length, skippedNoRate: skippedNoRate.length },
    });
    return { period, payouts, skippedNoRate, currency: settings.currency };
  });
}

export async function listStaffPayouts(ctx: ServiceContext, periodContaining?: LocalDate) {
  requireCan(ctx, 'pay.view', { nurseId: '' });
  const rows = await ctx.repos.payouts.list(
    periodContaining ? { periodStart: dateOnly(payPeriodContaining(periodContaining).start) } : {},
  );
  return Promise.all(rows.map((p) => staffDto(ctx, p)));
}

/** Executives release READY payouts to the payout rail (idempotent on the payout id). */
export async function releasePayouts(ctx: ServiceContext, periodContaining: LocalDate) {
  requireCan(ctx, 'payout.release', {});
  return ctx.repos.transaction(async () => {
    const settings = await loadSettings(ctx.repos);
    if (settings.currency === null) {
      throw new BlockedError(
        'The currency (SystemSetting money.currency) is not set yet: Pakistan vs US is an open question. Payouts cannot be sent until it is.',
      );
    }
    const period = payPeriodContaining(periodContaining);
    const ready = await ctx.repos.payouts.list({
      periodStart: dateOnly(period.start),
      status: ['READY'],
    });
    const out: StaffPayoutDto[] = [];
    for (const p of ready.filter((x) => !x.railReference)) {
      const payment = await ctx.integrations.payoutRail.submit({
        payoutId: p.id,
        payeeReference: `payee-${p.nurseId}`,
        amountCents: p.totalCents,
        currency: settings.currency,
      });
      const updated = await ctx.repos.payouts.update(p.id, {
        railReference: payment.railReference,
      });
      await audit(ctx, {
        action: 'payout.released',
        entityType: 'Payout',
        entityId: p.id,
        before: snapshot(p),
        after: { ...snapshot(updated), currency: settings.currency },
      });
      out.push(await staffDto(ctx, updated));
    }
    return out;
  });
}

/** Pulls settlement results from the rail: Paid (with remittance) or Failed. */
export async function syncPayoutRail(ctx: ServiceContext) {
  return ctx.repos.transaction(async () => {
    const settings = await loadSettings(ctx.repos);
    let changed = 0;
    for (const p of await ctx.repos.payouts.list({ status: ['READY'] })) {
      if (!p.railReference) continue;
      const payment = await ctx.integrations.payoutRail.getPayment(p.railReference);
      if (payment.status === 'SUBMITTED') continue;
      const event: PayoutEvent = payment.status === 'PAID' ? 'PAY' : 'FAIL';
      const r = transitionPayout(p.status, event, { holdReasons: p.holdReasons });
      if (!r.ok) continue;
      const updated = await ctx.repos.payouts.update(p.id, {
        status: r.to,
        paidAt: payment.status === 'PAID' ? (payment.settledAt ?? ctx.now()) : null,
      });
      await audit(ctx, {
        action: payment.status === 'PAID' ? 'payout.paid' : 'payout.failed',
        entityType: 'Payout',
        entityId: p.id,
        before: snapshot(p),
        after: { ...snapshot(updated), failureReason: payment.failureReason },
      });
      if (updated.status === 'PAID')
        await generateRemittance(ctx, updated, payment.currency, settings);
      changed++;
    }
    return { changed };
  });
}

/** Phase 1 only: the fake rail settles every submitted payment, then we sync. */
export async function settleFakePayoutRail(ctx: ServiceContext) {
  requireCan(ctx, 'fakeVendor.control', {});
  if (!ctx.fakes) throw new BlockedError('fake vendors are not active');
  for (const p of await ctx.repos.payouts.list({ status: ['READY'] })) {
    if (!p.railReference) continue;
    const payment = await ctx.integrations.payoutRail.getPayment(p.railReference);
    if (payment.status === 'SUBMITTED') ctx.fakes.payoutRail.simulateSettled(p.railReference);
  }
  return syncPayoutRail(ctx);
}

/** Sets a contractor's hourly rate (CE / OE). */
export async function setHourlyRate(ctx: ServiceContext, nurseId: string, hourlyRateCents: number) {
  requireCan(ctx, 'pay.rate.set', {});
  return ctx.repos.transaction(async () => {
    const nurse = await getNurseOrThrow(ctx, nurseId);
    await ctx.repos.nurses.update(nurseId, { hourlyRateCents });
    await audit(ctx, {
      action: 'nurse.hourlyRate.set',
      entityType: 'NurseProfile',
      entityId: nurseId,
      before: { hourlyRateCents: nurse.hourlyRateCents },
      after: { hourlyRateCents },
    });
    await recomputePayoutHoldsForNurse(ctx, nurseId);
    return { hourlyRateCents };
  });
}

// ---------------------------------------------------------------------------
// Remittance (N-6.3)
// ---------------------------------------------------------------------------

export function formatMoney(cents: number, currency: string | null): string {
  const amount = (cents / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return currency ? `${currency} ${amount}` : amount;
}

async function generateRemittance(
  ctx: ServiceContext,
  payout: PayoutRow,
  currency: string,
  settings: SystemSettings,
) {
  if (await ctx.repos.payouts.findRemittance(payout.id)) return;
  const nurse = await getNurseOrThrow(ctx, payout.nurseId);
  const lines: PdfLine[] = [
    { text: 'CareBridge - Remittance summary', size: 18, bold: true },
    { text: `Contractor: ${nurse.legalName}`, gapBefore: 10 },
    {
      text: `Pay period: ${localOf(payout.periodStart)} to ${localOf(payout.periodEnd)} (Mon-Sun)`,
    },
    {
      text: `Paid on: ${payout.paidAt ? localDateInZone(payout.paidAt, settings.businessTimeZone) : '-'}`,
    },
    { text: `Payment reference: ${payout.railReference ?? '-'}` },
    { text: 'Shift date', bold: true, gapBefore: 14, right: 'Amount' },
  ];
  for (const item of await ctx.repos.payouts.listItems(payout.id)) {
    const t = await ctx.repos.timesheets.get(item.timesheetId);
    const shift = t ? await ctx.repos.shifts.get(t.shiftId) : null;
    const day = shift ? localDateInZone(shift.startsAt, settings.businessTimeZone) : '-';
    const hours = t ? ((t.clinicalMinutes + t.nonClinicalMinutes) / 60).toFixed(2) : '0';
    const tags =
      t && t.surchargeTags.length ? ` (${t.surchargeTags.join(', ').toLowerCase()})` : '';
    lines.push({
      text: `${day}   ${hours} h${tags}`,
      right: formatMoney(item.amountCents, currency),
    });
  }
  lines.push({
    text: 'Total',
    bold: true,
    gapBefore: 8,
    right: formatMoney(payout.totalCents, currency),
  });
  lines.push({
    text: 'This summary contains pay information only. Keep it for your records.',
    size: 9,
    gapBefore: 20,
  });
  const pdf = renderTextPdf(`Remittance ${localOf(payout.periodStart)}`, lines);
  const storageKey = `remittances/${payout.nurseId}/${payout.id}.pdf`;
  await ctx.integrations.fileStorage.putObject({
    key: storageKey,
    body: pdf,
    contentType: 'application/pdf',
  });
  const row = await ctx.repos.payouts.insertRemittance({
    payoutId: payout.id,
    storageKey,
    generatedAt: ctx.now(),
  });
  await audit(ctx, {
    action: 'remittance.generated',
    entityType: 'Remittance',
    entityId: row.id,
    after: { payoutId: payout.id },
  });
}

// ---------------------------------------------------------------------------
// Nurse (N-6.1 to N-6.3): views of pay are audited (privacy #5)
// ---------------------------------------------------------------------------

async function nurseDto(ctx: ServiceContext, p: PayoutRow): Promise<NursePayoutDto> {
  return toNursePayoutDto({
    ...p,
    items: await ctx.repos.payouts.listItems(p.id),
    remittance: await ctx.repos.payouts.findRemittance(p.id),
  });
}

export async function listMyPayouts(ctx: ServiceContext) {
  const nurse = await requireNurse(ctx);
  requireCan(ctx, 'pay.view', { nurseId: nurse.id });
  const settings = await loadSettings(ctx.repos);
  const rows = await ctx.repos.payouts.listByNurse(nurse.id);
  await ctx.repos.transaction(() =>
    audit(ctx, {
      action: 'payout.list.viewed',
      entityType: 'NurseProfile',
      entityId: nurse.id,
      after: { count: rows.length },
    }),
  );
  return {
    currency: settings.currency,
    payouts: await Promise.all(rows.map((p) => nurseDto(ctx, p))),
  };
}

export async function getMyRemittancePdf(ctx: ServiceContext, payoutId: string) {
  const nurse = await requireNurse(ctx);
  const payout = await ctx.repos.payouts.get(payoutId);
  if (!payout || payout.nurseId !== nurse.id) throw new NotFoundError('payout not found');
  requireCan(ctx, 'pay.view', { nurseId: payout.nurseId });
  const remittance = await ctx.repos.payouts.findRemittance(payout.id);
  if (!remittance) throw new NotFoundError('no remittance for this payout yet');
  const object = await ctx.integrations.fileStorage.getObject(remittance.storageKey);
  if (!object) throw new NotFoundError('remittance file missing');
  await ctx.repos.transaction(() =>
    audit(ctx, {
      action: 'remittance.downloaded',
      entityType: 'Remittance',
      entityId: remittance.id,
      after: { payoutId },
    }),
  );
  return {
    body: object.body,
    filename: `remittance-${localOf(payout.periodStart)}.pdf`,
  };
}
