/** A leaf module (no pg, no drizzle), so vitest.config.ts can import it. */
/** The unit and integration tests' own buckets, so they never write into the shop's dev ones. */
export const TEST_BUCKETS = { originals: 'newlook-test-originals', public: 'newlook-test-public' } as const;

/** The S3 settings the test runners set on top of the environment (vitest `test.env`). */
export function testS3Env(env: Record<string, string | undefined>): {
  S3_BUCKET_ORIGINALS: string;
  S3_BUCKET_PUBLIC: string;
  S3_PUBLIC_URL: string;
} {
  const endpoint = (env.S3_ENDPOINT ?? 'http://localhost:8333').replace(/\/+$/, '');
  return {
    S3_BUCKET_ORIGINALS: TEST_BUCKETS.originals,
    S3_BUCKET_PUBLIC: TEST_BUCKETS.public,
    S3_PUBLIC_URL: `${endpoint}/${TEST_BUCKETS.public}`,
  };
}
