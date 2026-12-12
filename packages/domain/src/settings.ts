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
  /** N-4.4: the relief shift starts within this many minutes of the shift's end. */
  readonly handoverWindowMin: number;
  readonly timesheetVarianceToleranceMin: number;
  readonly fatigueConsecutiveLongDays: number;
  readonly fatigueSameNurseStreakDays: number;
  readonly callbackBusinessMinutes: number;
  readonly partnerCareStartedPoints: number;
  readonly nteNotifyThresholdPct: number;
  readonly credentialAlertThresholdsDays: readonly number[];
  readonly clinicalKeywords: readonly string[];
  /**
   * ISO 4217 currency for money amounts. Default PKR (owner decision
   * 2026-11-28); configurable. If an admin clears it (null), code that needs a
   * currency (payout rail submissions) refuses to run and staff screens warn.
   */
  readonly currency: string | null;
  /** Postal-code format (regular expression source); US ZIP and PK codes are both 5 digits. */
  readonly postalCodePattern: string;
  /** Pay multiplier per surcharge tag, in percent (100 = no uplift). Assumption 4, open. */
  readonly surchargeMultiplierPct: Readonly<Record<'HOLIDAY' | 'RUSH', number>>;
  /** Failed sign-in attempts (password or MFA code) before the account locks. */
  readonly authMaxFailedAttempts: number;
  readonly authLockoutMinutes: number;
  /** STAFF sessions expire after this much inactivity... */
  readonly authSessionIdleMinutes: number;
  /** ...and never last longer than this. */
  readonly authSessionAbsoluteHours: number;
  /** NURSE portal sessions: idle timeout (owner decision: 14 h, a whole shift)... */
  readonly authNurseSessionIdleMinutes: number;
  /** ...and maximum lifetime. */
  readonly authNurseSessionAbsoluteHours: number;
  /** Nurse portal: how long a trusted device remembers MFA (owner decision: 30 days). */
  readonly authTrustedDeviceDays: number;
}

interface SettingSpec<K extends keyof SystemSettings> {
  readonly field: K;
  readonly description: string;
  readonly defaultValue: SystemSettings[K];
  readonly isValid: (value: unknown) => boolean;
}

const positiveInt = (v: unknown) => Number.isInteger(v) && (v as number) > 0;
const isRegexSource = (v: unknown) => {
  if (typeof v !== 'string' || v === '') return false;
  try {
    new RegExp(v, 'u');
    return true;
  } catch {
    return false;
  }
};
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
  'clock.handoverWindowMin': {
    field: 'handoverWindowMin',
    description:
      'Relief shift for a replacement-required shift starts within this many minutes of its end (N-4.4)',
    defaultValue: 60,
    isValid: positiveInt,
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
  'partner.careStartedPoints': {
    field: 'partnerCareStartedPoints',
    description: 'Non-monetary partner points earned once when a referral starts care',
    defaultValue: 50,
    isValid: (v: unknown) => positiveInt(v) && Number(v) <= 300,
  },
  'operations.callbackBusinessMinutes': {
    field: 'callbackBusinessMinutes',
    description: 'Business minutes allowed for the first callback',
    defaultValue: 120,
    isValid: (v: unknown) => positiveInt(v) && Number(v) <= 1440,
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
  'money.currency': {
    field: 'currency',
    description: 'ISO 4217 currency for money amounts (owner decision 2026-11-28: PKR)',
    defaultValue: 'PKR',
    isValid: (v: unknown) => v === null || (typeof v === 'string' && /^[A-Z]{3}$/.test(v)),
  },
  'address.postalCodePattern': {
    field: 'postalCodePattern',
    description: 'Postal-code format as a regular expression (US ZIP and PK codes are 5 digits)',
    defaultValue: String.raw`^\d{5}$`,
    isValid: isRegexSource,
  },
  'pay.surchargeMultiplierPct': {
    field: 'surchargeMultiplierPct',
    description:
      'Contractor pay multiplier per surcharge tag in percent; 100 = no uplift (assumption 4, open)',
    defaultValue: { HOLIDAY: 100, RUSH: 100 },
    isValid: (v: unknown) => {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
      const r = v as Record<string, unknown>;
      return ['HOLIDAY', 'RUSH'].every((k) => Number.isInteger(r[k]) && (r[k] as number) >= 100);
    },
  },
  'auth.maxFailedAttempts': {
    field: 'authMaxFailedAttempts',
    description: 'Failed sign-in attempts (password or MFA code) before the account locks',
    defaultValue: 5,
    isValid: positiveInt,
  },
  'auth.lockoutMinutes': {
    field: 'authLockoutMinutes',
    description: 'How long a locked account stays locked',
    defaultValue: 15,
    isValid: positiveInt,
  },
  'auth.sessionIdleMinutes': {
    field: 'authSessionIdleMinutes',
    description: 'Staff portal sessions expire after this many minutes without activity',
    defaultValue: 30,
    isValid: positiveInt,
  },
  'auth.sessionAbsoluteHours': {
    field: 'authSessionAbsoluteHours',
    description: 'Maximum staff portal session lifetime in hours',
    defaultValue: 12,
    isValid: positiveInt,
  },
  'auth.nurseSessionIdleMinutes': {
    field: 'authNurseSessionIdleMinutes',
    description:
      'Nurse portal sessions expire after this many minutes without activity (owner: 14 h)',
    defaultValue: 14 * 60,
    isValid: positiveInt,
  },
  'auth.nurseSessionAbsoluteHours': {
    field: 'authNurseSessionAbsoluteHours',
    description: 'Maximum nurse portal session lifetime in hours (at least the idle timeout)',
    defaultValue: 24,
    isValid: positiveInt,
  },
  'auth.trustedDeviceDays': {
    field: 'authTrustedDeviceDays',
    description: 'Nurse portal: days a trusted device skips the MFA code at sign-in (revocable)',
    defaultValue: 30,
    isValid: positiveInt,
  },
} as const satisfies { [key: string]: SettingSpec<keyof SystemSettings> };

/** Settings that are unset and block something; flagged on the staff screens. */
export function unresolvedSettings(settings: SystemSettings): string[] {
  return settings.currency === null ? ['money.currency'] : [];
}

/** True when `postalCode` matches the configured format. */
export function isValidPostalCode(
  postalCode: string,
  settings: Pick<SystemSettings, 'postalCodePattern'>,
): boolean {
  return new RegExp(settings.postalCodePattern, 'u').test(postalCode);
}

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
    const copy = Array.isArray(value)
      ? [...value]
      : typeof value === 'object' && value !== null
        ? { ...value }
        : value;
    return { key, value: copy, description: spec.description };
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
