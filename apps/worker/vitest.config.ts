import { testS3Env } from '@newlook/db/test-buckets';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  // Pure tests run anywhere; the handler and queue tests use compose Postgres, Redis and SeaweedFS (like CI's `pnpm test`).
  test: {
    env: testS3Env(process.env),
    globalSetup: './vitest.global-setup.ts',
    globals: true,
    include: ['src/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
