import { describe, expect, it } from 'vitest';
import {
  SystemSettingsError,
  defaultSystemSettingRows,
  isValidPostalCode,
  parseSystemSettings,
  unresolvedSettings,
} from './settings.ts';

describe('system settings', () => {
  it('defaults the business time zone to Asia/Karachi', () => {
    const settings = parseSystemSettings(defaultSystemSettingRows());
    expect(settings.businessTimeZone).toBe('Asia/Karachi');
  });

  it('round-trips every default through parseSystemSettings', () => {
    expect(parseSystemSettings(defaultSystemSettingRows())).toEqual({
      businessTimeZone: 'Asia/Karachi',
      geofenceRadiusM: 150,
      clockWindowBeforeStartMin: 15,
      handoverWindowMin: 60,
      timesheetVarianceToleranceMin: 15,
      fatigueConsecutiveLongDays: 3,
      fatigueSameNurseStreakDays: 7,
      callbackBusinessMinutes: 120,
      partnerCareStartedPoints: 50,
      nteNotifyThresholdPct: 80,
      credentialAlertThresholdsDays: [60, 30, 14],
      clinicalKeywords: expect.arrayContaining(['diagnosis', 'clinical note']),
      currency: 'PKR',
      postalCodePattern: String.raw`^\d{5}$`,
      surchargeMultiplierPct: { HOLIDAY: 100, RUSH: 100 },
      authMaxFailedAttempts: 5,
      authLockoutMinutes: 15,
      authSessionIdleMinutes: 30,
      authSessionAbsoluteHours: 12,
      authNurseSessionIdleMinutes: 840,
      authNurseSessionAbsoluteHours: 24,
      authTrustedDeviceDays: 30,
    });
  });

  it('defaults the currency to PKR (owner decision 2026-11-28); clearing it is flagged', () => {
    const settings = parseSystemSettings(defaultSystemSettingRows());
    expect(settings.currency).toBe('PKR');
    expect(unresolvedSettings(settings)).toEqual([]);
    const cleared = defaultSystemSettingRows().map((r) =>
      r.key === 'money.currency' ? { ...r, value: null } : r,
    );
    expect(unresolvedSettings(parseSystemSettings(cleared))).toEqual(['money.currency']);
  });

  it('checks postal codes against the configured pattern', () => {
    const settings = parseSystemSettings(defaultSystemSettingRows());
    expect(isValidPostalCode('10001', settings)).toBe(true);
    expect(isValidPostalCode('54000', settings)).toBe(true);
    expect(isValidPostalCode('1000', settings)).toBe(false);
    expect(isValidPostalCode('SW1A 1AA', { postalCodePattern: '^[A-Z0-9 ]{5,8}$' })).toBe(true);
  });

  it('reads values from the rows, not the defaults', () => {
    const rows = defaultSystemSettingRows().map((r) =>
      r.key === 'business.timeZone' ? { ...r, value: 'Asia/Dubai' } : r,
    );
    expect(parseSystemSettings(rows).businessTimeZone).toBe('Asia/Dubai');
  });

  it('fails loudly when a setting is missing (no silent default)', () => {
    const rows = defaultSystemSettingRows().filter((r) => r.key !== 'business.timeZone');
    expect(() => parseSystemSettings(rows)).toThrow(/business\.timeZone is missing/);
  });

  it.each([
    ['business.timeZone', 'Mars/Olympus'],
    ['clock.geofenceRadiusM', 0],
    ['clock.geofenceRadiusM', '150'],
    ['nte.notifyThresholdPct', 120],
    ['credential.alertThresholdsDays', []],
    ['privacy.clinicalKeywords', ['']],
    ['money.currency', 'usd'],
    ['money.currency', 'DOLLARS'],
    ['address.postalCodePattern', '('],
    ['pay.surchargeMultiplierPct', { HOLIDAY: 90, RUSH: 100 }],
    ['pay.surchargeMultiplierPct', { HOLIDAY: 150 }],
    ['auth.maxFailedAttempts', 0],
  ])('rejects invalid %s = %j', (key, value) => {
    const rows = defaultSystemSettingRows().map((r) => (r.key === key ? { ...r, value } : r));
    expect(() => parseSystemSettings(rows)).toThrow(SystemSettingsError);
  });

  it('ignores unknown keys', () => {
    const rows = [...defaultSystemSettingRows(), { key: 'future.setting', value: 1 }];
    expect(() => parseSystemSettings(rows)).not.toThrow();
  });
});
