import { can, type ManagementCommand, type RoleKey } from '@carebridge/domain';
import { audit } from '../audit.ts';
import { hashPassword } from '../auth/crypto.ts';
import type { ServiceContext } from '../context.ts';
import { BlockedError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { currentStaffContext, requireCan, requireStaff } from './support.ts';

async function manager(ctx: ServiceContext) {
  const { staffUserId } = requireStaff(ctx);
  requireCan(ctx, 'staff.manage', {});
  return staffUserId;
}

function requireClinicalAuthority(ctx: ServiceContext, roles: readonly RoleKey[]) {
  if (roles.includes('CLINICAL_EXEC')) requireCan(ctx, 'reconciliation.delegate', {});
}

export async function listStaff(ctx: ServiceContext) {
  const actorId = await manager(ctx);
  const mayDelegate =
    ctx.principal.kind === 'staff' && can(ctx.principal.actor, 'reconciliation.delegate', {});
  return (await ctx.repos.staffUsers.list())
    .filter((staff) => !staff.deletedAt)
    .map((staff) => ({
      id: staff.id,
      name: staff.firstName + ' ' + staff.lastName,
      email: staff.email,
      roles: [...staff.roles],
      active: staff.status === 'ACTIVE',
      mfaEnabled: Boolean(staff.mfaEnabledAt),
      lastLoginAt: staff.lastLoginAt,
      delegatedUntil: staff.reconciliationDelegatedUntil ?? null,
      mayManage: actorId !== staff.id && (mayDelegate || !staff.roles.includes('CLINICAL_EXEC')),
      mayDelegate:
        mayDelegate &&
        actorId !== staff.id &&
        staff.status === 'ACTIVE' &&
        staff.roles.includes('OPS_EXEC'),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function provisionStaff(
  ctx: ServiceContext,
  input: Extract<ManagementCommand, { action: 'provision' }>,
) {
  await manager(ctx);
  requireClinicalAuthority(ctx, input.roles);
  const passwordHash = await hashPassword(input.password);
  return ctx.repos.transaction(async () => {
    const { context } = await currentStaffContext(ctx);
    requireCan(context, 'staff.manage', {});
    requireClinicalAuthority(context, input.roles);
    if (await ctx.repos.staffUsers.findByEmail(input.email))
      throw new ConflictError('That staff email already exists');
    const staff = await ctx.repos.staffUsers.insert({
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      roles: input.roles,
      status: 'ACTIVE',
      passwordHash,
      mfaSecretEnc: null,
      mfaEnabledAt: null,
      mfaLastStep: null,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      deletedAt: null,
      reconciliationDelegatedUntil: null,
    });
    await audit(ctx, {
      action: 'staff.provisioned',
      entityType: 'StaffUser',
      entityId: staff.id,
      after: { roles: staff.roles, status: staff.status },
    });
    return { id: staff.id };
  });
}

async function transferOpenWork(
  ctx: ServiceContext,
  staffId: string,
  input: Extract<ManagementCommand, { action: 'updateStaff' }>,
) {
  const keepsCoordination = input.active && input.roles.includes('CARE_COORDINATOR');
  const keepsIntake =
    keepsCoordination || (input.active && input.roles.includes('MEDICAL_ASSISTANT'));
  const ops = ctx.repos.operations;
  const [episodes, leads, tasks] = await Promise.all([
    keepsCoordination ? [] : ops.episodes.find({ coordinatorId: staffId }),
    keepsCoordination && keepsIntake
      ? []
      : ops.leads.find({ assignedToId: staffId, deletedAt: null }),
    input.active && keepsCoordination
      ? []
      : ctx.repos.tasks.list({ ownerId: staffId, status: ['OPEN', 'IN_PROGRESS'] }),
  ]);
  const openEpisodes = episodes.filter((row) => !row.deletedAt && row.stage !== 'CLOSED');
  const openIds = new Set(openEpisodes.map((row) => row.id));
  const openLeads = leads.filter((row) =>
    row.episodeId
      ? openIds.has(row.episodeId)
      : !keepsIntake && ['NEW', 'IN_PROGRESS'].includes(row.status),
  );
  const openTasks = tasks.filter(
    (task) => !input.active || !keepsIntake || (task.episodeId && openIds.has(task.episodeId)),
  );
  if (!openEpisodes.length && !openLeads.length && !openTasks.length) return;
  const replacement = input.transferTo ? await ctx.repos.staffUsers.get(input.transferTo) : null;
  if (
    !replacement ||
    replacement.id === staffId ||
    replacement.deletedAt ||
    replacement.status !== 'ACTIVE' ||
    !replacement.roles.includes('CARE_COORDINATOR')
  )
    throw new BlockedError('Choose an active Care Coordinator to take over open work');
  for (const row of openEpisodes)
    await ops.episodes.update(row.id, { coordinatorId: replacement.id });
  for (const row of openLeads) await ops.leads.update(row.id, { assignedToId: replacement.id });
  for (const row of openTasks) await ctx.repos.tasks.update(row.id, { ownerId: replacement.id });
  await audit(ctx, {
    action: 'staff.open_work_transferred',
    entityType: 'StaffUser',
    entityId: staffId,
    after: {
      recipient: replacement.id,
      episodeIds: [...openIds],
      leadIds: openLeads.map((row) => row.id),
      taskIds: openTasks.map((row) => row.id),
    },
  });
}

export async function updateStaff(
  ctx: ServiceContext,
  input: Extract<ManagementCommand, { action: 'updateStaff' }>,
) {
  const managerId = await manager(ctx);
  if (input.id === managerId)
    throw new ForbiddenError('Another executive must manage your account');
  return ctx.repos.transaction(async () => {
    const { context } = await currentStaffContext(ctx);
    requireCan(context, 'staff.manage', {});
    const staff = await ctx.repos.staffUsers.get(input.id);
    if (!staff || staff.deletedAt) throw new NotFoundError('Staff member not found');
    requireClinicalAuthority(context, [...staff.roles, ...input.roles]);
    await transferOpenWork(ctx, staff.id, input);
    const status = input.active ? 'ACTIVE' : 'DISABLED';
    const delegatedUntil =
      input.active && input.roles.includes('OPS_EXEC')
        ? (staff.reconciliationDelegatedUntil ?? null)
        : null;
    await ctx.repos.staffUsers.update(staff.id, {
      roles: input.roles,
      status,
      reconciliationDelegatedUntil: delegatedUntil,
    });
    await ctx.repos.staffSessions.revokeAllForAccount(staff.id, ctx.now());
    await audit(ctx, {
      action: 'staff.access_updated',
      entityType: 'StaffUser',
      entityId: staff.id,
      before: { roles: staff.roles, status: staff.status },
      after: { roles: input.roles, status, delegatedUntil },
    });
    return { id: staff.id };
  });
}

export async function delegateReconciliation(ctx: ServiceContext, id: string, days: number) {
  const { staffUserId } = requireStaff(ctx);
  requireCan(ctx, 'reconciliation.delegate', {});
  if (staffUserId === id) throw new ForbiddenError('Choose another executive');
  return ctx.repos.transaction(async () => {
    requireCan((await currentStaffContext(ctx)).context, 'reconciliation.delegate', {});
    const staff = await ctx.repos.staffUsers.get(id);
    if (
      !staff ||
      staff.deletedAt ||
      !staff.roles.includes('OPS_EXEC') ||
      staff.status !== 'ACTIVE'
    ) {
      throw new BlockedError('Choose an active Operations Executive');
    }
    const delegatedUntil = days ? new Date(+ctx.now() + days * 86_400_000) : null;
    await ctx.repos.staffUsers.update(id, { reconciliationDelegatedUntil: delegatedUntil });
    await audit(ctx, {
      action: 'staff.reconciliation_delegation',
      entityType: 'StaffUser',
      entityId: id,
      before: { delegatedUntil: staff.reconciliationDelegatedUntil ?? null },
      after: { delegatedUntil },
    });
    return { id };
  });
}
