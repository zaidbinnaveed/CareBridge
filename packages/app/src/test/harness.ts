/**
 * Test harness: an in-memory app on a controllable clock, contexts for each
 * seeded staff role and nurse, sample uploads, and an audit probe that checks
 * "every write appears in the audit log" for each service call.
 */
import type { RoleKey } from '@carebridge/domain';
import { expect } from 'vitest';
import { contextFor, createInMemoryApp } from '../app.ts';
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

export function createHarness(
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
  const app = createInMemoryApp({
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
  const store = app.store;

  const staffId = (role: RoleKey) =>
    store.t.staffUsers.all().find((s) => s.roles.includes(role))?.id as string;
  const staff = (role: RoleKey): ServiceContext =>
    contextFor(deps, staffPrincipal(staffId(role), [role]));
  const nurseByName = (displayName: string) =>
    store.t.nurses.all().find((n) => n.displayName === displayName);
  const nurse = (displayName: string): ServiceContext => {
    const n = nurseByName(displayName);
    if (!n) throw new Error(`no nurse ${displayName}`);
    return contextFor(deps, nursePrincipal(n.id, n.portalAccountId));
  };
  const system = (job = 'test') => contextFor(deps, systemPrincipal(job));
  const episodes = () =>
    store.t.episodes.all().sort((a, b) => a.episodeCode.localeCompare(b.episodeCode));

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
    store,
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
    setSetting(key: string, value: unknown) {
      const row = store.t.settings.get(key);
      if (!row) throw new Error(`no setting ${key}`);
      store.t.settings.set(key, { ...row, value });
    },
  };
}

export type Harness = ReturnType<typeof createHarness>;

export const HOUR = 3_600_000;
export const MIN = 60_000;
export const DAY = 24 * HOUR;
