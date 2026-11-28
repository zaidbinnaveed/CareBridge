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
import { createInMemoryApp, type InMemoryApp } from '@carebridge/app';
import { developmentSeedAuth } from './seed-auth';

const globalForApp = globalThis as unknown as { __carebridge?: InMemoryApp };

export const isProduction = process.env.NODE_ENV === 'production';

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
      seed: { auth: developmentSeedAuth(secretKey()) },
    });
  }
  return globalForApp.__carebridge;
}

/** Test mode only: start again from a fresh seed. */
export function resetApp(): InMemoryApp {
  delete globalForApp.__carebridge;
  return getApp();
}
