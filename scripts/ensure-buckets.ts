/**
 * Creates the two buckets and makes `public` readable by anyone (product photos).
 * Talks plain S3, so it works the same on SeaweedFS (local/server) and any other S3.
 * Safe to run again: existing buckets are kept. Run with `pnpm s3:init`.
 */
import { pathToFileURL } from 'node:url';
import { CreateBucketCommand, PutBucketPolicyCommand, S3Client } from '@aws-sdk/client-s3';

export interface S3Config {
  endpoint: string;
  region: string;
  accessKey: string;
  secretKey: string;
  originalsBucket: string;
  publicBucket: string;
}

export function s3ConfigFromEnv(env: NodeJS.ProcessEnv = process.env): S3Config {
  return {
    endpoint: env.S3_ENDPOINT ?? 'http://localhost:8333',
    region: env.S3_REGION ?? 'us-east-1',
    accessKey: env.S3_ACCESS_KEY ?? 'newlook',
    secretKey: env.S3_SECRET_KEY ?? 'newlook-secret',
    originalsBucket: env.S3_BUCKET_ORIGINALS ?? 'originals',
    publicBucket: env.S3_BUCKET_PUBLIC ?? 'public',
  };
}

export function createS3Client(cfg: S3Config): S3Client {
  return new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    forcePathStyle: true,
    credentials: { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey },
  });
}

export function publicReadPolicy(bucket: string): string {
  return JSON.stringify({
    Version: '2012-10-17',
    Statement: [
      { Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: `arn:aws:s3:::${bucket}/*` },
    ],
  });
}

const ALREADY_THERE = new Set(['BucketAlreadyOwnedByYou', 'BucketAlreadyExists']);

async function createBucket(s3: S3Client, bucket: string): Promise<void> {
  try {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  } catch (e) {
    if (!(e instanceof Error && ALREADY_THERE.has(e.name))) throw e;
  }
}

export async function ensureBuckets(cfg: S3Config = s3ConfigFromEnv()): Promise<void> {
  const s3 = createS3Client(cfg);
  try {
    await createBucket(s3, cfg.originalsBucket);
    await createBucket(s3, cfg.publicBucket);
    await s3.send(
      new PutBucketPolicyCommand({ Bucket: cfg.publicBucket, Policy: publicReadPolicy(cfg.publicBucket) }),
    );
  } finally {
    s3.destroy();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cfg = s3ConfigFromEnv();
  ensureBuckets(cfg)
    .then(() => console.log(`buckets ready: ${cfg.originalsBucket}, ${cfg.publicBucket} (public read)`))
    .catch((e: Error) => {
      console.error(`could not set up buckets: ${e.name}: ${e.message}`);
      process.exit(1);
    });
}
