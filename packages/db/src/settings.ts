import { parseSystemSettings, type SystemSettings } from '@carebridge/domain';

/** Structural slice of PrismaClient needed to read settings (no generated client needed). */
export interface SystemSettingReader {
  systemSetting: {
    findMany(): PromiseLike<{ key: string; value: unknown }[]>;
  };
}

/**
 * Reads SystemSetting rows and returns typed settings. Throws if any known
 * setting is missing or invalid; there is no silent fallback to defaults.
 */
export async function readSystemSettings(db: SystemSettingReader): Promise<SystemSettings> {
  return parseSystemSettings(await db.systemSetting.findMany());
}
