import { localDateInZone, type ManagementCommand, type LocalDate } from '@carebridge/domain';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { requireCan, requireStaff } from './support.ts';
import { proposeChange, reviewChange } from './management-config.ts';
import { delegateReconciliation, provisionStaff, updateStaff } from './management-staff.ts';
import { prepareWeek, reviewWeek } from './reconciliation.ts';

export { configuration } from './management-config.ts';
export { listStaff } from './management-staff.ts';
export { listReconciliations, previousPeriod } from './reconciliation.ts';

export function execute(ctx: ServiceContext, input: ManagementCommand) {
  switch (input.action) {
    case 'prepare':
      return prepareWeek(ctx, input.date as LocalDate);
    case 'approveWeek':
      return reviewWeek(ctx, input.id, 'approve');
    case 'rejectWeek':
      return reviewWeek(ctx, input.id, 'reject', input.note);
    case 'propose':
      return proposeChange(ctx, input.change);
    case 'reviewChange':
      return reviewChange(ctx, input.id, input.approve ? 'approve' : 'reject', input.note);
    case 'withdrawChange':
      return reviewChange(ctx, input.id, 'withdraw');
    case 'provision':
      return provisionStaff(ctx, input);
    case 'updateStaff':
      return updateStaff(ctx, input);
    case 'delegate':
      return delegateReconciliation(ctx, input.id, input.days);
  }
}

export async function dashboard(ctx: ServiceContext) {
  requireStaff(ctx);
  requireCan(ctx, 'management.view', {});
  const settings = await loadSettings(ctx.repos);
  const [episodes, leads, nurses, sheets, drafts, changes, caps] = await Promise.all([
    ctx.repos.episodes.list(),
    ctx.repos.operations.leads.find({ deletedAt: null, status: 'NEW' }),
    ctx.repos.nurses.list(),
    ctx.repos.timesheets.list({
      status: ['SUBMITTED', 'IN_REVIEW', 'EXCEPTION', 'HELD_FOR_DOCUMENTATION'],
    }),
    ctx.repos.management.reconciliations.find({}),
    ctx.repos.management.configChanges.find({ status: 'PROPOSED' }),
    ctx.repos.operations.caps.find({}),
  ]);
  return {
    asOf: localDateInZone(ctx.now(), settings.businessTimeZone),
    activeEpisodes: episodes.filter(
      ({ episode }) => !episode.deletedAt && episode.stage === 'ACTIVE',
    ).length,
    overdueCallbacks: leads.filter((lead) => lead.callbackDueAt && lead.callbackDueAt < ctx.now())
      .length,
    benchApproved: nurses.filter((nurse) => !nurse.deletedAt && nurse.stage === 'BENCH_APPROVED')
      .length,
    openTimesheets: sheets.length,
    readyForReview: drafts.filter(
      (draft) => draft.status === 'DRAFT' || draft.status === 'SUBMITTED',
    ).length,
    pendingChanges: changes.length,
    nteAlerts: caps.filter((cap) => cap.notifiedAt !== null).length,
  };
}

export async function invoiceReport(ctx: ServiceContext) {
  requireStaff(ctx);
  requireCan(ctx, 'management.view', {});
  const [invoices, episodes] = await Promise.all([
    ctx.repos.management.invoices.find({}),
    ctx.repos.operations.episodes.find({}),
  ]);
  const codeById = new Map(episodes.map((episode) => [episode.id, episode.episodeCode]));
  const currency = (await loadSettings(ctx.repos)).currency;
  await audit(ctx, {
    action: 'invoice.report_viewed',
    entityType: 'Invoice',
    entityId: null,
    after: { rows: invoices.length },
  });
  return {
    currency,
    invoices: invoices
      .sort(
        (a, b) => +b.periodStart - +a.periodStart || a.invoiceNumber.localeCompare(b.invoiceNumber),
      )
      .map((row) => ({
        id: row.id,
        number: row.invoiceNumber,
        episodeCode: codeById.get(row.episodeId) ?? null,
        start: row.periodStart.toISOString().slice(0, 10),
        end: row.periodEnd.toISOString().slice(0, 10),
        status: row.status,
        totalCents: row.totalCents,
      })),
  };
}
