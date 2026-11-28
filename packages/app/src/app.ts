/**
 * Composition root: wires repositories, fake integrations and the clock into
 * the dependencies every service receives. Phase 1 runs on the in-memory
 * repositories and the fakes; Stage 6 adds a Postgres-backed variant.
 */
import { createFakeIntegrations } from '@carebridge/integrations';
import type { AppDeps, Principal, RequestMeta, ServiceContext } from './context.ts';
import { NO_REQUEST } from './context.ts';
import { MemoryStore } from './memory/store.ts';
import { seedMemoryStore, type SeedAuth } from './memory/seed.ts';

export interface InMemoryAppOptions {
  readonly now?: () => Date;
  readonly appBaseUrl?: string;
  /** 32-byte key for MFA secrets at rest. */
  readonly secretKey: Uint8Array;
  /** Seed the fictional development data set (and its sign-in credentials). */
  readonly seed?: { readonly auth: SeedAuth | null } | null;
}

export interface InMemoryApp {
  readonly store: MemoryStore;
  readonly deps: AppDeps;
}

export function createInMemoryApp(options: InMemoryAppOptions): InMemoryApp {
  const now = options.now ?? (() => new Date());
  const appBaseUrl = options.appBaseUrl ?? 'http://localhost:3000';
  const store = new MemoryStore({ now });
  const { integrations, fakes } = createFakeIntegrations(now, {
    signingBaseUrl: `${appBaseUrl}/dev/fake-esign`,
  });
  if (options.seed) seedMemoryStore(store, options.seed.auth);
  return {
    store,
    deps: {
      repos: store.repositories,
      integrations,
      fakes,
      now,
      appBaseUrl,
      secretKey: options.secretKey,
    },
  };
}

export function contextFor(
  deps: AppDeps,
  principal: Principal,
  request: RequestMeta = NO_REQUEST,
  overrides: { readonly now?: () => Date } = {},
): ServiceContext {
  return { ...deps, ...overrides, principal, request };
}
