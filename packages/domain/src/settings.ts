/**
 * Tunable business parameters. The database table SystemSetting is the source
 * of truth at runtime; the values below are only the defaults the seed writes
 * into it. Code reads settings from the table (see `parseSystemSettings`) and
 * passes them into the pure rules, which never hard-code them.
 */
import { CLINICAL_KEYWORDS } from './privacy/clinical-keywords.ts';
import { isValidTimeZone } from './time.ts';

export interface SystemSettings {
  /** IANA zone used for ID years, SLA timers, calendars and expiry dates. */
  readonly businessTimeZone: string;
  readonly geofenceRadiusM: number;
  readonly clockWindowBeforeStartMin: number;
  readonly timesheetVarianceToleranceMin: number;
  readonly fatigueConsecutiveLongDays: number;
  readonly fatigueSameNurseStreakDays: number;
  readonly nteNotifyThresholdPct: number;
  readonly credentialAlertThresholdsDays: readonly number[];
  readonly clinicalKeywords: readonly string[];
}

interface SettingSpec<K extends keyof SystemSettings> {
  readonly field: K;
  readonly description: string;
  readonly defaultValue: SystemSettings[K];
  readonly isValid: (value: unknown) => boolean;
}

const positiveInt = (v: unknown) => Number.isInteger(v) && (v as number) > 0;
const stringList = (v: unknown) =>
  Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string' && s.trim() !== '');

/** Setting key (as stored in SystemSetting.key) -> spec. */
export const SYSTEM_SETTING_SPECS = {
  'business.timeZone': {
    field: 'businessTimeZone',
    description: 'Business time zone (IANA): ID years, SLA timers, calendars, expiry dates',
    defaultValue: 'Asia/Karachi',
    isValid: (v: unknown) => typeof v === 'string' && isValidTimeZone(v),
  },
  'clock.geofenceRadiusM': {
    field: 'geofenceRadiusM',
    description: 'Clock-in/out geofence radius in metres (N-4.1, N-4.3)',
    defaultValue: 150,
    isValid: positiveInt,
  },
  'clock.windowBeforeStartMin': {
    field: 'clockWindowBeforeStartMin',
    description: 'Clock-in opens this many minutes before shift start (N-4.1)',
    defaultValue: 15,
    isValid: (v: unknown) => Number.isInteger(v) && (v as number) >= 0,
  },
  'timesheet.varianceToleranceMin': {
    field: 'timesheetVarianceToleranceMin',
    description: 'Clock vs schedule variance beyond this sends a timesheet to Exception (BR-9)',
    defaultValue: 15,
    isValid: (v: unknown) => Number.isInteger(v) && (v as number) >= 0,
  },
  'fatigue.consecutiveLongDays': {
    field: 'fatigueConsecutiveLongDays',
    description: 'Fatigue soft warning after this many consecutive 16 h days (BR-13)',
    defaultValue: 3,
    isValid: positiveInt,
  },
  'fatigue.sameNurseStreakDays': {
    field: 'fatigueSameNurseStreakDays',
    description:
      'Fatigue soft warning for a same-nurse, same-episode streak of this many days (BR-13)',
    defaultValue: 7,
    isValid: positiveInt,
  },
  'nte.notifyThresholdPct': {
    field: 'nteNotifyThresholdPct',
    description: 'Default weekly NTE notify threshold (percent of cap)',
    defaultValue: 80,
    isValid: (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 100,
  },
  'credential.alertThresholdsDays': {
    field: 'credentialAlertThresholdsDays',
    description: 'Days before expiry at which credential alerts fire (BR-14)',
    defaultValue: [60, 30, 14],
    isValid: (v: unknown) => Array.isArray(v) && v.length > 0 && v.every(positiveInt),
  },
  'privacy.clinicalKeywords': {
    field: 'clinicalKeywords',
    description: 'Free-text clinical keyword soft-warning list',
    defaultValue: CLINICAL_KEYWORDS,
    isValid: stringList,
  },
} as const satisfies { [key: string]: SettingSpec<keyof SystemSettings> };

export type SystemSettingKey = keyof typeof SYSTEM_SETTING_SPECS;

/** Rows the seed inserts into SystemSetting. */
export function defaultSystemSettingRows(): {
  key: SystemSettingKey;
  value: unknown;
  description: string;
}[] {
  return (Object.keys(SYSTEM_SETTING_SPECS) as SystemSettingKey[]).map((key) => {
    const spec = SYSTEM_SETTING_SPECS[key];
    const value = spec.defaultValue;
    return { key, value: Array.isArray(value) ? [...value] : value, description: spec.description };
  });
}

export class SystemSettingsError extends Error {
  override readonly name = 'SystemSettingsError';
}

/**
 * Builds typed settings from SystemSetting rows. Every known key must be
 * present and valid; there is no silent fallback to defaults, so a missing or
 * corrupted setting fails loudly. Unknown keys are ignored.
 */
export function parseSystemSettings(
  rows: readonly { key: string; value: unknown }[],
): SystemSettings {
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const problems: string[] = [];
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(SYSTEM_SETTING_SPECS) as SystemSettingKey[]) {
    const spec = SYSTEM_SETTING_SPECS[key];
    if (!byKey.has(key)) {
      problems.push(`${key} is missing`);
      continue;
    }
    const value = byKey.get(key);
    if (!spec.isValid(value)) {
      problems.push(`${key} has an invalid value ${JSON.stringify(value)}`);
      continue;
    }
    out[spec.field] = value;
  }
  if (problems.length > 0) throw new SystemSettingsError(`SystemSetting: ${problems.join('; ')}`);
  return out as unknown as SystemSettings;
}
