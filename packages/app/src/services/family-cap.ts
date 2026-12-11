import type { NteIncreaseRequest } from '@carebridge/db';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { BlockedError, ConflictError, NotFoundError } from '../errors.ts';
import type { EpisodeRow } from '../records.ts';
import { familyEpisode, staffFamilyEpisode } from './family-access.ts';
import { commercialRecords, weekStart } from './operations-commercial.ts';
import { currentStaffContext, localOf } from './support.ts';

export function capRequestDto(row: NteIncreaseRequest) {
  return {
    id: row.id,
    weekStart: localOf(row.weekStart),
    previousCapCents: row.previousCapCents,
    proposedCapCents: row.proposedCapCents,
    status: row.status,
  };
}

async function openWeek(ctx: ServiceContext, episode: EpisodeRow) {
  if (!['CONTRACTED', 'ACTIVE', 'PAUSED'].includes(episode.stage))
    throw new BlockedError('An open signed engagement is required');
  const week = weekStart(ctx.now(), episode.timeZone);
  const [[cap], [approved], records] = await Promise.all([
    ctx.repos.operations.caps.find({ episodeId: episode.id, weekStart: week }),
    ctx.repos.management.reconciliations.find({ periodStart: week, status: 'APPROVED' }),
    commercialRecords(ctx, episode.id),
  ]);
  if (approved) throw new BlockedError('This care week has already been reconciled');
  const terms = records.signedSheets.find((row) => row.signedAt <= ctx.now());
  if (!terms) throw new BlockedError('Signed terms are required');
  return { week, cap, amount: cap?.capCents ?? terms.version.weeklyNteCents };
}

export async function requestIncrease(ctx: ServiceContext, id: string, amountCents: number) {
  return ctx.repos.transaction(async () => {
    const { context } = await currentStaffContext(ctx);
    const { episode } = await staffFamilyEpisode(context, id);
    const { week, amount } = await openWeek(context, episode);
    if (amountCents <= amount) throw new BlockedError('Enter an amount above the current cap');
    const requests = ctx.repos.operations.capRequests;
    const [pending] = await requests.find({ episodeId: id, weekStart: week, status: 'PENDING' });
    if (pending) {
      if (pending.previousCapCents === amount && pending.proposedCapCents === amountCents)
        return capRequestDto(pending);
      await requests.update(pending.id, { status: 'SUPERSEDED' });
      await audit(context, {
        action: 'family.nte_superseded',
        entityType: 'NteIncreaseRequest',
        entityId: pending.id,
        after: { status: 'SUPERSEDED' },
      });
    }
    const row = await requests.insert({
      episodeId: id,
      weekStart: week,
      previousCapCents: amount,
      proposedCapCents: amountCents,
      status: 'PENDING',
    });
    await audit(context, {
      action: 'family.nte_requested',
      entityType: 'NteIncreaseRequest',
      entityId: row.id,
      after: capRequestDto(row),
    });
    return capRequestDto(row);
  });
}

export async function respondToIncrease(
  ctx: ServiceContext,
  episodeId: string,
  requestId: string,
  accept: boolean,
) {
  return ctx.repos.transaction(async () => {
    const { episode } = await familyEpisode(ctx, episodeId);
    const data = ctx.repos.operations;
    const [pending] = await data.capRequests.find({ id: requestId, episodeId });
    if (!pending) throw new NotFoundError('NTE request not found');
    const status = accept ? 'ACCEPTED' : 'DECLINED';
    if (pending.status === status) return capRequestDto(pending);
    if (pending.status !== 'PENDING') throw new ConflictError('This request is already closed');
    if (accept) {
      const { week, cap, amount } = await openWeek(ctx, episode);
      if (+pending.weekStart !== +week || pending.previousCapCents !== amount)
        throw new ConflictError(
          'The care week or cap changed. Ask your coordinator for a new request.',
        );
      if (cap) await data.caps.update(cap.id, { capCents: pending.proposedCapCents });
      else
        await data.caps.insert({
          episodeId,
          weekStart: week,
          capCents: pending.proposedCapCents,
          notifyThresholdPct: (await loadSettings(ctx.repos)).nteNotifyThresholdPct,
          notifiedAt: null,
        });
    }
    const row = await data.capRequests.update(pending.id, { status });
    await audit(ctx, {
      action: accept ? 'family.nte_accepted' : 'family.nte_declined',
      entityType: 'NteIncreaseRequest',
      entityId: row.id,
      before: capRequestDto(pending),
      after: capRequestDto(row),
    });
    return capRequestDto(row);
  });
}
