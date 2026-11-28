/**
 * Sign-in credentials for the fictional development seed. Stage 2 fills
 * these in (password hash and an enrolled TOTP secret); until then seeded
 * accounts have no password.
 */
import type { SeedAuth } from '@carebridge/app';

export function developmentSeedAuth(_key: Uint8Array): SeedAuth | null {
  return null;
}
