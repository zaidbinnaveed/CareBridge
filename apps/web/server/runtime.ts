/**
 * The process-wide application instance and scheduler survive Next dev reloads.
 *
 * Environment:
 *   CAREBRIDGE_SECRET_KEY  base64, 32 bytes: encrypts MFA secrets at rest.
 *                          Required in production; a fixed development key is
 *                          used otherwise (fictional data only).
 *   APP_BASE_URL           public base URL (email links, e-signature return).
 *   CAREBRIDGE_TEST_MODE   "1" enables test-only endpoints and the per-request
 *                          clock header. Refused in production and with real PHI.
 */
import { MailpitEmailSender } from './mailpit';
import { assertPhiStartupGate } from '@carebridge/domain';
import {
  InMemoryJobScheduler,
  PgBossJobScheduler,
  createInMemoryApp,
  registerPhase1Jobs,
  registerPhase3Jobs,
  createPostgresApp,
  type App,
  type JobScheduler,
} from '@carebridge/app';

/**
 * True only in the e2e build (next.config.ts inlines CAREBRIDGE_E2E_BUILD at
 * build time; it is '' in every other build). That build is production-
 * optimised but compiled for NODE_ENV=test, so it behaves as a test process.
 */
const E2E_BUILD = process.env.CAREBRIDGE_E2E_BUILD === '1';

export const isProduction = process.env.NODE_ENV === 'production' && !E2E_BUILD;

/**
 * The development seed credentials are loaded only outside production (owner
 * decision 2026-11-28): the module throws if it is loaded in any process whose
 * runtime NODE_ENV is not development or test, so production must never
 * import it. With NODE_ENV and CAREBRIDGE_E2E_BUILD inlined at build time this
 * branch is dropped from production bundles altogether.
 */
const seedAuthModule = isProduction ? null : await import('./seed-auth');

const runtime = globalThis as typeof globalThis & {
  __carebridge?: Promise<App>;
  __carebridgeJobs?: Promise<JobScheduler>;
};

/** Test hooks: never in production, never with real PHI. */
export function testMode(): boolean {
  return (
    process.env.CAREBRIDGE_TEST_MODE === '1' &&
    !isProduction &&
    process.env.ALLOW_REAL_PHI !== 'true'
  );
}

function secretKey(): Uint8Array {
  const raw = process.env.CAREBRIDGE_SECRET_KEY;
  if (raw) {
    const key = Buffer.from(raw, 'base64');
    if (key.length !== 32)
      throw new Error('CAREBRIDGE_SECRET_KEY must be 32 bytes, base64-encoded');
    return new Uint8Array(key);
  }
  if (isProduction) throw new Error('CAREBRIDGE_SECRET_KEY is required in production');
  return new Uint8Array(Buffer.from('carebridge-development-only-key!', 'utf8'));
}

export function appBaseUrl(): string {
  return process.env.APP_BASE_URL ?? 'http://localhost:3000';
}

export function usesLocalDemoInbox(): boolean {
  return process.env.NODE_ENV === 'development' && !testMode() && !!process.env.DATABASE_URL;
}

async function initializeApp(): Promise<App> {
  assertPhiStartupGate(process.env.ALLOW_REAL_PHI);
  const key = secretKey();
  const options = {
    secretKey: key,
    appBaseUrl: appBaseUrl(),
    ...(usesLocalDemoInbox()
      ? {
          emailSender: new MailpitEmailSender(
            process.env.EMAIL_FROM || 'no-reply@carebridge.local',
          ),
        }
      : {}),
    seed: seedAuthModule ? { auth: seedAuthModule.developmentSeedAuth(key) } : null,
  };
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl) return createPostgresApp({ ...options, databaseUrl });
  return createInMemoryApp(options);
}

export function getApp(): Promise<App> {
  return (runtime.__carebridge ??= initializeApp().catch((error: unknown) => {
    delete runtime.__carebridge;
    throw error;
  }));
}

export function getScheduler(): Promise<JobScheduler> {
  return (runtime.__carebridgeJobs ??= getApp()
    .then((app) => {
      const databaseUrl = process.env.DATABASE_URL;
      const scheduler =
        app.storage === 'postgres' && databaseUrl
          ? new PgBossJobScheduler(app.deps, databaseUrl)
          : new InMemoryJobScheduler(app.deps);
      registerPhase1Jobs(scheduler);
      registerPhase3Jobs(scheduler);
      return scheduler;
    })
    .catch((error: unknown) => {
      delete runtime.__carebridgeJobs;
      throw error;
    }));
}
