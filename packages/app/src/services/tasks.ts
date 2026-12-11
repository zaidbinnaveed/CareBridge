/** Ops Tasks (handoff, credential impact, geo exception, timesheet exception, re-staffing). */
import { can, type TaskType } from '@carebridge/domain';
import { audit } from '../audit.ts';
import type { ServiceContext } from '../context.ts';
import { ForbiddenError, NotFoundError } from '../errors.ts';
import type { TaskRow } from '../records.ts';
import { requireCan } from './support.ts';

export interface NewTask {
  readonly type: TaskType;
  readonly title: string;
  readonly description?: string;
  readonly ownerId: string | null;
  readonly episodeId?: string | null;
  readonly nurseId?: string | null;
  readonly shiftId?: string | null;
  readonly timesheetId?: string | null;
  readonly geoExceptionId?: string | null;
  readonly dueAt?: Date | null;
}

export async function createTask(ctx: ServiceContext, t: NewTask): Promise<TaskRow> {
  const row = await ctx.repos.tasks.insert({
    type: t.type,
    status: 'OPEN',
    title: t.title,
    description: t.description ?? null,
    ownerId: t.ownerId,
    createdById: ctx.principal.kind === 'staff' ? ctx.principal.staffUserId : null,
    dueAt: t.dueAt ?? null,
    completedAt: null,
    episodeId: t.episodeId ?? null,
    nurseId: t.nurseId ?? null,
    shiftId: t.shiftId ?? null,
    timesheetId: t.timesheetId ?? null,
    geoExceptionId: t.geoExceptionId ?? null,
  });
  await audit(ctx, {
    action: 'task.created',
    entityType: 'Task',
    entityId: row.id,
    after: { type: row.type, title: row.title, ownerId: row.ownerId },
  });
  return row;
}

export async function closeTask(ctx: ServiceContext, taskId: string, status: 'DONE' | 'CANCELLED') {
  const task = await ctx.repos.tasks.get(taskId);
  if (!task) throw new NotFoundError('task not found');
  if (task.status === 'DONE' || task.status === 'CANCELLED') return task;
  const updated = await ctx.repos.tasks.update(taskId, { status, completedAt: ctx.now() });
  await audit(ctx, {
    action: 'task.closed',
    entityType: 'Task',
    entityId: taskId,
    before: { status: task.status },
    after: { status },
  });
  return updated;
}

export interface StaffTaskDto {
  readonly id: string;
  readonly type: TaskType;
  readonly status: TaskRow['status'];
  readonly title: string;
  readonly description: string | null;
  readonly ownerId: string | null;
  readonly createdAt: string;
  readonly episodeId: string | null;
  readonly nurseId: string | null;
  readonly shiftId: string | null;
  readonly timesheetId: string | null;
  readonly geoExceptionId: string | null;
}

const toTaskDto = (t: TaskRow): StaffTaskDto => ({
  id: t.id,
  type: t.type,
  status: t.status,
  title: t.title,
  description: t.description,
  ownerId: t.ownerId,
  createdAt: t.createdAt.toISOString(),
  episodeId: t.episodeId,
  nurseId: t.nurseId,
  shiftId: t.shiftId,
  timesheetId: t.timesheetId,
  geoExceptionId: t.geoExceptionId,
});

async function canAccessHandoff(
  ctx: ServiceContext,
  task: TaskRow,
  action: 'quote.view' | 'quote.manage',
) {
  if (!task.episodeId || task.type !== 'HANDOFF' || ctx.principal.kind === 'system') return true;
  const episode = await ctx.repos.episodes.get(task.episodeId);
  return Boolean(
    ctx.principal.kind === 'staff' &&
    episode &&
    !episode.episode.deletedAt &&
    can(ctx.principal.actor, action, { coordinatorId: episode.episode.coordinatorId }),
  );
}

export async function listTasks(
  ctx: ServiceContext,
  filter: { readonly open?: boolean; readonly mine?: boolean } = {},
): Promise<StaffTaskDto[]> {
  requireCan(ctx, 'task.view', {});
  const rows = await ctx.repos.tasks.list({
    ...(filter.open ? { status: ['OPEN', 'IN_PROGRESS'] as const } : {}),
    ...(filter.mine && ctx.principal.kind === 'staff'
      ? { ownerId: ctx.principal.staffUserId }
      : {}),
  });
  const access = await Promise.all(rows.map((row) => canAccessHandoff(ctx, row, 'quote.view')));
  return rows
    .filter((_, index) => access[index])
    .map(toTaskDto)
    .reverse();
}

export async function completeTask(ctx: ServiceContext, taskId: string): Promise<StaffTaskDto> {
  requireCan(ctx, 'task.work', {});
  return ctx.repos.transaction(async () => {
    const task = await ctx.repos.tasks.get(taskId);
    if (!task) throw new NotFoundError('task not found');
    if (!(await canAccessHandoff(ctx, task, 'quote.manage')))
      throw new ForbiddenError('Task belongs to another episode');
    return toTaskDto(await closeTask(ctx, taskId, 'DONE'));
  });
}
