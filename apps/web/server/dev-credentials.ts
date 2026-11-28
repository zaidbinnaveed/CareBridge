/**
 * Sign-in credentials of the FICTIONAL in-memory development seed (every
 * seeded staff and nurse account). Development and automated tests only.
 * Add the TOTP secret to an authenticator app to sign in locally.
 *
 * Owner decision 2026-11-28: loading this module anywhere except a
 * development or test process (NODE_ENV) or with ALLOW_REAL_PHI=true throws,
 * so an app that pulls it in refuses to start. runtime.ts only imports it
 * outside production, so production builds never contain or load it.
 */

/** Throws unless this process may hold the development seed credentials. */
export function assertDevCredentialsAllowed(env: {
  readonly NODE_ENV?: string | undefined;
  readonly ALLOW_REAL_PHI?: string | undefined;
}): void {
  if (env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test') {
    throw new Error(
      `[carebridge] Refusing to start: development seed credentials loaded with NODE_ENV=${env.NODE_ENV ?? '(unset)'}; they are allowed only in development and test.`,
    );
  }
  if (env.ALLOW_REAL_PHI === 'true') {
    throw new Error(
      '[carebridge] Refusing to start: development seed credentials loaded with ALLOW_REAL_PHI=true.',
    );
  }
}

assertDevCredentialsAllowed(process.env);

export const DEV_SEED_PASSWORD = 'carebridge-dev-only-password';
export const DEV_SEED_TOTP_SECRET = 'KRUGS4ZANFZSAYJAMZQWWZJAONSWG4TFOQ';
