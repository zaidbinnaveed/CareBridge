import { estimateSchema } from '@carebridge/domain';
import type { FamilyCommand, FamilyStaffCommand } from '@carebridge/domain/schemas';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { NotFoundError } from '../errors.ts';
import type { EpisodeView } from '../repositories.ts';
import {
  familyContact,
  familyEpisode,
  provisionFamily,
  staffFamilyEpisode,
} from './family-access.ts';
import { capRequestDto, requestIncrease, respondToIncrease } from './family-cap.ts';
import { commercialRecords, currentCommercialStatus, weekStart } from './operations-commercial.ts';
import { recordRetainerDeposit } from './operations.ts';
import { localOf, requireCan } from './support.ts';

export { commercialSigningAccess } from './family-access.ts';

function summary({ episode, member }: EpisodeView) {
  return {
    id: episode.id,
    code: episode.episodeCode,
    name: member.displayName || member.workingId,
    stage: episode.stage,
  };
}

export async function listEngagements(ctx: ServiceContext) {
  const contact = await familyContact(ctx);
  const views = await ctx.repos.episodes.list(contact.householdId);
  return views
    .filter(
      ({ episode, member, household }) =>
        !episode.deletedAt && !member.deletedAt && !household.deletedAt,
    )
    .map(summary)
    .reverse();
}

async function familySchedule(ctx: ServiceContext, view: EpisodeView) {
  const { episode } = view;
  requireCan(ctx, 'shift.view', {
    householdId: episode.householdId,
    coordinatorId: episode.coordinatorId,
    assignedNurseIds: [],
  });
  const shifts = (await ctx.repos.shifts.listByEpisode(episode.id)).filter(
    (shift) => shift.status !== 'CANCELLED',
  );
  const assignments = (await ctx.repos.assignments.listByShifts(shifts.map(({ id }) => id))).filter(
    (assignment) => assignment.status !== 'RELEASED',
  );
  const ids = [...new Set(assignments.map((assignment) => assignment.nurseId))];
  const nurses = new Map(
    await Promise.all(ids.map(async (id) => [id, await ctx.repos.nurses.get(id)] as const)),
  );
  const byShift = new Map(assignments.map((row) => [row.shiftId, row.nurseId]));
  return shifts
    .sort((a, b) => +a.startsAt - +b.startsAt)
    .map((shift) => {
      const nurseId = byShift.get(shift.id);
      const nurse = nurseId ? nurses.get(nurseId) : null;
      return {
        id: shift.id,
        startsAt: shift.startsAt.toISOString(),
        endsAt: shift.endsAt.toISOString(),
        role: nurse && !nurse.deletedAt ? nurse.roleTier : shift.roleTier,
        firstName:
          nurse && !nurse.deletedAt ? (nurse.displayName.trim().split(/\s+/)[0] ?? null) : null,
      };
    });
}

export async function getEngagement(ctx: ServiceContext, id: string) {
  const view = await familyEpisode(ctx, id);
  const { episode } = view;
  requireCan(ctx, 'billing.view', { householdId: episode.householdId });
  const data = ctx.repos.operations;
  const week = weekStart(ctx.now(), episode.timeZone);
  const [records, schedule, payments, invoices, requests, settings] = await Promise.all([
    commercialRecords(ctx, id),
    familySchedule(ctx, view),
    data.payments.find({ episodeId: id }),
    ctx.repos.management.invoices.find({ episodeId: id }),
    data.capRequests.find({ episodeId: id, weekStart: week }),
    loadSettings(ctx.repos),
  ]);
  const versions = new Map(records.versions.map((version) => [version.id, version]));
  const orders = await data.sheets.find({ episodeId: id });
  const versionBySheet = new Map(orders.map((row) => [row.id, row.quoteVersionId]));
  const documents = [
    ...records.agreements
      .filter((row) => row.sentAt)
      .map((row) => ({
        id: row.id,
        title: 'Family agreement',
        version: row.documentVersion,
        status: row.status,
        envelopeId: row.envelopeId,
        quote: row.quoteVersionId && versions.get(row.quoteVersionId),
      })),
    ...records.changeOrders.map((row) => {
      const versionId = row.rateSheetId && versionBySheet.get(row.rateSheetId);
      return {
        id: row.id,
        title: 'Change order',
        version: row.summary,
        status: row.status,
        envelopeId: row.envelopeId,
        quote: versionId && versions.get(versionId),
      };
    }),
  ].map(({ quote, envelopeId, ...document }) => ({
    ...document,
    signingEnvelopeId:
      episode.stage !== 'CLOSED' && ['SENT', 'VIEWED'].includes(document.status)
        ? envelopeId
        : null,
    terms: quote ? { ...estimateSchema.parse(quote.lines), capCents: quote.weeklyNteCents } : null,
  }));
  const nte = await currentCommercialStatus(ctx, episode, records);
  await audit(ctx, { action: 'family.engagement_viewed', entityType: 'Episode', entityId: id });
  return {
    ...summary(view),
    now: ctx.now().toISOString(),
    timeZone: episode.timeZone,
    currency: records.sheet
      ? estimateSchema.parse(records.sheet.lines).currency
      : settings.currency,
    documents,
    schedule,
    nte: { capCents: nte.capCents, spentCents: nte.spentCents, weekStart: localOf(week) },
    requests: requests.map(capRequestDto).reverse(),
    wallet: records.wallet
      ? {
          balanceCents: records.balance,
          targetCents: records.wallet.targetBalanceCents,
          entries: records.ledger
            .map(({ id, kind, amountCents, occurredAt }) => ({
              id,
              kind,
              amountCents,
              occurredAt: occurredAt.toISOString(),
            }))
            .reverse(),
        }
      : null,
    payments: payments
      .map(({ id, status, amountCents, receivedAt }) => ({
        id,
        status,
        amountCents,
        receivedAt: receivedAt?.toISOString() ?? null,
      }))
      .reverse(),
    invoices: invoices
      .filter((invoice) => invoice.issuedAt && invoice.status !== 'DRAFT')
      .map(({ id, invoiceNumber, periodStart, periodEnd, status, totalCents }) => ({
        id,
        invoiceNumber,
        start: localOf(periodStart),
        end: localOf(periodEnd),
        status,
        totalCents,
      }))
      .reverse(),
  };
}

export async function staffOverview(ctx: ServiceContext, id: string) {
  const { episode } = await staffFamilyEpisode(ctx, id);
  const [contacts, requests] = await Promise.all([
    ctx.repos.operations.contacts.find({
      householdId: episode.householdId,
      isPrimaryPayer: true,
      deletedAt: null,
    }),
    ctx.repos.operations.capRequests.find({
      episodeId: id,
      weekStart: weekStart(ctx.now(), episode.timeZone),
    }),
  ]);
  const payer = contacts[0];
  return {
    provisioned: Boolean(payer?.portalAccountId),
    email: payer?.email ?? null,
    requests: requests.map(capRequestDto).reverse(),
  };
}

export async function staffExecute(ctx: ServiceContext, id: string, input: FamilyStaffCommand) {
  return input.action === 'provision'
    ? provisionFamily(ctx, id, input.password)
    : requestIncrease(ctx, id, input.amountCents);
}

export async function execute(ctx: ServiceContext, id: string, input: FamilyCommand) {
  if (input.action === 'respond') return respondToIncrease(ctx, id, input.requestId, input.accept);
  if (!ctx.fakes) throw new NotFoundError();
  return ctx.repos.transaction(async () => {
    const { episode, contact } = await familyEpisode(ctx, id);
    requireCan(ctx, 'billing.view', { householdId: episode.householdId });
    const accountId = contact.portalAccountId;
    if (!accountId) throw new NotFoundError();
    return recordRetainerDeposit(ctx, episode, input, accountId, accountId);
  });
}
