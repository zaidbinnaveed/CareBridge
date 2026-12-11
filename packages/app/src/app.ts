/**
 * Composition root: wires repositories, fake integrations and the clock into
 * the dependencies every service receives. Two storages behind the same
 * repository interfaces: in-memory (unit tests, no database) and Postgres
 * (Stage 6: local development, the e2e suite, later production).
 */
import { randomUUID } from 'node:crypto';
import { createFakeIntegrations, type EmailSender } from '@carebridge/integrations';
import type { AppDeps, Principal, RequestMeta, ServiceContext } from './context.ts';
import { NO_REQUEST } from './context.ts';
import { seedOperations } from './operations-seed.ts';
import { MemoryStore } from './memory/store.ts';
import { PrismaStore } from './prisma/store.ts';
import { applyDevelopmentSignIn, seedDevelopmentData, type SeedAuth } from './seed.ts';
import type { DataTables } from './tables.ts';

export interface AppOptions {
  readonly now?: () => Date;
  readonly appBaseUrl?: string;
  readonly emailSender?: EmailSender;
  /** 32-byte key for MFA secrets at rest. */
  readonly secretKey: Uint8Array;
  /**
   * The fictional development data set and its sign-in credentials
   * (development and tests only). In memory it is always written; in
   * Postgres only into an empty database (see createPostgresApp).
   */
  readonly seed?: { readonly auth: SeedAuth | null } | null;
}

interface BaseApp {
  readonly deps: AppDeps;
  /** Raw tables for the seed and tests; services use deps.repos. */
  readonly tables: DataTables;
  close(): Promise<void>;
}

export interface InMemoryApp extends BaseApp {
  readonly storage: 'memory';
  readonly store: MemoryStore;
}

export interface PostgresApp extends BaseApp {
  readonly storage: 'postgres';
  readonly store: PrismaStore;
}

export type App = InMemoryApp | PostgresApp;

function depsFor(
  repos: AppDeps['repos'],
  options: AppOptions,
): AppDeps & { readonly now: () => Date } {
  const now = options.now ?? (() => new Date());
  const appBaseUrl = options.appBaseUrl ?? 'http://localhost:3000';
  const { integrations, fakes } = createFakeIntegrations(now, {
    ...(options.emailSender ? { emailSender: options.emailSender } : {}),
    commercialEnvelopeId: () => 'fake-commercial-' + randomUUID(),
    signingBaseUrl: `${appBaseUrl}/dev/fake-esign`,
  });
  return { repos, integrations, fakes, now, appBaseUrl, secretKey: options.secretKey };
}

export async function createInMemoryApp(options: AppOptions): Promise<InMemoryApp> {
  const now = options.now ?? (() => new Date());
  const store = new MemoryStore({ now });
  const deps = depsFor(store.repositories, { ...options, now });
  if (options.seed) {
    await seedDevelopmentData(store.tables, now(), options.seed.auth);
    await seedOperations(deps);
  }
  return {
    storage: 'memory',
    store,
    tables: store.tables,
    deps,
    close: async () => undefined,
  };
}

/**
 * Postgres storage. With `seed`, an EMPTY database (no staff user) gets the
 * development data set; a database seeded by `prisma db seed` (no passwords)
 * gets only the development sign-in credentials on its seeded accounts. A
 * database with real accounts is never touched: `seed` is only ever passed
 * outside production (apps/web/server/runtime.ts).
 */
export async function createPostgresApp(
  options: AppOptions & { readonly databaseUrl?: string },
): Promise<PostgresApp> {
  const now = options.now ?? (() => new Date());
  const store = new PrismaStore({
    now,
    ...(options.databaseUrl !== undefined ? { databaseUrl: options.databaseUrl } : {}),
  });
  const deps = depsFor(store.repositories, { ...options, now });
  try {
    await store.client.$connect();
    const seed = options.seed;
    if (seed) {
      await store.transaction(async () => {
        const empty = (await store.tables.staffUsers.all()).length === 0;
        if (empty) await seedDevelopmentData(store.tables, now(), seed.auth);
        else if (seed.auth) await applyDevelopmentSignIn(store.tables, seed.auth);
        await seedOperations(deps);
      });
    }
  } catch (error) {
    await store.disconnect();
    throw error;
  }
  return {
    storage: 'postgres',
    store,
    tables: store.tables,
    deps,
    close: () => store.disconnect(),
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
