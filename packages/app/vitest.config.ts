import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Password hashing (scrypt, N=2^17) is deliberately slow; auth tests hash
    // many times and can exceed the 5 s default when every file runs at once.
    testTimeout: 30_000,
  },
});
