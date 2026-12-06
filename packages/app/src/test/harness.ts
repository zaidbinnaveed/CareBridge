/**
 * Test harness: an app on a controllable clock, contexts for each seeded
 * staff role and nurse, sample uploads, and an audit probe that checks
 * "every write appears in the audit log" for each service call.
 *
 * Storage: in memory by default; CAREBRIDGE_TEST_DB=postgres runs the same
 * tests on Postgres (Stage 6). Each Postgres test gets its own database,
 * copied from the migrated template and dropped when the test finishes.
 */
import type { RoleKey } from '@carebridge/domain';
import { createTestDatabase, dropTestDatabase } from '@carebridge/db/testing';
import { expect, onTestFinished } from 'vitest';
import { contextFor, createInMemoryApp, createPostgresApp, type App } from '../app.ts';
import {
  nursePrincipal,
  staffPrincipal,
  systemPrincipal,
  type ServiceContext,
} from '../context.ts';
import type { Repositories } from '../repositories.ts';
import { encryptSecret, hashPasswordSync } from '../auth/crypto.ts';

export const PDF = new TextEncoder().encode('%PDF-1.4\n% test document\n');
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** Episode A's service address (seed) and a point ~1 km away. */
export const SITE_A = { lat: 40.7506, lng: -73.9972, accuracyM: 8 };
export const FAR_A = { lat: 40.7596, lng: -73.9972, accuracyM: 8 };

const WRITE = /^(insert|update|replace|create|revoke|upsert)/;

/** Development seed credentials used when a test asks for `auth: true`. */
export const DEV_PASSWORD = 'correct horse battery staple';
export const DEV_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const SECRET_KEY = new Uint8Array(32).fill(7);
let seedAuth: { passwordHash: string; mfaSecretEnc: string } | null = null;

export const TEST_STORAGE: 'memory' | 'postgres' =
  process.env.CAREBRIDGE_TEST_DB === 'postgres' ? 'postgres' : 'memory';

let databaseCounter = 0;

async function createApp(options: Parameters<typeof createInMemoryApp>[0]): Promise<App> {
  if (TEST_STORAGE === 'memory') return createInMemoryApp(options);
  const name = `carebridge_test_w${process.env.VITEST_POOL_ID ?? '0'}_${process.pid}_${++databaseCounter}`;
  const databaseUrl = await createTestDatabase(name);
  const app = createPostgresApp({ ...options, databaseUrl });
  onTestFinished(async () => {
    try {
      await (await app.catch(() => undefined))?.close();
    } finally {
      await dropTestDatabase(name);
    }
  });
  return app;
}

export async function createHarness(
  start = new Date('2026-12-01T03:00:00Z'),
  options: { auth?: boolean } = {},
) {
  let now = start;
  const clock = () => now;
  if (options.auth && !seedAuth) {
    seedAuth = {
      passwordHash: hashPasswordSync(DEV_PASSWORD),
      mfaSecretEnc: encryptSecret(DEV_TOTP_SECRET, SECRET_KEY),
    };
  }
  const app = await createApp({
    now: clock,
    appBaseUrl: 'http://app.test',
    secretKey: SECRET_KEY,
    seed: { auth: options.auth ? seedAuth : null },
  });

  // Audit probe: count writes and audit appends made through the repositories.
  let writes = 0;
  let audits = 0;
  const repos = new Proxy(app.deps.repos, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === 'audit') {
        return {
          ...value,
          append: (row: never) => {
            audits++;
            return (value as Repositories['audit']).append(row);
          },
        };
      }
      if (typeof value === 'object' && value !== null && prop !== 'transaction') {
        return new Proxy(value, {
          get(repo, method, r) {
            const fn = Reflect.get(repo, method, r);
            if (typeof fn !== 'function') return fn;
            return (...args: unknown[]) => {
              if (typeof method === 'string' && WRITE.test(method)) writes++;
              return fn.apply(repo, args);
            };
          },
        });
      }
      return value;
    },
  }) as Repositories;
  const deps = { ...app.deps, repos };
  const tables = app.tables;

  // Seeded staff never change; their ids are read once.
  const seededStaff = await tables.staffUsers.all();
  const staffId = (role: RoleKey) => seededStaff.find((s) => s.roles.includes(role))?.id as string;
  const staff = (role: RoleKey): ServiceContext =>
    contextFor(deps, staffPrincipal(staffId(role), [role]));
  /** The nurse's CURRENT row. */
  const nurseByName = async (displayName: string) =>
    (await tables.nurses.all()).find((n) => n.displayName === displayName);
  const nurse = async (displayName: string): Promise<ServiceContext> => {
    const n = await nurseByName(displayName);
    if (!n) throw new Error(`no nurse ${displayName}`);
    return contextFor(deps, nursePrincipal(n.id, n.portalAccountId));
  };
  const system = (job = 'test') => contextFor(deps, systemPrincipal(job));
  const episodes = async () =>
    (await tables.episodes.all()).sort((a, b) => a.episodeCode.localeCompare(b.episodeCode));

  /**
   * Runs a service call and asserts that, if it wrote anything, it also
   * appended to the audit log (acceptance: "every write appears in the audit log").
   */
  async function audited<T>(call: () => Promise<T>): Promise<T> {
    const w0 = writes;
    const a0 = audits;
    const result = await call();
    if (writes > w0) expect(audits, 'a write without an audit entry').toBeGreaterThan(a0);
    return result;
  }

  return {
    app,
    deps,
    tables,
    staff,
    staffId,
    nurse,
    nurseByName,
    system,
    episodes,
    audited,
    get now() {
      return now;
    },
    setNow(d: Date) {
      now = d;
    },
    advance(ms: number) {
      now = new Date(now.getTime() + ms);
    },
    fakes: app.deps.fakes!,
    async setSetting(key: string, value: unknown) {
      const row = (await tables.settings.list()).find((r) => r.key === key);
      if (!row) throw new Error(`no setting ${key}`);
      await tables.settings.upsert({ ...row, value });
    },
  };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;

export const HOUR = 3_600_000;
export const MIN = 60_000;
export const DAY = 24 * HOUR;
