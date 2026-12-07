/**
 * Creates the two buckets and makes `public` readable by anyone (product photos).
 * Talks plain S3, so it works the same on SeaweedFS (local/server) and any other S3.
 * Safe to run again: existing buckets are kept. Run with `pnpm s3:init`.
 */
import { pathToFileURL } from 'node:url';
import {
  S3NotReadyError,
  createS3Client,
  ensureBuckets,
  isRetryableS3Error,
  publicReadPolicy,
  retryUntilReady,
  s3ConfigFromEnv,
  type RetryOptions,
  type S3Config,
} from '@newlook/db/s3';

// The helpers live in @newlook/db/s3: the web app uploads photos with them, and the e2e makes its
// own buckets with ensureBuckets.
export {
  S3NotReadyError,
  createS3Client,
  ensureBuckets,
  isRetryableS3Error,
  publicReadPolicy,
  retryUntilReady,
  s3ConfigFromEnv,
  type RetryOptions,
  type S3Config,
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cfg = s3ConfigFromEnv();
  ensureBuckets(cfg)
    .then(() => console.log(`buckets ready: ${cfg.originalsBucket}, ${cfg.publicBucket} (public read)`))
    .catch((e: Error) => {
      console.error(`could not set up buckets: ${e.name}: ${e.message}`);
      process.exit(1);
    });
}
