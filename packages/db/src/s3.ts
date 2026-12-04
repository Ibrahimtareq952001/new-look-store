/**
 * The S3 connection (SeaweedFS locally and on the server). Shared by the web app (photo uploads),
 * the scripts (buckets, demo photos) and the tests. Plain S3, so any S3 store works the same.
 */
import { S3Client } from '@aws-sdk/client-s3';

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
