import {
  can,
  estimateSchema,
  episodeEventGate,
  type OperationsCommand,
  type OperationsFakeCommand,
} from '@carebridge/domain';
import { audit } from '../audit.ts';
import { loadSettings, systemPrincipal, type ServiceContext } from '../context.ts';
import { BlockedError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import type { EpisodeView } from '../repositories.ts';
import {
  advanceEpisode,
  commercialRecords,
  createQuoteVersion,
  currentCommercialStatus,
  episodeOrThrow,
  sendAgreement,
  sheetDto,
} from './operations-commercial.ts';
import { closeLead, completeIntake, createLead, recordContact } from './operations-intake.ts';
import { requireCan, requireStaff } from './support.ts';
import { closeTask } from './tasks.ts';

export { coordinatorOptions, listLeads } from './operations-intake.ts';
export { commercialFixture, syncCommercialEnvelope } from './operations-commercial.ts';

function episodeSummary({ episode, member }: EpisodeView) {
  return {
    id: episode.id,
    code: episode.episodeCode,
    stage: episode.stage,
    complexity: episode.complexityBand ?? null,
    name: member.displayName,
  };
}

export async function listEpisodes(ctx: ServiceContext) {
  requireStaff(ctx);
  requireCan(ctx, 'lead.view', {});
  const { principal } = ctx;
  if (principal.kind !== 'staff') throw new ForbiddenError();
  const data = ctx.repos.operations;
  const [views, leads] = await Promise.all([
    ctx.repos.episodes.list(),
    data.leads.find({ deletedAt: null }),
  ]);
  const managed = new Set(leads.map((lead) => lead.episodeId));
  return views
    .filter(
      ({ episode, household, member }) =>
        !episode.deletedAt &&
        !household.deletedAt &&
        !member.deletedAt &&
        can(principal.actor, 'quote.view', { coordinatorId: episode.coordinatorId }),
    )
    .map((view) => ({ ...episodeSummary(view), managed: managed.has(view.episode.id) }))
    .reverse();
}

export async function getEpisode(ctx: ServiceContext, id: string) {
  requireStaff(ctx);
  const view = await episodeOrThrow(ctx, id);
  const { episode, household } = view;
  const resource = { coordinatorId: episode.coordinatorId };
  requireCan(ctx, 'quote.view', resource);
  const data = ctx.repos.operations;
  const [records, [lead], [payer], bands, settings] = await Promise.all([
    commercialRecords(ctx, id),
    data.leads.find({ episodeId: id, deletedAt: null }),
    data.contacts.find({ householdId: episode.householdId, isPrimaryPayer: true, deletedAt: null }),
    data.bands.find({}),
    loadSettings(ctx.repos),
  ]);
  await audit(ctx, {
    action: 'episode.address_viewed',
    entityType: 'Episode',
    entityId: id,
    after: { purpose: 'operations' },
  });
  const funding = {
    agreementSigned: Boolean(
      records.sheet && records.agreements.some((row) => row.status === 'SIGNED'),
    ),
    paymentMethodVerified: Boolean(payer?.paymentMethodVerifiedAt && payer.paymentMethodReference),
    retainerBalanceCents: records.balance,
    retainerTargetCents: records.wallet?.targetBalanceCents ?? 0,
  };
  return {
    ...episodeSummary(view),
    coordinatorId: episode.coordinatorId,
    timeZone: episode.timeZone,
    address: [
      household.addressLine1,
      household.addressLine2,
      household.city,
      household.region,
      household.postalCode,
    ]
      .filter(Boolean)
      .join(', '),
    canManage: Boolean(
      ctx.principal.kind === 'staff' && can(ctx.principal.actor, 'quote.manage', resource),
    ),
    managed: Boolean(lead),
    assessmentComplete: Boolean(episode.questionnaireCompleted),
    assessedAt: episode.questionnaireCompletedAt ?? null,
    carePlanCreated: episode.carePlanCreated,
    bands: bands
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(({ band, label }) => ({ band, label })),
    quoteVersions: records.versions.map(({ version, lines, weeklyNteCents, sentAt }) => ({
      version,
      lines: estimateSchema.parse(lines),
      weeklyNteCents,
      sentAt,
    })),
    agreements: records.agreements.map(({ envelopeId, status, documentVersion }) => ({
      envelopeId,
      status,
      documentVersion,
    })),
    changeOrders: records.changeOrders.map(({ envelopeId, status, summary }) => ({
      envelopeId,
      status,
      summary,
    })),
    rateSheet: sheetDto(records.sheet),
    currency: settings.currency,
    funding,
    activationBlockers: episodeEventGate('ACTIVATE', funding),
    nte: await currentCommercialStatus(ctx, episode, records),
  };
}

async function recordAssessment(
  ctx: ServiceContext,
  id: string,
  complexity: Extract<OperationsCommand, { action: 'assessment' }>['complexity'],
) {
  requireStaff(ctx);
  return ctx.repos.transaction(async () => {
    const { episode } = await episodeOrThrow(ctx, id);
    requireCan(ctx, 'quote.manage', { coordinatorId: episode.coordinatorId });
    if (episode.stage !== 'DISCOVERY')
      throw new BlockedError('Assessment requires a Discovery episode');
    const [band] = await ctx.repos.operations.bands.find({ band: complexity });
    if (!band) throw new BlockedError('Select a configured complexity band');
    const flag = await ctx.integrations.clinicalRecord.getQuestionnaireStatus(id);
    if (!flag.value || !flag.at) throw new BlockedError('External RN assessment is still pending');
    await ctx.repos.operations.episodes.update(id, {
      questionnaireCompleted: true,
      questionnaireCompletedAt: flag.at,
      complexityBand: complexity,
    });
    await audit(ctx, {
      action: 'episode.assessment_recorded',
      entityType: 'Episode',
      entityId: id,
      before: { complexity: episode.complexityBand ?? null },
      after: { complexity, completedAt: flag.at },
    });
    const tasks = await ctx.repos.tasks.list({ status: ['OPEN', 'IN_PROGRESS'] });
    for (const task of tasks.filter(
      (row) =>
        row.episodeId === id &&
        row.type === 'HANDOFF' &&
        row.title === 'Coordinate external RN assessment',
    )) {
      await closeTask(ctx, task.id, 'DONE');
    }
    return { id };
  });
}

export function execute(ctx: ServiceContext, input: OperationsCommand) {
  switch (input.action) {
    case 'createLead':
      return createLead(ctx, input);
    case 'closeLead':
      return closeLead(ctx, input);
    case 'contact':
      return recordContact(ctx, input.id);
    case 'intake':
      return completeIntake(ctx, input);
    case 'assessment':
      return recordAssessment(ctx, input.id, input.complexity);
    case 'quote':
    case 'changeOrder':
      return createQuoteVersion(ctx, input);
    case 'send':
      return sendAgreement(ctx, input.id);
    case 'activate':
      return advanceEpisode(ctx, input.id, 'ACTIVATE');
    case 'pause':
      return advanceEpisode(ctx, input.id, 'PAUSE');
    case 'resume':
      return advanceEpisode(ctx, input.id, 'RESUME');
    case 'close':
      return advanceEpisode(ctx, input.id, 'CLOSE');
  }
}

/** Called only by the non-production vendor fixture route, after coordinator scope checks. */
export async function simulateVendor(ctx: ServiceContext, input: OperationsFakeCommand) {
  const { staffUserId } = requireStaff(ctx);
  const fakes = ctx.fakes;
  if (!fakes) throw new NotFoundError();
  return ctx.repos.transaction(async () => {
    const { episode } = await episodeOrThrow(ctx, input.id);
    requireCan(ctx, 'quote.manage', { coordinatorId: episode.coordinatorId });
    const vendor = { ...ctx, principal: systemPrincipal('fake-operations-vendor') };
    if (input.action === 'assessment') {
      if (episode.stage !== 'DISCOVERY') throw new BlockedError('Assessment requires Discovery');
      fakes.clinicalRecord.setQuestionnaireCompleted(episode.id);
      await audit(vendor, {
        action: 'episode.fake_assessment_received',
        entityType: 'Episode',
        entityId: episode.id,
        after: { requestedBy: staffUserId },
      });
      return { id: episode.id };
    }
    const data = ctx.repos.operations;
    if (input.action === 'carePlan') {
      if (!['CONTRACTED', 'ACTIVE', 'PAUSED'].includes(episode.stage))
        throw new BlockedError('Care preparation requires a signed agreement');
      fakes.clinicalRecord.setCarePlanCreated(episode.id);
      const flag = await ctx.integrations.clinicalRecord.getCarePlanStatus(episode.id);
      await data.episodes.update(episode.id, {
        carePlanCreated: flag.value,
        carePlanCreatedAt: flag.at,
      });
      await audit(vendor, {
        action: 'episode.care_plan_flag_synced',
        entityType: 'Episode',
        entityId: episode.id,
        before: { carePlanCreated: episode.carePlanCreated },
        after: { carePlanCreated: flag.value, requestedBy: staffUserId },
      });
      return { id: episode.id };
    }
    return recordRetainerDeposit(vendor, episode, input, staffUserId);
  });
}

/** Caller checks scope. The existing staff and family flows share one atomic deposit. */
export async function recordRetainerDeposit(
  ctx: ServiceContext,
  episode: EpisodeView['episode'],
  input: { reference: string; amountCents: number },
  requestedBy: string,
  payerAccountId?: string,
) {
  const data = ctx.repos.operations;
  const [[payer], [wallet]] = await Promise.all([
    data.contacts.find({
      householdId: episode.householdId,
      isPrimaryPayer: true,
      deletedAt: null,
    }),
    data.wallets.find({ episodeId: episode.id }),
  ]);
  if (payerAccountId && payer?.portalAccountId !== payerAccountId) throw new NotFoundError();
  const reference = payerAccountId ? episode.id + ':' + input.reference : input.reference;
  const receipt = await ctx.integrations.retainerPayment.confirmDeposit(
    reference,
    input.amountCents,
  );
  const [previous] = await data.payments.find({ processorReference: receipt.reference });
  if (previous) {
    if (
      previous.episodeId !== episode.id ||
      previous.amountCents !== receipt.amountCents ||
      (payerAccountId && previous.payerContactId !== payer?.id)
    ) {
      throw new ConflictError('Processor reference already belongs to a different deposit');
    }
    return { id: episode.id };
  }
  if (!['CONTRACTED', 'ACTIVE', 'PAUSED'].includes(episode.stage))
    throw new BlockedError('An open signed agreement is required before funding');
  if (!payer || !wallet) throw new BlockedError('Primary payer and retainer wallet are required');
  const now = ctx.now();
  const payment = await data.payments.insert({
    episodeId: episode.id,
    walletId: wallet.id,
    payerContactId: payer.id,
    method: 'CARD',
    status: 'SUCCEEDED',
    amountCents: receipt.amountCents,
    receivedAt: now,
    processorReference: receipt.reference,
  });
  const entry = await data.ledger.insert({
    walletId: wallet.id,
    paymentId: payment.id,
    invoiceId: null,
    createdById: null,
    memo: null,
    kind: 'DEPOSIT',
    amountCents: payment.amountCents,
    occurredAt: now,
  });
  await data.contacts.update(payer.id, {
    paymentMethodReference: receipt.methodReference,
    paymentMethodVerifiedAt: now,
  });
  await audit(ctx, {
    action: 'payment.retainer_deposited',
    entityType: 'Payment',
    entityId: payment.id,
    after: {
      episodeId: episode.id,
      walletId: wallet.id,
      ledgerEntryId: entry.id,
      amountCents: payment.amountCents,
      requestedBy,
    },
  });
  return { id: episode.id };
}
