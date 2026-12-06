import 'server-only';
import { Redis } from 'ioredis';
import type { S3Client } from '@aws-sdk/client-s3';
import { getDb } from '@newlook/db';
import { createS3Client, s3ConfigFromEnv, type S3Config } from '@newlook/db/s3';

const g = globalThis as unknown as {
  __newlookRedis?: Redis;
  __newlookS3?: { s3: S3Client; cfg: S3Config };
};

export function getRedis(): Redis {
  g.__newlookRedis ??= new Redis(process.env.REDIS_URL ?? 'redis://localhost:16379', {
    maxRetriesPerRequest: 2,
  });
  return g.__newlookRedis;
}

export { getDb };

/** One S3 client per process, for photo uploads. */
export function getS3(): { s3: S3Client; cfg: S3Config } {
  if (!g.__newlookS3) {
    const cfg = s3ConfigFromEnv();
    g.__newlookS3 = { s3: createS3Client(cfg), cfg };
  }
  return g.__newlookS3;
}
