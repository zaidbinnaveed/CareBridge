import { audit, contextFor, systemPrincipal } from '@carebridge/app';
import { SYSTEM_SETTING_SPECS } from '@carebridge/domain';
import { z } from 'zod';
import { body, handle, requestMeta } from '@/server/http';
import { getApp } from '@/server/runtime';
import { requireTestMode } from '@/server/test-hooks';

const schema = z.strictObject({
  key: z.enum(Object.keys(SYSTEM_SETTING_SPECS) as [string, ...string[]]),
  value: z.unknown(),
});

/** AUTOMATED TESTS ONLY: change one SystemSetting (e.g. clear the currency). */
export const POST = (request: Request) =>
  handle(async () => {
    requireTestMode();
    const { key, value } = await body(request, schema);
    const spec = SYSTEM_SETTING_SPECS[key as keyof typeof SYSTEM_SETTING_SPECS];
    if (!spec.isValid(value))
      throw new z.ZodError([{ code: 'custom', path: ['value'], message: 'invalid', input: value }]);
    const { deps } = await getApp();
    await deps.repos.transaction(async () => {
      await deps.repos.settings.upsert({ key, value, description: spec.description });
      await audit(contextFor(deps, systemPrincipal('test-settings'), requestMeta(request)), {
        action: 'setting.updated',
        entityType: 'SystemSetting',
        entityId: key,
        after: { value },
      });
    });
    return { ok: true };
  });
