import { testS3Env } from '@newlook/db/test-buckets';
import { defineConfig } from 'vitest/config';
// testS3Env: a test that reads the S3 settings gets the newlook-test-* buckets, never the dev ones.
export default defineConfig({
  test: { env: testS3Env(process.env), globals: true, include: ['**/*.test.ts'], testTimeout: 40_000 },
});
