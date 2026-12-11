import {
  addDays,
  atNteThreshold,
  weeklyRetainerSpend,
  estimateQuote,
  estimateSchema,
  localDateInZone,
  rateLinesSchema,
  retainerBalanceCents,
  transitionEpisode,
  type EpisodeEvent,
  type EpisodeGateFacts,
  type OperationsCommand,
} from '@carebridge/domain';
import type { Agreement, ChangeOrder, QuoteVersion, RateSheet } from '@carebridge/db';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { BlockedError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import type { EpisodeRow } from '../records.ts';
import { referralMilestone } from './operations-intake.ts';
import { dateOnly, localOf, requireCan, requireStaff } from './support.ts';

const NO_FUNDING: EpisodeGateFacts = {
  agreementSigned: false,
  paymentMethodVerified: false,
  retainerTargetCents: 0,
  retainerBalanceCents: 0,
};

export async function episodeOrThrow(ctx: ServiceContext, id: string) {
  const view = await ctx.repos.episodes.get(id);
  if (!view || view.episode.deletedAt || view.household.deletedAt || view.member.deletedAt) {
    throw new NotFoundError('Episode not found');
  }
  return view;
}

export async function moveEpisode(
  ctx: ServiceContext,
  episode: EpisodeRow,
  event: EpisodeEvent,
  facts: EpisodeGateFacts = NO_FUNDING,
) {
  const result = transitionEpisode(episode.stage, event, facts);
  if (!result.ok) throw new BlockedError(result.reason);
  const updated = await ctx.repos.operations.episodes.update(episode.id, {
    stage: result.to,
    stageChangedAt: ctx.now(),
  });
  await audit(ctx, {
    action: 'episode.stage_changed',
    entityType: 'Episode',
    entityId: episode.id,
    before: { stage: episode.stage },
    after: { stage: updated.stage, event },
  });
  return updated;
}

async function linkedReferral(
  ctx: ServiceContext,
  episodeId: string,
  milestone: 'QUOTED' | 'CONTRACTED' | 'CARE_STARTED',
) {
  const [lead] = await ctx.repos.operations.leads.find({ episodeId, deletedAt: null });
  if (lead) await referralMilestone(ctx, lead.id, milestone);
}

export function signedCommercialSheets(
  sheets: readonly RateSheet[],
  versions: readonly QuoteVersion[],
  agreements: readonly Agreement[],
  orders: readonly ChangeOrder[],
) {
  const signedIds = new Set([
    ...agreements.filter((row) => row.status === 'SIGNED').map((row) => row.rateSheetId),
    ...orders.filter((row) => row.status === 'SIGNED').map((row) => row.rateSheetId),
  ]);
  const byId = new Map(versions.map((version) => [version.id, version]));
  return sheets
    .flatMap((sheet) => {
      const version = sheet.quoteVersionId ? byId.get(sheet.quoteVersionId) : undefined;
      return sheet.lockedAt && signedIds.has(sheet.id) && version
        ? [{ sheet, version, signedAt: sheet.lockedAt }]
        : [];
    })
    .sort((a, b) => +b.signedAt - +a.signedAt || b.version.version - a.version.version);
}

export async function commercialRecords(ctx: ServiceContext, episodeId: string) {
  const data = ctx.repos.operations;
  const [[quote], agreements, sheets, changeOrders, [wallet]] = await Promise.all([
    data.quotes.find({ episodeId }),
    data.agreements.find({ episodeId }),
    data.sheets.find({ episodeId }),
    data.changeOrders.find({ episodeId }),
    data.wallets.find({ episodeId }),
  ]);
  const [versions, ledger] = await Promise.all([
    quote ? data.versions.find({ quoteId: quote.id }) : [],
    wallet ? data.ledger.find({ walletId: wallet.id }) : [],
  ]);
  const signedSheets = signedCommercialSheets(sheets, versions, agreements, changeOrders);
  return {
    signedSheets,
    quote,
    agreements,
    changeOrders,
    wallet,
    ledger,
    versions: versions.sort((a, b) => b.version - a.version),
    sheet: signedSheets.find((row) => row.signedAt <= ctx.now())?.sheet,
    balance: retainerBalanceCents(ledger),
  };
}

async function primaryPayer(ctx: ServiceContext, householdId: string) {
  const [payer] = await ctx.repos.operations.contacts.find({
    householdId,
    isPrimaryPayer: true,
    deletedAt: null,
  });
  if (!payer?.email) throw new BlockedError('An email address for the primary payer is required');
  return { ...payer, email: payer.email };
}

export function weekStart(at: Date, zone: string) {
  const date = localDateInZone(at, zone);
  const weekday = dateOnly(date).getUTCDay() || 7;
  return dateOnly(addDays(date, 1 - weekday));
}

export async function currentCommercialStatus(
  ctx: ServiceContext,
  episode: EpisodeRow,
  records: Awaited<ReturnType<typeof commercialRecords>>,
) {
  const start = weekStart(ctx.now(), episode.timeZone);
  const [cap] = await ctx.repos.operations.caps.find({ episodeId: episode.id, weekStart: start });
  const signedVersion = records.signedSheets.find((row) => row.signedAt <= ctx.now())?.version;
  const capCents = cap?.capCents ?? signedVersion?.weeklyNteCents ?? null;
  const invoices = await ctx.repos.management.invoices.find({ episodeId: episode.id });
  const spentCents = weeklyRetainerSpend(
    records.ledger,
    invoices,
    { start: localOf(start), end: addDays(localOf(start), 6) },
    episode.timeZone,
  );
  const threshold =
    cap?.notifyThresholdPct ?? (await loadSettings(ctx.repos)).nteNotifyThresholdPct;
  return {
    capCents,
    spentCents,
    threshold,
    thresholdAlerted: Boolean(cap?.notifiedAt),
    thresholdReached: capCents !== null && atNteThreshold(spentCents, capCents, threshold),
  };
}

async function setCommercialTerms(
  ctx: ServiceContext,
  episode: EpisodeRow,
  version: QuoteVersion,
  signedAt: Date,
) {
  const data = ctx.repos.operations;
  const { weeklyCents } = estimateSchema.parse(version.lines);
  const [wallet] = await data.wallets.find({ episodeId: episode.id });
  const before = wallet?.targetBalanceCents ?? null;
  const updated = wallet
    ? await data.wallets.update(wallet.id, { targetBalanceCents: weeklyCents })
    : await data.wallets.insert({ episodeId: episode.id, targetBalanceCents: weeklyCents });
  await audit(ctx, {
    action: 'retainer.target_set',
    entityType: 'RetainerWallet',
    entityId: updated.id,
    before: { targetBalanceCents: before },
    after: { targetBalanceCents: weeklyCents },
  });

  const effectiveWeek = weekStart(signedAt, episode.timeZone);
  // The monitor may already have carried the previous cap into a later open week.
  const existingCaps = await data.caps.find({ episodeId: episode.id });
  const affectedWeeks = new Map([[+effectiveWeek, effectiveWeek]]);
  for (const cap of existingCaps) {
    if (cap.weekStart >= effectiveWeek) affectedWeeks.set(+cap.weekStart, cap.weekStart);
  }
  for (const start of affectedWeeks.values()) {
    const [approved] = await ctx.repos.management.reconciliations.find({
      periodStart: start,
      status: 'APPROVED',
    });
    if (approved) continue;
    const cap = existingCaps.find((row) => +row.weekStart === +start);
    if (cap?.capCents === version.weeklyNteCents) continue;
    const row = cap
      ? await data.caps.update(cap.id, { capCents: version.weeklyNteCents })
      : await data.caps.insert({
          episodeId: episode.id,
          weekStart: start,
          capCents: version.weeklyNteCents,
          notifyThresholdPct: (await loadSettings(ctx.repos)).nteNotifyThresholdPct,
          notifiedAt: null,
        });
    await audit(ctx, {
      action: 'nte.cap_set',
      entityType: 'NteCap',
      entityId: row.id,
      before: { capCents: cap?.capCents ?? null },
      after: { capCents: row.capCents, weekStart: start, effectiveAt: signedAt },
    });
  }
}

export async function createQuoteVersion(
  ctx: ServiceContext,
  input: Extract<OperationsCommand, { action: 'quote' | 'changeOrder' }>,
) {
  const { staffUserId } = requireStaff(ctx);
  return ctx.repos.transaction(async () => {
    const data = ctx.repos.operations;
    const { episode } = await episodeOrThrow(ctx, input.id);
    requireCan(ctx, 'quote.manage', { coordinatorId: episode.coordinatorId });
    if (!episode.questionnaireCompleted || !episode.complexityBand)
      throw new BlockedError('Record the external assessment and complexity band first');
    const existing = await commercialRecords(ctx, episode.id);
    const change = input.action === 'changeOrder';
    if (change) {
      if (!existing.sheet || !['CONTRACTED', 'ACTIVE', 'PAUSED'].includes(episode.stage)) {
        throw new BlockedError(
          'A signed rate sheet and an open episode are required for a change order',
        );
      }
      if (existing.changeOrders.some((order) => ['SENT', 'VIEWED'].includes(order.status))) {
        throw new ConflictError('A change order is already awaiting signature');
      }
    } else if (
      !['DISCOVERY', 'QUOTED'].includes(episode.stage) ||
      existing.agreements.some((agreement) =>
        ['SENT', 'VIEWED', 'SIGNED'].includes(agreement.status),
      )
    ) {
      throw new BlockedError(
        'A sent or signed agreement freezes its quote. Use a signed change order after contracting.',
      );
    }
    const settings = await loadSettings(ctx.repos);
    const today = dateOnly(localDateInZone(ctx.now(), settings.businessTimeZone));
    const tables = await data.rateTables.find({ status: 'ACTIVE' });
    const available = (
      await Promise.all(tables.map((table) => data.rateVersions.find({ rateTableId: table.id })))
    )
      .flat()
      .filter((rate) => rate.lockedAt && rate.effectiveFrom <= today)
      .sort((a, b) => +b.effectiveFrom - +a.effectiveFrom || b.version - a.version);
    const currency =
      change && existing.sheet
        ? estimateSchema.parse(existing.sheet.lines).currency
        : settings.currency;
    const rate = available.find(
      (version) => rateLinesSchema.safeParse(version.lines).data?.currency === currency,
    );
    if (!rate)
      throw new BlockedError('No effective rate version exists for the configured currency');
    const estimate = estimateQuote(
      rateLinesSchema.parse(rate.lines),
      input.tier,
      input.weeklyHours,
      input.capCents,
    );
    if (!estimate) throw new BlockedError('Weekly NTE cap must cover the quoted weekly service');
    const quote =
      existing.quote ?? (await data.quotes.insert({ episodeId: episode.id, status: 'DRAFT' }));
    const version = await data.versions.insert({
      quoteId: quote.id,
      version: (existing.versions[0]?.version ?? 0) + 1,
      rateVersionId: rate.id,
      weeklyNteCents: input.capCents,
      lines: estimate,
      createdById: staffUserId,
      sentAt: change ? ctx.now() : null,
    });
    await audit(ctx, {
      action: 'quote.version_created',
      entityType: 'QuoteVersion',
      entityId: version.id,
      after: {
        episodeId: episode.id,
        version: version.version,
        weeklyNteCents: version.weeklyNteCents,
        lines: estimate,
      },
    });
    if (change) await sendChangeOrder(ctx, episode, existing, version);
    else if (quote.status !== 'DRAFT') await data.quotes.update(quote.id, { status: 'DRAFT' });
    return { id: episode.id };
  });
}

async function sendEnvelope(
  ctx: ServiceContext,
  episode: EpisodeRow,
  version: QuoteVersion,
  kind: 'FAMILY_AGREEMENT' | 'CHANGE_ORDER',
) {
  const payer = await primaryPayer(ctx, episode.householdId);
  const documentVersion = episode.episodeCode + '-v' + version.version;
  const envelope = await ctx.integrations.eSignature.createEnvelope({
    kind,
    documentVersion,
    signer: { name: payer.firstName + ' ' + payer.lastName, email: payer.email },
    returnUrl: ctx.appBaseUrl + '/family/episodes/' + episode.id,
  });
  return { envelopeId: envelope.envelopeId, payerId: payer.id, documentVersion };
}

export async function sendAgreement(ctx: ServiceContext, id: string) {
  requireStaff(ctx);
  return ctx.repos.transaction(async () => {
    const data = ctx.repos.operations;
    const { episode } = await episodeOrThrow(ctx, id);
    requireCan(ctx, 'quote.manage', { coordinatorId: episode.coordinatorId });
    const { quote, versions, agreements } = await commercialRecords(ctx, id);
    const version = versions[0];
    if (agreements.some((row) => ['SENT', 'VIEWED', 'SIGNED'].includes(row.status))) return { id };
    if (!quote || !version || version.sentAt || !['DISCOVERY', 'QUOTED'].includes(episode.stage)) {
      throw new BlockedError('Create a current draft quotation before sending');
    }
    const sentAt = ctx.now();
    const quoteReady = Boolean(episode.questionnaireCompleted && episode.complexityBand);
    if (!quoteReady)
      throw new BlockedError('Record the external assessment and complexity band first');
    if (episode.stage === 'DISCOVERY')
      await moveEpisode(ctx, episode, 'SEND_QUOTE', { ...NO_FUNDING, quoteReady });
    const { envelopeId, payerId, documentVersion } = await sendEnvelope(
      ctx,
      episode,
      version,
      'FAMILY_AGREEMENT',
    );
    const agreement = await data.agreements.insert({
      episodeId: id,
      quoteVersionId: version.id,
      signedByContactId: null,
      rateSheetId: null,
      envelopeId,
      status: 'SENT',
      documentVersion,
      sentAt,
      signedAt: null,
    });
    await data.versions.update(version.id, { sentAt });
    await data.quotes.update(quote.id, { status: 'SENT' });
    await audit(ctx, {
      action: 'agreement.sent',
      entityType: 'Agreement',
      entityId: agreement.id,
      after: {
        episodeId: id,
        quoteVersionId: version.id,
        intendedSignerId: payerId,
        status: 'SENT',
      },
    });
    await linkedReferral(ctx, id, 'QUOTED');
    return { id };
  });
}

async function sendChangeOrder(
  ctx: ServiceContext,
  episode: EpisodeRow,
  existing: Awaited<ReturnType<typeof commercialRecords>>,
  version: QuoteVersion,
) {
  const data = ctx.repos.operations;
  const agreement = existing.agreements.find((row) => row.status === 'SIGNED');
  if (!agreement) throw new BlockedError('Signed agreement required');
  const { envelopeId, documentVersion } = await sendEnvelope(ctx, episode, version, 'CHANGE_ORDER');
  const proposed = await data.sheets.insert({
    episodeId: episode.id,
    quoteVersionId: version.id,
    rateVersionId: version.rateVersionId,
    lines: version.lines,
    lockedAt: null,
  });
  const order = await data.changeOrders.insert({
    episodeId: episode.id,
    agreementId: agreement.id,
    rateSheetId: proposed.id,
    summary: documentVersion,
    envelopeId,
    status: 'SENT',
    signedAt: null,
  });
  await audit(ctx, {
    action: 'change_order.sent',
    entityType: 'ChangeOrder',
    entityId: order.id,
    after: { episodeId: episode.id, quoteVersionId: version.id, proposedRateSheetId: proposed.id },
  });
}

export async function commercialFixture(ctx: ServiceContext, envelopeId: string) {
  if (ctx.principal.kind !== 'system') throw new ForbiddenError('Vendor context required');
  const data = ctx.repos.operations;
  const [[agreement], [order]] = await Promise.all([
    data.agreements.find({ envelopeId }),
    data.changeOrders.find({ envelopeId }),
  ]);
  if (agreement)
    return {
      envelopeId,
      kind: 'FAMILY_AGREEMENT' as const,
      documentVersion: agreement.documentVersion,
      sentAt: agreement.sentAt,
      signedAt: agreement.signedAt,
      status: agreement.status,
    };
  return order
    ? {
        envelopeId,
        kind: 'CHANGE_ORDER' as const,
        documentVersion: order.summary,
        sentAt: order.createdAt,
        signedAt: order.signedAt,
        status: order.status,
      }
    : null;
}

export async function syncCommercialEnvelope(
  ctx: ServiceContext,
  envelopeId: string,
): Promise<string | null> {
  if (ctx.principal.kind !== 'system') throw new ForbiddenError('Vendor callback required');
  return ctx.repos.transaction(async () => {
    const data = ctx.repos.operations;
    const [[agreement], [order]] = await Promise.all([
      data.agreements.find({ envelopeId }),
      data.changeOrders.find({ envelopeId }),
    ]);
    const document = agreement ?? order;
    if (!document) return null;
    if (document.status === 'SIGNED') return document.episodeId;
    const envelope = await ctx.integrations.eSignature.getEnvelope(envelopeId);
    if (envelope.status === document.status) return document.episodeId;
    const { episode } = await episodeOrThrow(ctx, document.episodeId);
    if (agreement) await syncAgreement(ctx, episode, agreement, envelope.status, envelope.signedAt);
    else if (order) await syncOrder(ctx, episode, order, envelope.status, envelope.signedAt);
    return document.episodeId;
  });
}

async function syncAgreement(
  ctx: ServiceContext,
  episode: EpisodeRow,
  agreement: Agreement,
  status: Agreement['status'],
  signedAt: Date | null,
) {
  const data = ctx.repos.operations;
  if (status === 'SIGNED' && signedAt) {
    const [version] = await data.versions.find({ id: agreement.quoteVersionId ?? '' });
    if (!version) throw new BlockedError('Agreement has no quotation');
    const payer = await primaryPayer(ctx, episode.householdId);
    const sheet = await data.sheets.insert({
      episodeId: episode.id,
      quoteVersionId: version.id,
      rateVersionId: version.rateVersionId,
      lines: version.lines,
      lockedAt: signedAt,
    });
    await data.agreements.update(agreement.id, {
      rateSheetId: sheet.id,
      signedByContactId: payer.id,
      status,
      signedAt,
    });
    await data.quotes.update(version.quoteId, { status: 'ACCEPTED' });
    await setCommercialTerms(ctx, episode, version, signedAt);
    await moveEpisode(ctx, episode, 'SIGN_AGREEMENT', { ...NO_FUNDING, agreementSigned: true });
    await linkedReferral(ctx, episode.id, 'CONTRACTED');
  } else {
    await data.agreements.update(agreement.id, { status });
  }
  await audit(ctx, {
    action: 'agreement.status_changed',
    entityType: 'Agreement',
    entityId: agreement.id,
    before: { status: agreement.status },
    after: { status, signedAt, episodeId: episode.id },
  });
}

async function syncOrder(
  ctx: ServiceContext,
  episode: EpisodeRow,
  order: ChangeOrder,
  status: ChangeOrder['status'],
  signedAt: Date | null,
) {
  const data = ctx.repos.operations;
  if (status === 'SIGNED' && signedAt) {
    const [proposed] = order.rateSheetId ? await data.sheets.find({ id: order.rateSheetId }) : [];
    if (!proposed?.quoteVersionId || episode.stage === 'CLOSED')
      throw new BlockedError('Change order is no longer applicable');
    const [version] = await data.versions.find({ id: proposed.quoteVersionId });
    if (!version) throw new BlockedError('Change order has no quotation');
    await data.sheets.update(proposed.id, { lockedAt: signedAt });
    await setCommercialTerms(ctx, episode, version, signedAt);
  }
  await data.changeOrders.update(order.id, { status, signedAt });
  await audit(ctx, {
    action: 'change_order.status_changed',
    entityType: 'ChangeOrder',
    entityId: order.id,
    before: { status: order.status },
    after: { status, signedAt, rateSheetId: order.rateSheetId },
  });
}

export function sheetDto(sheet: RateSheet | undefined) {
  return sheet
    ? { id: sheet.id, lockedAt: sheet.lockedAt, lines: estimateSchema.parse(sheet.lines) }
    : null;
}

export async function advanceEpisode(
  ctx: ServiceContext,
  id: string,
  event: 'ACTIVATE' | 'PAUSE' | 'RESUME' | 'CLOSE',
) {
  requireStaff(ctx);
  return ctx.repos.transaction(async () => {
    const { episode } = await episodeOrThrow(ctx, id);
    requireCan(ctx, 'quote.manage', { coordinatorId: episode.coordinatorId });
    if (event !== 'ACTIVATE') {
      if (
        event === 'CLOSE' &&
        (await commercialRecords(ctx, id)).changeOrders.some((order) =>
          ['SENT', 'VIEWED'].includes(order.status),
        )
      ) {
        throw new BlockedError('Resolve the pending change order before closing');
      }
      await moveEpisode(ctx, episode, event);
      return { id };
    }
    const data = ctx.repos.operations;
    const [records, [payer], carePlan] = await Promise.all([
      commercialRecords(ctx, id),
      data.contacts.find({
        householdId: episode.householdId,
        isPrimaryPayer: true,
        deletedAt: null,
      }),
      ctx.integrations.clinicalRecord.getCarePlanStatus(id),
    ]);
    await moveEpisode(ctx, episode, event, {
      agreementSigned: Boolean(
        records.sheet && records.agreements.some((agreement) => agreement.status === 'SIGNED'),
      ),
      paymentMethodVerified: Boolean(
        payer?.paymentMethodVerifiedAt && payer.paymentMethodReference,
      ),
      retainerBalanceCents: records.balance,
      retainerTargetCents: records.wallet?.targetBalanceCents ?? 0,
    });
    if (carePlan.at && carePlan.value !== episode.carePlanCreated) {
      await data.episodes.update(id, {
        carePlanCreated: carePlan.value,
        carePlanCreatedAt: carePlan.at,
      });
      await audit(ctx, {
        action: 'episode.care_plan_flag_synced',
        entityType: 'Episode',
        entityId: id,
        before: { carePlanCreated: episode.carePlanCreated },
        after: { carePlanCreated: carePlan.value },
      });
    }
    await linkedReferral(ctx, id, 'CARE_STARTED');
    return { id };
  });
}
