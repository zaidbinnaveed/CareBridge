import { createHash } from 'node:crypto';
import {
  authorize,
  clinicalKeywordsInText,
  isValidPostalCode,
  localDateInZone,
  managementChange,
  MANAGED_SETTINGS,
  rateLinesSchema,
  SYSTEM_SETTING_SPECS,
  type ManagementChange,
} from '@carebridge/domain';
import type { ConfigChangeRequest } from '@carebridge/db';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import {
  BlockedError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../errors.ts';
import { currentStaffContext, dateOnly, localOf, requireCan, requireStaff } from './support.ts';

function moneyAffecting(change: ManagementChange) {
  return (
    change.kind === 'rate' ||
    change.kind === 'holiday' ||
    (change.kind === 'setting' &&
      [
        'pay.surchargeMultiplierPct',
        'nte.notifyThresholdPct',
        'timesheet.varianceToleranceMin',
      ].includes(change.key))
  );
}

function fingerprint(data: unknown) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

function readChange(row: ConfigChangeRequest) {
  const payload = row.payload as { change?: unknown; baseline?: string };
  return { change: managementChange.parse(payload.change), baseline: payload.baseline };
}

async function resolveChange(ctx: ServiceContext, change: ManagementChange) {
  const ops = ctx.repos.operations;
  const settings = await loadSettings(ctx.repos);
  switch (change.kind) {
    case 'rate': {
      const tables = await ops.rateTables.find({ status: 'ACTIVE' });
      const table = tables.find((row) => row.id === change.tableId);
      if (change.tableId && !table) throw new NotFoundError('Active rate table not found');
      if (!change.tableId && tables.length)
        throw new ConflictError('Select an existing active rate table');
      if (!settings.currency)
        throw new BlockedError('Set the business currency before editing rates');
      if (change.effectiveOn < localDateInZone(ctx.now(), settings.businessTimeZone)) {
        throw new BlockedError('Rate changes take effect today or on a future date');
      }
      const versions = table ? await ops.rateVersions.find({ rateTableId: table.id }) : [];
      const version = Math.max(0, ...versions.map((row) => row.version)) + 1;
      const currency = settings.currency;
      return {
        current: { tableId: table?.id ?? null, prior: version - 1, currency },
        async apply() {
          const active =
            table ??
            (await ops.rateTables.insert({ name: 'Home nursing rates', status: 'ACTIVE' }));
          const rate = await ops.rateVersions.insert({
            rateTableId: active.id,
            version,
            effectiveFrom: dateOnly(change.effectiveOn),
            lines: { currency, hourly: change.hourly, meteredUnitCents: change.meteredUnitCents },
            lockedAt: ctx.now(),
          });
          return {
            tableId: active.id,
            rateVersionId: rate.id,
            version,
            effectiveOn: change.effectiveOn,
          };
        },
      };
    }
    case 'band': {
      if (clinicalKeywordsInText(change.description, settings.clinicalKeywords).length)
        throw new ValidationError('Use operational band descriptions');
      const [row] = await ops.bands.find({ band: change.band });
      const fields = {
        band: change.band,
        label: change.label,
        description: change.description,
        sortOrder: change.sortOrder,
      };
      return {
        current: row ?? null,
        apply: () => (row ? ops.bands.update(row.id, fields) : ops.bands.insert(fields)),
      };
    }
    case 'hours': {
      const all = await ops.hours.find({});
      const row = all.find((day) => day.dayOfWeek === change.dayOfWeek);
      const fields = {
        dayOfWeek: change.dayOfWeek,
        isOpen: change.opensAtMin !== null,
        opensAtMin: change.opensAtMin,
        closesAtMin: change.closesAtMin,
        timeZone: row?.timeZone ?? all[0]?.timeZone ?? settings.businessTimeZone,
      };
      if (!fields.isOpen && !all.some((day) => day.dayOfWeek !== change.dayOfWeek && day.isOpen)) {
        throw new BlockedError('Keep at least one working day in the callback calendar');
      }
      return {
        current: row ?? null,
        apply: () => (row ? ops.hours.update(row.id, fields) : ops.hours.insert(fields)),
      };
    }
    case 'holiday': {
      const date = dateOnly(change.date);
      const [row] = await ops.holidays.find({ date, region: change.region });
      if (change.remove && !row) throw new NotFoundError('Holiday not found');
      return {
        current: row ?? null,
        async apply() {
          if (row && change.remove) {
            await ops.holidays.remove(row.id);
            return { date: change.date, region: change.region, removed: true };
          }
          const fields = { date, name: change.name, region: change.region };
          return row ? ops.holidays.update(row.id, fields) : ops.holidays.insert(fields);
        },
      };
    }
    case 'coverage': {
      if (!isValidPostalCode(change.postalCode, settings))
        throw new ValidationError('Postal code does not match the configured format');
      const [row] = await ops.postalCodes.find({ postalCode: change.postalCode });
      return {
        current: row ?? null,
        apply: () =>
          row
            ? ops.postalCodes.update(row.id, { active: change.active })
            : ops.postalCodes.insert({
                postalCode: change.postalCode,
                zoneId: null,
                active: change.active,
              }),
      };
    }
    case 'setting': {
      const spec = SYSTEM_SETTING_SPECS[change.key];
      if (!spec.isValid(change.value)) throw new ValidationError(spec.description);
      const current =
        (await ctx.repos.settings.list()).find((row) => row.key === change.key) ?? null;
      return {
        current,
        async apply() {
          await ctx.repos.settings.upsert({
            key: change.key,
            value: change.value,
            description: spec.description,
          });
          return { key: change.key, value: change.value };
        },
      };
    }
  }
}

export async function configuration(ctx: ServiceContext) {
  const { staffUserId } = requireStaff(ctx);
  requireCan(ctx, 'config.view', {});
  const ops = ctx.repos.operations;
  const [tables, bands, hours, holidays, coverage, settings, history, staff, business] =
    await Promise.all([
      ops.rateTables.find({ status: 'ACTIVE' }),
      ops.bands.find({}),
      ops.hours.find({}),
      ops.holidays.find({}),
      ops.postalCodes.find({}),
      ctx.repos.settings.list(),
      ctx.repos.management.configChanges.find({}),
      ctx.repos.staffUsers.list(),
      loadSettings(ctx.repos),
    ]);
  const staffNames = new Map(staff.map((row) => [row.id, row.firstName + ' ' + row.lastName]));
  const actor = ctx.principal.kind === 'staff' ? ctx.principal.actor : null;
  return {
    currency: business.currency,
    today: localDateInZone(ctx.now(), business.businessTimeZone),
    canEdit: Boolean(actor && authorize(actor, 'config.edit', { moneyAffecting: false }).allowed),
    tables: await Promise.all(
      tables.map(async (table) => ({
        id: table.id,
        name: table.name,
        versions: (await ops.rateVersions.find({ rateTableId: table.id }))
          .sort((a, b) => b.version - a.version)
          .map((row) => ({
            id: row.id,
            version: row.version,
            effectiveOn: localOf(row.effectiveFrom),
            lockedAt: row.lockedAt,
            lines: rateLinesSchema.safeParse(row.lines).data ?? null,
          })),
      })),
    ),
    bands: bands.sort((a, b) => a.sortOrder - b.sortOrder),
    hours: hours.sort((a, b) => a.dayOfWeek - b.dayOfWeek),
    holidays: holidays
      .sort((a, b) => +a.date - +b.date)
      .map((row) => ({ ...row, date: localOf(row.date) })),
    coverage,
    settings: MANAGED_SETTINGS.map((key) => ({
      key,
      description: SYSTEM_SETTING_SPECS[key].description,
      value: settings.find((row) => row.key === key)?.value,
    })),
    history: history
      .sort((a, b) => +b.proposedAt - +a.proposedAt)
      .map((row) => ({
        id: row.id,
        status: row.status,
        proposedAt: row.proposedAt,
        proposedBy: staffNames.get(row.proposedById) ?? null,
        reviewedBy: row.reviewedById ? (staffNames.get(row.reviewedById) ?? null) : null,
        note: row.reviewNote,
        change: readChange(row).change,
        moneyAffecting: row.moneyAffecting,
        canWithdraw: row.status === 'PROPOSED' && row.proposedById === staffUserId,
        canReview:
          row.status === 'PROPOSED' &&
          Boolean(
            actor &&
            authorize(actor, 'config.approve', { proposedByStaffUserId: row.proposedById }).allowed,
          ),
      })),
  };
}

export async function proposeChange(ctx: ServiceContext, change: ManagementChange) {
  const { staffUserId } = requireStaff(ctx);
  const needsReview = moneyAffecting(change);
  requireCan(ctx, 'config.edit', { moneyAffecting: needsReview });
  return ctx.repos.transaction(async () => {
    requireCan((await currentStaffContext(ctx)).context, 'config.edit', {
      moneyAffecting: needsReview,
    });
    const plan = await resolveChange(ctx, change);
    const result = needsReview ? null : await plan.apply();
    const row = await ctx.repos.management.configChanges.insert({
      targetKind: change.kind,
      targetId: change.kind === 'rate' ? change.tableId : null,
      payload: { change, baseline: fingerprint(plan.current) },
      moneyAffecting: needsReview,
      status: needsReview ? 'PROPOSED' : 'APPLIED',
      proposedById: staffUserId,
      proposedAt: ctx.now(),
      reviewedById: null,
      reviewedAt: null,
      reviewNote: null,
    });
    await audit(ctx, {
      action: needsReview ? 'config.proposed' : 'config.applied',
      entityType: 'ConfigChangeRequest',
      entityId: row.id,
      before: plan.current,
      after: { change, result, status: row.status },
    });
    return { id: row.id, status: row.status };
  });
}

export async function reviewChange(
  ctx: ServiceContext,
  id: string,
  action: 'approve' | 'reject' | 'withdraw',
  note?: string,
) {
  const { staffUserId } = requireStaff(ctx);
  return ctx.repos.transaction(async () => {
    const { context } = await currentStaffContext(ctx);
    const table = ctx.repos.management.configChanges;
    const [row] = await table.find({ id });
    if (!row) throw new NotFoundError('Configuration change not found');
    if (action === 'withdraw') {
      requireCan(context, 'config.edit', { moneyAffecting: row.moneyAffecting });
      if (row.proposedById !== staffUserId)
        throw new ForbiddenError('Only the proposer may withdraw a change');
    } else {
      requireCan(context, 'config.approve', { proposedByStaffUserId: row.proposedById });
    }
    if (row.status !== 'PROPOSED')
      throw new ConflictError('This proposal has already been reviewed or withdrawn');
    if (
      note &&
      clinicalKeywordsInText(note, (await loadSettings(ctx.repos)).clinicalKeywords).length
    ) {
      throw new ValidationError('Use an operational review note');
    }
    const { change, baseline } = readChange(row);
    let result: unknown = null;
    if (action === 'approve') {
      const plan = await resolveChange(ctx, change);
      if (fingerprint(plan.current) !== baseline)
        throw new ConflictError(
          'Configuration changed. Submit a new proposal with the current values.',
        );
      result = await plan.apply();
    }
    const status =
      action === 'approve' ? 'APPLIED' : action === 'reject' ? 'REJECTED' : 'WITHDRAWN';
    await table.update(id, {
      status,
      reviewedById: action === 'withdraw' ? null : staffUserId,
      reviewedAt: ctx.now(),
      reviewNote: note ?? null,
    });
    await audit(ctx, {
      action: 'config.' + status.toLowerCase(),
      entityType: 'ConfigChangeRequest',
      entityId: id,
      before: { status: row.status },
      after: { status, change, result, note },
    });
    return { id, status };
  });
}
