/**
 * What every application service receives: who is acting, when "now" is,
 * the repositories, the vendor integrations and the request metadata used in
 * the audit log. Settings are read from SystemSetting on each call (never
 * hard-coded) and passed into the pure domain rules.
 */
import { parseSystemSettings, type Actor, type SystemSettings } from '@carebridge/domain';
import type { FakeIntegrations, Integrations } from '@carebridge/integrations';
import type { Repositories } from './repositories.ts';

export type Principal =
  | {
      readonly kind: 'staff';
      readonly staffUserId: string;
      readonly actor: Extract<Actor, { kind: 'staff' }>;
    }
  | {
      readonly kind: 'nurse';
      readonly nurseId: string;
      readonly portalAccountId: string;
      readonly actor: Extract<Actor, { kind: 'nurse' }>;
    }
  | {
      readonly kind: 'family';
      readonly portalAccountId: string;
      readonly actor: Extract<Actor, { kind: 'family' }>;
    }
  | {
      readonly kind: 'partner';
      readonly portalAccountId: string;
      readonly actor: Extract<Actor, { kind: 'partner' }>;
    }
  /** Background jobs and vendor callbacks. */
  | { readonly kind: 'system'; readonly job: string }
  /** Not signed in yet (sign-up, sign-in, email verification). */
  | { readonly kind: 'anonymous' };

export interface RequestMeta {
  readonly requestId: string | null;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
}

export const NO_REQUEST: RequestMeta = { requestId: null, ipAddress: null, userAgent: null };

export interface AppDeps {
  readonly repos: Repositories;
  readonly integrations: Integrations;
  /** Control handles of the fake vendors; null once real vendors are wired (Phase 6). */
  readonly fakes: FakeIntegrations['fakes'] | null;
  /** The clock: services never call `new Date()` themselves. */
  readonly now: () => Date;
  /** Base URL of the web app (links in emails and e-signature return URLs). */
  readonly appBaseUrl: string;
  /** Key for encrypting MFA secrets at rest (32 bytes). */
  readonly secretKey: Uint8Array;
}

export interface ServiceContext extends AppDeps {
  readonly principal: Principal;
  readonly request: RequestMeta;
}

export async function loadSettings(repos: Repositories): Promise<SystemSettings> {
  return parseSystemSettings(await repos.settings.list());
}

export function staffPrincipal(
  staffUserId: string,
  roles: Extract<Actor, { kind: 'staff' }>['roles'],
  delegations: NonNullable<Extract<Actor, { kind: 'staff' }>['delegations']> = [],
): Principal {
  return {
    kind: 'staff',
    staffUserId,
    actor: { kind: 'staff', staffUserId, roles, ...(delegations.length ? { delegations } : {}) },
  };
}

export function nursePrincipal(nurseId: string, portalAccountId: string): Principal {
  return { kind: 'nurse', nurseId, portalAccountId, actor: { kind: 'nurse', nurseId } };
}

export function familyPrincipal(householdId: string, portalAccountId: string): Principal {
  return {
    kind: 'family',
    portalAccountId,
    actor: { kind: 'family', householdId, portalAccountId },
  };
}

export function partnerPrincipal(partnerId: string, portalAccountId: string): Principal {
  return {
    kind: 'partner',
    portalAccountId,
    actor: { kind: 'partner', partnerId, portalAccountId },
  };
}

export const systemPrincipal = (job: string): Principal => ({ kind: 'system', job });
