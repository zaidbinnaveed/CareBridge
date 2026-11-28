import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;

// The test runner imports the development seed credentials (e2e/auth.e2e.ts),
// which refuse to load outside development and test.
(process.env as Record<string, string | undefined>).NODE_ENV ??= 'test';

export default defineConfig({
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
  webServer: {
    command: `node scripts/serve.ts dev --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: {
      // `next dev` is a development server whatever the runner's NODE_ENV is.
      NODE_ENV: 'development',
      ALLOW_REAL_PHI: 'false',
      CAREBRIDGE_TEST_MODE: '1',
      CAREBRIDGE_AUTH_PER_IP_LIMIT: '5000',
      APP_BASE_URL: `http://localhost:${PORT}`,
    },
  },
});
