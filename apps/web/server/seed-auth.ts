/**
 * Credentials for the fictional development seed: one shared password (hashed
 * once at start-up) and one enrolled TOTP secret (encrypted at rest like any
 * other). See dev-credentials.ts.
 */
import { encryptSecret, hashPasswordSync, type SeedAuth } from '@carebridge/app';
import { DEV_SEED_PASSWORD, DEV_SEED_TOTP_SECRET } from './dev-credentials';

export function developmentSeedAuth(key: Uint8Array): SeedAuth | null {
  if (process.env.ALLOW_REAL_PHI === 'true') return null;
  return {
    passwordHash: hashPasswordSync(DEV_SEED_PASSWORD),
    mfaSecretEnc: encryptSecret(DEV_SEED_TOTP_SECRET, key),
  };
}
