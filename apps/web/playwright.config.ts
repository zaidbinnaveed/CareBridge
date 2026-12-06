import { randomUUID } from 'node:crypto';
import { databaseUrl } from '@carebridge/db/testing';
import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const databaseName = (process.env.CAREBRIDGE_E2E_DATABASE ??=
  'carebridge_test_e2e_' + randomUUID().replaceAll('-', ''));
const postgres = process.env.CAREBRIDGE_TEST_DB !== 'memory';

// The test runner imports the development seed credentials (e2e/auth.e2e.ts),
// which refuse to load outside development and test.
(process.env as Record<string, string | undefined>).NODE_ENV ??= 'test';

export default defineConfig({
  ...(postgres ? { globalSetup: './e2e/database-cleanup.ts' } : {}),
  testDir: './e2e',
  // *.e2e.ts so Vitest's default *.test / *.spec globs never pick these up.
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // Nurses clock in on phones; the nurse portal is mobile-first.
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  // Owner decision 2026-11-28: run against a production-optimised build
  // (next build + next start), not the dev server, so no page compiles during
  // a test. It is a separate build in .next-e2e, compiled for NODE_ENV=test,
  // the only build that carries the test hooks (see next.config.ts).
  webServer: {
    command: `node scripts/serve.ts build && ${postgres ? 'node scripts/e2e-db.ts && ' : ''}node scripts/serve.ts start --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: postgres ? databaseUrl(databaseName) : '',
      CAREBRIDGE_E2E_BUILD: '1',
      ALLOW_REAL_PHI: 'false',
      CAREBRIDGE_TEST_MODE: '1',
      CAREBRIDGE_AUTH_PER_IP_LIMIT: '5000',
      APP_BASE_URL: `http://localhost:${PORT}`,
    },
  },
});
