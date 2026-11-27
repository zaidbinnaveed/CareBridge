import { describe, expect, it } from 'vitest';
import { SystemSettingsError, defaultSystemSettingRows, parseSystemSettings } from './settings.ts';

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
      timesheetVarianceToleranceMin: 15,
      fatigueConsecutiveLongDays: 3,
      fatigueSameNurseStreakDays: 7,
      nteNotifyThresholdPct: 80,
      credentialAlertThresholdsDays: [60, 30, 14],
      clinicalKeywords: expect.arrayContaining(['diagnosis', 'clinical note']),
    });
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
  ])('rejects invalid %s = %j', (key, value) => {
    const rows = defaultSystemSettingRows().map((r) => (r.key === key ? { ...r, value } : r));
    expect(() => parseSystemSettings(rows)).toThrow(SystemSettingsError);
  });

  it('ignores unknown keys', () => {
    const rows = [...defaultSystemSettingRows(), { key: 'future.setting', value: 1 }];
    expect(() => parseSystemSettings(rows)).not.toThrow();
  });
});
