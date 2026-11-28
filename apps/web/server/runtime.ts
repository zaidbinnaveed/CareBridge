/**
 * The process-wide application instance. Phase 1 runs on the in-memory
 * repositories and the fake vendors; the instance lives on globalThis so it
 * survives Next's dev reloads. Stage 6 swaps in Postgres.
 *
 * Environment:
 *   CAREBRIDGE_SECRET_KEY  base64, 32 bytes: encrypts MFA secrets at rest.
 *                          Required in production; a fixed development key is
 *                          used otherwise (fictional data only).
 *   APP_BASE_URL           public base URL (email links, e-signature return).
 *   CAREBRIDGE_TEST_MODE   "1" enables test-only endpoints and the per-request
 *                          clock header. Refused in production and with real PHI.
 */
import { assertPhiStartupGate } from '@carebridge/domain';
import {
  InMemoryJobScheduler,
  createInMemoryApp,
  registerPhase1Jobs,
  type InMemoryApp,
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

const globalForApp = globalThis as unknown as { __carebridge?: InMemoryApp };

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

export function getApp(): InMemoryApp {
  if (!globalForApp.__carebridge) {
    // Defence in depth: the launcher already checked before listening (scripts/serve.ts).
    assertPhiStartupGate(process.env.ALLOW_REAL_PHI);
    globalForApp.__carebridge = createInMemoryApp({
      secretKey: secretKey(),
      appBaseUrl: appBaseUrl(),
      seed: { auth: seedAuthModule?.developmentSeedAuth(secretKey()) ?? null },
    });
  }
  return globalForApp.__carebridge;
}

const globalForJobs = globalThis as unknown as { __carebridgeJobs?: InMemoryJobScheduler };

/**
 * The process-wide job scheduler (pg-boss replaces it in Stage 6). Timers
 * start from instrumentation.ts, except in test mode, where the e2e suite
 * runs jobs explicitly (time-travelled) through /api/test/jobs.
 */
export function getScheduler(): InMemoryJobScheduler {
  if (!globalForJobs.__carebridgeJobs) {
    const scheduler = new InMemoryJobScheduler(getApp().deps);
    registerPhase1Jobs(scheduler);
    globalForJobs.__carebridgeJobs = scheduler;
  }
  return globalForJobs.__carebridgeJobs;
}
