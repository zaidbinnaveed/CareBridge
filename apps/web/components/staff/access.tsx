/** Server-side helpers for staff pages: forbidden handling and the currency warning. */
import { ForbiddenError, loadSettings, type ServiceContext } from '@carebridge/app';
import { unresolvedSettings } from '@carebridge/domain';
import { Alert } from '@carebridge/ui';

/** Runs a service read; a policy refusal becomes `null` (render <NoAccess />). */
export async function readOrForbidden<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ForbiddenError) return null;
    throw error;
  }
}

export function NoAccess() {
  return (
    <Alert tone="warning" role="alert" title="No access">
      You do not have access to this page.
    </Alert>
  );
}

export async function staffSettings(ctx: ServiceContext) {
  const settings = await loadSettings(ctx.repos);
  return { settings, currencyUnset: unresolvedSettings(settings).includes('money.currency') };
}

export function CurrencyWarning() {
  return (
    <Alert tone="warning" title="Currency not set">
      Currency not set (Pakistan vs US is an open question); payouts cannot be released until it is.
    </Alert>
  );
}

export async function staffName(ctx: ServiceContext): Promise<string> {
  if (ctx.principal.kind !== 'staff') return '';
  const s = await ctx.repos.staffUsers.get(ctx.principal.staffUserId);
  return s ? `${s.firstName} ${s.lastName}` : '';
}
