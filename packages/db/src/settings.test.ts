import { defaultSystemSettingRows } from '@carebridge/domain';
import { describe, expect, it } from 'vitest';
import { readSystemSettings, type SystemSettingReader } from './settings.ts';

const reader = (rows: { key: string; value: unknown }[]): SystemSettingReader => ({
  systemSetting: { findMany: () => Promise.resolve(rows) },
});

describe('readSystemSettings', () => {
  it('returns the business time zone stored in SystemSetting', async () => {
    const settings = await readSystemSettings(reader(defaultSystemSettingRows()));
    expect(settings.businessTimeZone).toBe('Asia/Karachi');
  });

  it('fails when the table is empty (not seeded)', async () => {
    await expect(readSystemSettings(reader([]))).rejects.toThrow(/business\.timeZone is missing/);
  });
});
