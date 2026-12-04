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

export class S3NotReadyError extends Error {
  constructor(endpoint: string, timeoutMs: number, cause: unknown) {
    const last = cause instanceof Error ? cause.message : String(cause);
    super(`S3 at ${endpoint} did not accept writes within ${timeoutMs / 1000}s (last error: ${last})`);
    this.name = 'S3NotReadyError';
  }
}

const RETRYABLE_NAMES = new Set(['TimeoutError', 'AbortError']);
const RETRYABLE_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT']);

/**
 * True for errors SeaweedFS gives while it is still starting: the S3 port answers about 2s after
 * the container starts, but writes only work once the volume server has writable volumes (about
 * 30s on a cold start). Wrong keys, bad requests and plain bugs are not retried.
 */
export function isRetryableS3Error(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  if (RETRYABLE_NAMES.has(e.name)) return true;
  const code = (e as { code?: unknown }).code;
  if (typeof code === 'string' && RETRYABLE_CODES.has(code)) return true;
  if (/socket hang up/i.test(e.message)) return true;
  const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
  return typeof status === 'number' && status >= 500;
}

export interface RetryOptions {
  endpoint: string;
  timeoutMs: number;
  delayMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export async function retryUntilReady<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = now() + opts.timeoutMs;
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      if (!isRetryableS3Error(e)) throw e;
      if (now() + opts.delayMs > deadline) throw new S3NotReadyError(opts.endpoint, opts.timeoutMs, e);
      await sleep(opts.delayMs);
    }
  }
}

const ALREADY_THERE = new Set(['BucketAlreadyOwnedByYou', 'BucketAlreadyExists']);
// One slow request must not eat the whole wait, so each one gets its own short timeout.
const REQUEST_TIMEOUT_MS = 5000;

async function createBucket(s3: S3Client, bucket: string): Promise<void> {
  try {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }), {
      abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    if (!(e instanceof Error && ALREADY_THERE.has(e.name))) throw e;
  }
}

/** Safe to run again. Waits up to `timeoutMs` for a store that is still starting. */
export async function ensureBuckets(
  cfg: S3Config = s3ConfigFromEnv(),
  { timeoutMs = 60_000, delayMs = 1000 }: { timeoutMs?: number; delayMs?: number } = {},
): Promise<void> {
  const s3 = createS3Client(cfg);
  try {
    await retryUntilReady(
      async () => {
        await createBucket(s3, cfg.originalsBucket);
        await createBucket(s3, cfg.publicBucket);
        await s3.send(
          new PutBucketPolicyCommand({
            Bucket: cfg.publicBucket,
            Policy: publicReadPolicy(cfg.publicBucket),
          }),
          { abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
        );
      },
      { endpoint: cfg.endpoint, timeoutMs, delayMs },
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
