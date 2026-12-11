/**
 * Episode team channel: N-3.4, N-3.5, BR-15 and privacy boundary #2.
 *
 * A nurse reads and posts only while holding a current assignment on the
 * episode; access ends with the assignment. Messages are operational: text
 * matching the configurable clinical keyword list gets a SOFT warning. The
 * author sees exactly which terms matched and may post anyway; both the
 * warning and the post are logged. Nothing is ever blocked silently.
 */
import {
  canNurseAccessEpisodeChannel,
  clinicalKeywordsInText,
  toNurseChannelMessageDto,
  type NurseChannelMessageDto,
} from '@carebridge/domain';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { NotFoundError, WarningRequiredError } from '../errors.ts';
import type { ChannelMessageRow } from '../records.ts';
import { familyEpisode, staffFamilyEpisode } from './family-access.ts';
import { currentStaffContext, requireCan, requireNurse } from './support.ts';

async function channelFor(ctx: ServiceContext, episodeId: string) {
  return (
    (await ctx.repos.channels.getChannelForEpisode(episodeId)) ??
    (await ctx.repos.channels.createChannel(episodeId))
  );
}

/** BR-15: the nurse must hold a current assignment on this episode. */
async function requireChannelAccess(ctx: ServiceContext, episodeId: string) {
  const nurse = await requireNurse(ctx);
  const assignments = await ctx.repos.assignments.listByNurse(nurse.id);
  const shifts = await ctx.repos.shifts.listByIds(assignments.map((a) => a.shiftId));
  const refs = assignments.flatMap((a) => {
    const s = shifts.find((x) => x.id === a.shiftId);
    return s ? [{ nurseId: a.nurseId, episodeId: s.episodeId, status: a.status }] : [];
  });
  // Not found rather than forbidden: a nurse cannot probe which episodes exist.
  if (!canNurseAccessEpisodeChannel(nurse.id, episodeId, refs)) {
    throw new NotFoundError('channel not found');
  }
  return nurse;
}

async function toDtos(ctx: ServiceContext, rows: readonly ChannelMessageRow[]) {
  const out: NurseChannelMessageDto[] = [];
  for (const m of rows) {
    const staff = m.authorStaffId ? await ctx.repos.staffUsers.get(m.authorStaffId) : null;
    const nurse = m.authorPortalAccountId
      ? await ctx.repos.nurses.findByPortalAccountId(m.authorPortalAccountId)
      : null;
    out.push(
      toNurseChannelMessageDto({
        id: m.id,
        body: m.body,
        createdAt: m.createdAt,
        clinicalWarning: m.clinicalWarning,
        authorStaff: staff ? { firstName: staff.firstName } : null,
        authorNurse: nurse ? { displayName: nurse.displayName } : null,
      }),
    );
  }
  return out;
}

export interface ChannelDto {
  readonly episodeId: string;
  readonly patientLabel: string;
  readonly messages: NurseChannelMessageDto[];
}

/** Episodes whose channel the nurse can open right now (N-3.4). */
export async function listMyChannels(ctx: ServiceContext) {
  const nurse = await requireNurse(ctx);
  const assignments = (await ctx.repos.assignments.listByNurse(nurse.id)).filter(
    (a) => a.status === 'ASSIGNED',
  );
  const shifts = await ctx.repos.shifts.listByIds(assignments.map((a) => a.shiftId));
  const episodeIds = [...new Set(shifts.map((s) => s.episodeId))];
  const out: { episodeId: string; patientLabel: string }[] = [];
  for (const id of episodeIds) {
    const view = await ctx.repos.episodes.get(id);
    if (view) {
      out.push({
        episodeId: id,
        patientLabel: view.member.displayName || view.member.workingId,
      });
    }
  }
  return out;
}

export async function getMyChannel(ctx: ServiceContext, episodeId: string): Promise<ChannelDto> {
  await requireChannelAccess(ctx, episodeId);
  const view = await ctx.repos.episodes.get(episodeId);
  if (!view) throw new NotFoundError('channel not found');
  const channel = await ctx.repos.channels.getChannelForEpisode(episodeId);
  const rows = channel ? await ctx.repos.channels.listMessages(channel.id) : [];
  return {
    episodeId,
    patientLabel: view.member.displayName || view.member.workingId,
    messages: await toDtos(ctx, rows),
  };
}

async function post(
  ctx: ServiceContext,
  episodeId: string,
  input: { body: string; acknowledgeWarning: boolean },
  author: { staffId: string | null; portalAccountId: string | null },
  audience: ChannelMessageRow['audience'] = 'TEAM',
  checkAccess?: () => Promise<unknown>,
) {
  const settings = await loadSettings(ctx.repos);
  const terms = clinicalKeywordsInText(input.body, settings.clinicalKeywords);
  if (terms.length > 0 && !input.acknowledgeWarning) {
    // Logged in its own transaction so the record survives the refusal below.
    await ctx.repos.transaction(async () => {
      await checkAccess?.();
      const channel = await channelFor(ctx, episodeId);
      await audit(ctx, {
        action: 'channel.clinicalWarning.shown',
        entityType: 'EpisodeChannel',
        entityId: channel.id,
        after: { terms, audience },
      });
    });
    throw new WarningRequiredError(
      'CLINICAL_KEYWORD_WARNING',
      'This message may contain clinical information. The channel is for operational notes only; clinical details belong in the clinical record system. Edit the message, or post it anyway.',
      { terms },
    );
  }
  return ctx.repos.transaction(async () => {
    await checkAccess?.();
    const channel = await channelFor(ctx, episodeId);
    const row = await ctx.repos.channels.insertMessage({
      channelId: channel.id,
      authorStaffId: author.staffId,
      authorPortalAccountId: author.portalAccountId,
      body: input.body,
      audience,
      clinicalWarning: terms.length > 0,
      clinicalWarningTerms: terms,
    });
    await audit(ctx, {
      action:
        terms.length > 0 ? 'channel.message.postedWithClinicalWarning' : 'channel.message.posted',
      entityType: 'ChannelMessage',
      entityId: row.id,
      after: { channelId: channel.id, audience, clinicalWarning: terms.length > 0, terms },
    });
    return row;
  });
}

/** N-3.5: operational handoff notes and messages. */
export async function postToMyChannel(
  ctx: ServiceContext,
  episodeId: string,
  input: { body: string; acknowledgeWarning: boolean },
): Promise<NurseChannelMessageDto> {
  const nurse = await requireChannelAccess(ctx, episodeId);
  const row = await post(ctx, episodeId, input, {
    staffId: null,
    portalAccountId: nurse.portalAccountId,
  });
  const [dto] = await toDtos(ctx, [row]);
  return dto as NurseChannelMessageDto;
}

// --- staff side ----------------------------------------------------------------

export async function getStaffChannel(ctx: ServiceContext, episodeId: string): Promise<ChannelDto> {
  const view = await ctx.repos.episodes.get(episodeId);
  if (!view) throw new NotFoundError('episode not found');
  requireCan(ctx, 'channel.view', { coordinatorId: view.episode.coordinatorId });
  const channel = await ctx.repos.channels.getChannelForEpisode(episodeId);
  return {
    episodeId,
    patientLabel: view.member.displayName,
    messages: await toDtos(ctx, channel ? await ctx.repos.channels.listMessages(channel.id) : []),
  };
}

export async function postToStaffChannel(
  ctx: ServiceContext,
  episodeId: string,
  input: { body: string; acknowledgeWarning: boolean },
): Promise<NurseChannelMessageDto> {
  const view = await ctx.repos.episodes.get(episodeId);
  if (!view) throw new NotFoundError('episode not found');
  requireCan(ctx, 'channel.post', { coordinatorId: view.episode.coordinatorId });
  const staffId = ctx.principal.kind === 'staff' ? ctx.principal.staffUserId : null;
  const row = await post(ctx, episodeId, input, { staffId, portalAccountId: null });
  const [dto] = await toDtos(ctx, [row]);
  return dto as NurseChannelMessageDto;
}

function familyMessageDto(row: ChannelMessageRow) {
  return {
    id: row.id,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    from: row.authorStaffId ? 'Care coordination' : 'Family',
  };
}

export async function getFamilyMessages(ctx: ServiceContext, id: string) {
  if (ctx.principal.kind === 'staff') await staffFamilyEpisode(ctx, id);
  else await familyEpisode(ctx, id);
  const channel = await ctx.repos.channels.getChannelForEpisode(id);
  return channel
    ? (await ctx.repos.channels.listMessages(channel.id, 'FAMILY')).map(familyMessageDto)
    : [];
}

export async function postFamilyMessage(
  ctx: ServiceContext,
  id: string,
  input: { body: string; acknowledgeWarning: boolean },
) {
  const p = ctx.principal;
  const check = async () => {
    const { episode } =
      p.kind === 'staff'
        ? await staffFamilyEpisode((await currentStaffContext(ctx)).context, id)
        : await familyEpisode(ctx, id);
    if (episode.stage === 'CLOSED') throw new NotFoundError('Conversation is closed');
  };
  await check();
  const row = await post(
    ctx,
    id,
    input,
    {
      staffId: p.kind === 'staff' ? p.staffUserId : null,
      portalAccountId: p.kind === 'family' ? p.portalAccountId : null,
    },
    'FAMILY',
    check,
  );
  return familyMessageDto(row);
}
