import { z } from 'zod';
import { ROLE_KEYS } from '../enums.ts';
import { COMPLEXITY_BANDS, MAX_COMMERCIAL_CENTS, rateLinesSchema } from '../rules/operations.ts';
import { email, newPassword } from './auth.ts';

const id = z.uuid();
const short = z.string().trim().min(1).max(120);
const reason = z.string().trim().min(1).max(300);
const minute = z.number().int().min(0).max(1440);
const roles = z
  .array(z.enum(ROLE_KEYS))
  .min(1)
  .max(ROLE_KEYS.length)
  .refine((values) => new Set(values).size === values.length, 'Select each role at most once');

export const MANAGED_SETTINGS = [
  'operations.callbackBusinessMinutes',
  'partner.careStartedPoints',
  'clock.geofenceRadiusM',
  'clock.windowBeforeStartMin',
  'clock.handoverWindowMin',
  'timesheet.varianceToleranceMin',
  'fatigue.consecutiveLongDays',
  'fatigue.sameNurseStreakDays',
  'nte.notifyThresholdPct',
  'credential.alertThresholdsDays',
  'privacy.clinicalKeywords',
  'pay.surchargeMultiplierPct',
] as const;

export const managementChange = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('rate'),
    tableId: id.nullable(),
    effectiveOn: z.iso.date(),
    hourly: rateLinesSchema.shape.hourly,
    meteredUnitCents: z.number().int().positive().max(MAX_COMMERCIAL_CENTS),
  }),
  z.strictObject({
    kind: z.literal('band'),
    band: z.enum(COMPLEXITY_BANDS),
    label: short,
    description: reason,
    sortOrder: z.number().int().min(1).max(99),
  }),
  z
    .strictObject({
      kind: z.literal('hours'),
      dayOfWeek: z.number().int().min(1).max(7),
      opensAtMin: minute.nullable(),
      closesAtMin: minute.nullable(),
    })
    .refine(
      ({ opensAtMin, closesAtMin }) =>
        opensAtMin === null
          ? closesAtMin === null
          : closesAtMin !== null && opensAtMin < closesAtMin,
      'Opening and closing times must form a valid window, or both be blank',
    ),
  z.strictObject({
    kind: z.literal('holiday'),
    date: z.iso.date(),
    region: short.max(32),
    name: short,
    remove: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('coverage'), postalCode: short.max(16), active: z.boolean() }),
  z.strictObject({ kind: z.literal('setting'), key: z.enum(MANAGED_SETTINGS), value: z.json() }),
]);

export const managementCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('prepare'), date: z.iso.date() }),
  z.strictObject({ action: z.literal('approveWeek'), id }),
  z.strictObject({ action: z.literal('rejectWeek'), id, note: reason }),
  z.strictObject({ action: z.literal('propose'), change: managementChange }),
  z.strictObject({
    action: z.literal('reviewChange'),
    id,
    approve: z.boolean(),
    note: reason.optional(),
  }),
  z.strictObject({ action: z.literal('withdrawChange'), id }),
  z.strictObject({
    action: z.literal('provision'),
    firstName: short,
    lastName: short,
    email,
    password: newPassword,
    roles,
  }),
  z.strictObject({
    action: z.literal('updateStaff'),
    id,
    roles,
    active: z.boolean(),
    transferTo: id.optional(),
  }),
  z.strictObject({ action: z.literal('delegate'), id, days: z.number().int().min(0).max(30) }),
]);

export type ManagementChange = z.infer<typeof managementChange>;
export type ManagementCommand = z.infer<typeof managementCommand>;
