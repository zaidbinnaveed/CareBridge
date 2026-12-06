import { defineConfig } from 'vitest/config';

const postgres = process.env.CAREBRIDGE_TEST_DB === 'postgres';

export default defineConfig({
  test: {
    // Password hashing (scrypt, N=2^17) is deliberately slow; auth tests hash
    // many times and can exceed the 5 s default when every file runs at once.
    testTimeout: postgres ? 60_000 : 30_000,
    ...(postgres ? { hookTimeout: 60_000, maxWorkers: 2 } : {}),
    // CAREBRIDGE_TEST_DB=postgres runs the same suite on Postgres (Stage 6):
    // each test gets its own database copied from the migrated template.
    globalSetup: postgres ? ['./src/test/global-setup.ts'] : [],
  },
});
