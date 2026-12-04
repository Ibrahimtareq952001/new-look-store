/**
 * Waits until Postgres, Redis and the S3 store (SeaweedFS) answer, retrying for up to `timeoutMs`.
 * Used by `pnpm test:infra`, CI, and the README's first-run check.
 */
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { Redis } from 'ioredis';

export type InfraService = 'postgres' | 'redis' | 's3';

export class InfraNotReadyError extends Error {
  constructor(
    readonly service: InfraService,
    cause: unknown,
  ) {
    super(`${service} is not reachable: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'InfraNotReadyError';
  }
}

export interface WaitOptions {
  postgresUrl?: string;
  redisUrl?: string;
  s3Endpoint?: string;
  timeoutMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function checkPostgres(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2000 });
  try {
    await client.connect();
    await client.query('select 1');
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function checkRedis(url: string): Promise<void> {
  const redis = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 0, connectTimeout: 2000 });
  try {
    await redis.connect();
    if ((await redis.ping()) !== 'PONG') throw new Error('unexpected PING reply');
  } finally {
    redis.disconnect();
  }
}

// Any S3 reply counts as up: an unsigned request gets 403 from a live server.
async function checkS3(endpoint: string): Promise<void> {
  const res = await fetch(endpoint, { signal: AbortSignal.timeout(2000) });
  if (res.status >= 500) throw new Error(`S3 returned ${res.status}`);
}

async function retry(service: InfraService, check: () => Promise<void>, deadline: number): Promise<true> {
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      await check();
      return true;
    } catch (e) {
      last = e;
      await sleep(500);
    }
  }
  throw new InfraNotReadyError(service, last);
}

export async function waitForInfra(
  opts: WaitOptions = {},
): Promise<{ postgres: true; redis: true; s3: true }> {
  const deadline = Date.now() + (opts.timeoutMs ?? 30_000);
  const postgresUrl =
    opts.postgresUrl ?? process.env.DATABASE_URL ?? 'postgresql://newlook:newlook@localhost:15432/newlook';
  const redisUrl = opts.redisUrl ?? process.env.REDIS_URL ?? 'redis://localhost:16379';
  const s3Endpoint = opts.s3Endpoint ?? process.env.S3_ENDPOINT ?? 'http://localhost:8333';
  // In order, so the error names the first service that is down.
  const postgres = await retry('postgres', () => checkPostgres(postgresUrl), deadline);
  const redis = await retry('redis', () => checkRedis(redisUrl), deadline);
  const s3 = await retry('s3', () => checkS3(s3Endpoint), deadline);
  return { postgres, redis, s3 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  waitForInfra()
    .then(() => console.log('infra ready: postgres, redis, s3'))
    .catch((e: Error) => {
      console.error(e.message);
      process.exit(1);
    });
}
