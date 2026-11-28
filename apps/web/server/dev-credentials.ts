/**
 * Sign-in credentials of the FICTIONAL in-memory development seed (every
 * seeded staff and nurse account). Development and automated tests only: the
 * seed refuses to run with ALLOW_REAL_PHI=true, and Stage 6's Postgres seed
 * creates accounts without passwords. Add the TOTP secret to an
 * authenticator app to sign in locally.
 */
export const DEV_SEED_PASSWORD = 'carebridge-dev-only-password';
export const DEV_SEED_TOTP_SECRET = 'KRUGS4ZANFZSAYJAMZQWWZJAONSWG4TFOQ';
