import {
  addDays,
  atNteThreshold,
  chargeForMinutes,
  estimateSchema,
  localDateInZone,
  MAX_COMMERCIAL_CENTS,
  payPeriodContaining,
  reconciliationSnapshot,
  retainerBalanceCents,
  weeklyRetainerSpend,
  type LocalDate,
  type ReconciliationSnapshot,
} from '@carebridge/domain';
import type { ReconciliationDraft } from '@carebridge/db';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { BlockedError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import type { EpisodeRow, ShiftRow } from '../records.ts';
import { currentStaffContext, dateOnly, localOf, requireCan, requireStaff } from './support.ts';
import { createTask } from './tasks.ts';
import { signedCommercialSheets } from './operations-commercial.ts';

type Period = ReturnType<typeof payPeriodContaining>;
type EpisodeReview = ReconciliationSnapshot['episodes'][number];

export async function previousPeriod(ctx: ServiceContext) {
  const { businessTimeZone } = await loadSettings(ctx.repos);
  return addDays(payPeriodContaining(localDateInZone(ctx.now(), businessTimeZone)).start, -7);
}

async function reviewEpisode(
  ctx: ServiceContext,
  episode: EpisodeRow,
  shifts: ShiftRow[],
  period: Period,
  currency: string | null,
  threshold: number,
  pendingExceptions: ReadonlySet<string>,
): Promise<EpisodeReview> {
  const ops = ctx.repos.operations;
  const [[wallet], [cap], sheets, agreements, orders, invoices] = await Promise.all([
    ops.wallets.find({ episodeId: episode.id }),
    ops.caps.find({ episodeId: episode.id, weekStart: dateOnly(period.start) }),
    ops.sheets.find({ episodeId: episode.id }),
    ops.agreements.find({ episodeId: episode.id, status: 'SIGNED' }),
    ops.changeOrders.find({ episodeId: episode.id, status: 'SIGNED' }),
    ctx.repos.management.invoices.find({ episodeId: episode.id }),
  ]);
  const quoteIds = (await ops.quotes.find({ episodeId: episode.id })).map((quote) => quote.id);
  const versions = (
    await Promise.all(quoteIds.map((quoteId) => ops.versions.find({ quoteId })))
  ).flat();
  const signed = signedCommercialSheets(sheets, versions, agreements, orders);
  const termsAtPeriodEnd = signed.find(
    ({ signedAt }) => localDateInZone(signedAt, episode.timeZone) <= period.end,
  );
  const entries = wallet ? await ops.ledger.find({ walletId: wallet.id }) : [];
  const row: EpisodeReview = {
    episodeId: episode.id,
    episodeCode: episode.episodeCode,
    walletId: wallet?.id ?? null,
    retainerBalanceCents: retainerBalanceCents(entries),
    spentCents: weeklyRetainerSpend(entries, invoices, period, episode.timeZone),
    proposedCents: 0,
    capCents: cap?.capCents ?? termsAtPeriodEnd?.version.weeklyNteCents ?? null,
    thresholdPct: cap?.notifyThresholdPct ?? threshold,
    blockers: [],
    lines: [],
  };
  for (const shift of shifts.sort(
    (a, b) => +a.startsAt - +b.startsAt || a.id.localeCompare(b.id),
  )) {
    const timesheet = await ctx.repos.timesheets.findByShift(shift.id);
    const label =
      localDateInZone(shift.startsAt, episode.timeZone) + ' ' + shift.roleTier + ' shift';
    if (pendingExceptions.has(shift.id)) {
      row.blockers.push(label + ' has a pending geolocation exception');
      continue;
    }
    if (
      shift.status !== 'COMPLETED' ||
      !timesheet ||
      timesheet.status !== 'APPROVED' ||
      !shift.documentationComplete
    ) {
      row.blockers.push(label + ' requires completed documentation and approved hours');
      continue;
    }
    const sheet = signed.find(({ signedAt }) => signedAt <= shift.startsAt)?.sheet;
    const terms = estimateSchema.safeParse(sheet?.lines);
    if (
      !sheet ||
      !terms.success ||
      terms.data.currency !== currency ||
      terms.data.tier !== shift.roleTier
    ) {
      row.blockers.push(label + ' has no compatible signed service rate at the start of work');
      continue;
    }
    const minutes = timesheet.clinicalMinutes + timesheet.nonClinicalMinutes;
    const totalCents = chargeForMinutes(terms.data.hourlyCents, minutes);
    if (totalCents === null) {
      row.blockers.push(label + ' has invalid approved minutes or charge');
      continue;
    }
    row.lines.push({
      shiftId: shift.id,
      timesheetId: timesheet.id,
      rateSheetId: sheet.id,
      minutes,
      hourlyCents: terms.data.hourlyCents,
      totalCents,
    });
    row.proposedCents += totalCents;
  }
  if (row.proposedCents > 0) {
    if (!wallet || row.retainerBalanceCents < row.proposedCents)
      row.blockers.push('Funded retainer does not cover the proposed invoice');
    if (row.capCents === null) row.blockers.push('No signed weekly not-to-exceed cap');
    else if (row.spentCents + row.proposedCents > row.capCents)
      row.blockers.push('Proposed charges exceed the signed weekly not-to-exceed cap');
    if (row.proposedCents > MAX_COMMERCIAL_CENTS)
      row.blockers.push('Proposed invoice exceeds the supported amount');
    if (
      invoices.some(
        (invoice) => +invoice.periodStart === +dateOnly(period.start) && invoice.status !== 'VOID',
      )
    ) {
      row.blockers.push('An invoice already exists for this episode and week');
    }
  }
  return row;
}

async function snapshot(ctx: ServiceContext, period: Period): Promise<ReconciliationSnapshot> {
  const settings = await loadSettings(ctx.repos);
  const ops = ctx.repos.operations;
  const [leads, shifts, payouts, geoExceptions] = await Promise.all([
    ops.leads.find({ deletedAt: null }),
    ctx.repos.shifts.list({
      from: dateOnly(addDays(period.start, -1)),
      to: dateOnly(addDays(period.end, 2)),
    }),
    ctx.repos.payouts.list({ periodStart: dateOnly(period.start) }),
    ctx.repos.geoExceptions.list({ status: 'PENDING' }),
  ]);
  const managed = new Set(leads.flatMap((lead) => (lead.episodeId ? [lead.episodeId] : [])));
  const pendingExceptions = new Set(geoExceptions.map((row) => row.shiftId));
  const groups = new Map<string, ShiftRow[]>();
  let excludedShifts = 0;
  for (const shift of shifts) {
    if (
      !['COMPLETED', 'IN_PROGRESS'].includes(shift.status) &&
      (shift.status !== 'SCHEDULED' || !pendingExceptions.has(shift.id))
    )
      continue;
    const date = localDateInZone(shift.startsAt, settings.businessTimeZone);
    if (date < period.start || date > period.end) continue;
    if (!managed.has(shift.episodeId)) {
      excludedShifts++;
      continue;
    }
    const group = groups.get(shift.episodeId) ?? [];
    group.push(shift);
    groups.set(shift.episodeId, group);
  }
  const episodes = await Promise.all(
    [...groups].map(async ([episodeId, worked]) => {
      const view = await ctx.repos.episodes.get(episodeId);
      if (!view) throw new NotFoundError('Worked episode record is missing');
      return reviewEpisode(
        ctx,
        view.episode,
        worked,
        period,
        settings.currency,
        settings.nteNotifyThresholdPct,
        pendingExceptions,
      );
    }),
  );
  return {
    currency: settings.currency,
    excludedShifts,
    contractorPayoutCents: payouts.reduce((sum, payout) => sum + payout.totalCents, 0),
    episodes: episodes.sort((a, b) => a.episodeCode.localeCompare(b.episodeCode)),
  };
}

function dto(row: ReconciliationDraft, reviewer: string | null = null) {
  return {
    id: row.id,
    start: localOf(row.periodStart),
    end: localOf(row.periodEnd),
    status: row.status,
    preparedAt: row.preparedAt,
    approvedAt: row.approvedAt,
    reviewer,
    summary: reconciliationSnapshot.nullable().parse(row.summary),
  };
}

export async function listReconciliations(ctx: ServiceContext) {
  requireStaff(ctx);
  requireCan(ctx, 'management.view', {});
  const rows = (await ctx.repos.management.reconciliations.find({})).sort(
    (a, b) => +b.periodStart - +a.periodStart,
  );
  await audit(ctx, {
    action: 'reconciliation.viewed',
    entityType: 'ReconciliationDraft',
    entityId: null,
    after: { periods: rows.length },
  });
  return Promise.all(
    rows.map(async (row) => {
      const reviewer = row.approvedById ? await ctx.repos.staffUsers.get(row.approvedById) : null;
      return dto(row, reviewer ? reviewer.firstName + ' ' + reviewer.lastName : null);
    }),
  );
}

export async function prepareWeek(ctx: ServiceContext, date: LocalDate) {
  requireCan(ctx, 'reconciliation.prepare', {});
  return ctx.repos.transaction(async () => {
    if (ctx.principal.kind !== 'system')
      requireCan((await currentStaffContext(ctx)).context, 'reconciliation.prepare', {});
    const { businessTimeZone } = await loadSettings(ctx.repos);
    const period = payPeriodContaining(date);
    if (period.end >= localDateInZone(ctx.now(), businessTimeZone))
      throw new BlockedError('Choose a finished Monday-Sunday period');
    const table = ctx.repos.management.reconciliations;
    const periodStart = dateOnly(period.start);
    const [existing] = await table.find({ periodStart });
    if (existing?.status === 'APPROVED') return dto(existing);
    if (existing && ctx.principal.kind === 'system') return dto(existing);
    const summary = await snapshot(ctx, period);
    const fields = {
      summary,
      preparedAt: ctx.now(),
      status: 'DRAFT' as const,
      approvedById: null,
      approvedAt: null,
    };
    const result = existing
      ? await table.update(existing.id, fields)
      : await table.insert({ ...fields, periodStart, periodEnd: dateOnly(period.end) });
    await audit(ctx, {
      action: 'reconciliation.prepared',
      entityType: 'ReconciliationDraft',
      entityId: result.id,
      before: existing ? { status: existing.status } : null,
      after: { period, status: result.status, episodes: summary.episodes.length },
    });
    return dto(result);
  });
}

async function invoiceEpisode(
  ctx: ServiceContext,
  period: Period,
  row: EpisodeReview,
  staffUserId: string,
) {
  if (!row.proposedCents || !row.walletId || row.capCents === null) return;
  const ops = ctx.repos.operations;
  const now = ctx.now();
  const periodStart = dateOnly(period.start);
  const [existing] = await ops.caps.find({ episodeId: row.episodeId, weekStart: periodStart });
  const cap =
    existing ??
    (await ops.caps.insert({
      episodeId: row.episodeId,
      weekStart: periodStart,
      capCents: row.capCents,
      notifyThresholdPct: row.thresholdPct,
      notifiedAt: null,
    }));
  const invoice = await ctx.repos.management.invoices.insert({
    episodeId: row.episodeId,
    invoiceNumber: ['INV', row.episodeCode, period.start].join('-'),
    periodStart,
    periodEnd: dateOnly(period.end),
    totalCents: row.proposedCents,
    status: 'PAID',
    issuedAt: now,
    dueAt: null,
  });
  const entry = await ops.ledger.insert({
    walletId: row.walletId,
    kind: 'DRAWDOWN',
    amountCents: -invoice.totalCents,
    occurredAt: now,
    paymentId: null,
    invoiceId: invoice.id,
    memo: null,
    createdById: staffUserId,
  });
  await audit(ctx, {
    action: 'invoice.issued',
    entityType: 'Invoice',
    entityId: invoice.id,
    after: {
      episodeId: row.episodeId,
      period,
      totalCents: invoice.totalCents,
      ledgerEntryId: entry.id,
      capId: cap.id,
    },
  });
  await notifyNte(ctx, period, row, cap);
}

async function notifyNte(
  ctx: ServiceContext,
  period: Period,
  row: EpisodeReview,
  cap: { id: string; notifiedAt: Date | null; capCents: number; notifyThresholdPct: number },
) {
  if (
    cap.notifiedAt ||
    !atNteThreshold(row.spentCents + row.proposedCents, cap.capCents, cap.notifyThresholdPct)
  )
    return false;
  await ctx.repos.operations.caps.update(cap.id, { notifiedAt: ctx.now() });
  const view = await ctx.repos.episodes.get(row.episodeId);
  await createTask(ctx, {
    type: 'HANDOFF',
    title: 'Review weekly NTE threshold',
    ownerId: view?.episode.coordinatorId ?? null,
    episodeId: row.episodeId,
  });
  await audit(ctx, {
    action: 'nte.threshold_reached',
    entityType: 'NteCap',
    entityId: cap.id,
    after: {
      period,
      projectedCents: row.spentCents + row.proposedCents,
      thresholdPct: cap.notifyThresholdPct,
    },
  });
  return true;
}

export async function checkCurrentNte(ctx: ServiceContext) {
  if (ctx.principal.kind !== 'system') throw new ForbiddenError('Scheduled job required');
  return ctx.repos.transaction(async () => {
    const { businessTimeZone } = await loadSettings(ctx.repos);
    const period = payPeriodContaining(localDateInZone(ctx.now(), businessTimeZone));
    const ops = ctx.repos.operations;
    const summary = await snapshot(ctx, period);
    let notifications = 0;
    for (const row of summary.episodes) {
      if (
        row.capCents === null ||
        !atNteThreshold(row.spentCents + row.proposedCents, row.capCents, row.thresholdPct)
      )
        continue;
      const weekStart = dateOnly(period.start);
      const [existing] = await ops.caps.find({ episodeId: row.episodeId, weekStart });
      const cap =
        existing ??
        (await ops.caps.insert({
          episodeId: row.episodeId,
          weekStart,
          capCents: row.capCents,
          notifyThresholdPct: row.thresholdPct,
          notifiedAt: null,
        }));
      if (await notifyNte(ctx, period, row, cap)) notifications++;
    }
    return { period, notifications };
  });
}

export async function reviewWeek(
  ctx: ServiceContext,
  id: string,
  decision: 'approve' | 'reject',
  note?: string,
) {
  return ctx.repos.transaction(async () => {
    const { staff, context } = await currentStaffContext(ctx);
    requireCan(context, 'reconciliation.approve', {});
    const table = ctx.repos.management.reconciliations;
    const [row] = await table.find({ id });
    if (!row) throw new NotFoundError('Reconciliation not found');
    if (row.status === 'APPROVED' && decision === 'approve') return dto(row);
    if (row.status !== 'DRAFT' && row.status !== 'SUBMITTED')
      throw new BlockedError('Prepare a new draft before reviewing');
    if (decision === 'reject') {
      const rejected = await table.update(id, { status: 'REJECTED' });
      await audit(ctx, {
        action: 'reconciliation.rejected',
        entityType: 'ReconciliationDraft',
        entityId: id,
        before: { status: row.status },
        after: { status: rejected.status, note },
      });
      return dto(rejected);
    }
    const period = { start: localOf(row.periodStart), end: localOf(row.periodEnd) };
    const refreshed = reconciliationSnapshot.parse(await snapshot(ctx, period));
    if (
      JSON.stringify(reconciliationSnapshot.nullable().parse(row.summary)) !==
      JSON.stringify(refreshed)
    ) {
      throw new ConflictError('Source records changed. Refresh the draft before approving.');
    }
    const blockers = refreshed.episodes.flatMap((episode) =>
      episode.blockers.map((reason) => episode.episodeCode + ' ' + reason),
    );
    if (blockers.length)
      throw new BlockedError('Resolve the reconciliation blockers before approving', blockers);
    for (const episode of refreshed.episodes) await invoiceEpisode(ctx, period, episode, staff.id);
    const approved = await table.update(id, {
      status: 'APPROVED',
      approvedById: staff.id,
      approvedAt: ctx.now(),
    });
    await audit(ctx, {
      action: 'reconciliation.approved',
      entityType: 'ReconciliationDraft',
      entityId: id,
      before: { status: row.status },
      after: {
        status: approved.status,
        period,
        approvedById: staff.id,
        totalCents: refreshed.episodes.reduce((sum, episode) => sum + episode.proposedCents, 0),
      },
    });
    return dto(approved, staff.firstName + ' ' + staff.lastName);
  });
}
