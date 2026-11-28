import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertDevCredentialsAllowed } from './dev-credentials';

// Owner decision 2026-11-28: the app refuses to start if the development seed
// credentials are loaded outside development and test.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  delete (globalThis as { __carebridge?: unknown }).__carebridge;
});

describe('development seed credentials', () => {
  it.each(['development', 'test'])('are allowed with NODE_ENV=%s', (NODE_ENV) => {
    expect(() => assertDevCredentialsAllowed({ NODE_ENV, ALLOW_REAL_PHI: 'false' })).not.toThrow();
  });

  it.each(['production', 'staging', '', undefined])('are refused with NODE_ENV=%s', (NODE_ENV) => {
    expect(() => assertDevCredentialsAllowed({ NODE_ENV })).toThrow(/Refusing to start/);
  });

  it('are refused with ALLOW_REAL_PHI=true, even in development', () => {
    expect(() =>
      assertDevCredentialsAllowed({ NODE_ENV: 'development', ALLOW_REAL_PHI: 'true' }),
    ).toThrow(/ALLOW_REAL_PHI/);
  });

  it('loading the module in a production process throws (so the app cannot start)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.resetModules();
    await expect(import('./dev-credentials')).rejects.toThrow(/Refusing to start/);
    // ...and so does anything that loads it, such as the seed-auth helper.
    vi.resetModules();
    await expect(import('./seed-auth')).rejects.toThrow(/Refusing to start/);
  });

  it('the production runtime never loads them: it starts, and seeded accounts have no password', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOW_REAL_PHI', 'false');
    vi.stubEnv('CAREBRIDGE_SECRET_KEY', Buffer.alloc(32, 7).toString('base64'));
    vi.resetModules();
    const { getApp } = await import('./runtime');
    const app = getApp();
    const staff = app.store.t.staffUsers.all();
    expect(staff.length).toBeGreaterThan(0);
    expect(staff.every((s) => s.passwordHash === null)).toBe(true);
  });

  it('a development runtime loads them and seeds sign-in credentials', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.resetModules();
    const { getApp } = await import('./runtime');
    expect(
      getApp()
        .store.t.staffUsers.all()
        .every((s) => s.passwordHash !== null),
    ).toBe(true);
  }, 30_000);
});
