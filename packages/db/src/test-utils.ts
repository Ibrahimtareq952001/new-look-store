/** Integration tests: a fresh, migrated schema per test file, dropped afterwards. */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema';
import { runMigrations } from './migrate';
import type { Db } from './client';
import { TEST_BUCKETS } from './test-buckets';
import { ensureBuckets, S3NotReadyError, s3ConfigFromEnv } from './s3';

export { TEST_BUCKETS, testS3Env } from './test-buckets';

export type TestDb = { db: Db; close: () => Promise<void> };

/**
 * A pool whose end() resolves only once every client's socket has closed. pg's Pool.end()
 * resolves earlier, and the forced DROP DATABASE that follows would then terminate a backend
 * that is still closing: its FATAL 57P01 reached a client with no "error" listener and surfaced
 * as an unhandled error in CI (NLK-100). That one code is ignored here; any other error throws.
 */
export function closablePool(connectionString: string): { pool: pg.Pool; end: () => Promise<void> } {
  const pool = new pg.Pool({ connectionString });
  const ended: Promise<void>[] = [];
  pool.on('connect', (client: pg.PoolClient) => {
    ended.push(new Promise((resolve) => client.once('end', () => resolve())));
    client.on('error', (error: Error & { code?: string }) => {
      if (error.code !== '57P01') throw error;
    });
  });
  return {
    pool,
    end: async () => {
      await pool.end();
      await Promise.all(ended);
    },
  };
}

export async function createTestDb(
  baseUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://newlook:newlook@localhost:15432/newlook_test',
): Promise<TestDb> {
  const name = `t_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: baseUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(baseUrl);
  url.pathname = `/${name}`;
  const { pool, end } = closablePool(url.toString());
  const db = drizzle(pool, { schema });
  await runMigrations(db);
  return {
    db,
    close: async () => {
      await end();
      const c = new pg.Client({ connectionString: baseUrl });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}

/** Vitest global setup: creates the test buckets. Without S3 it only warns, so pure tests still run. */
export async function ensureTestBuckets(): Promise<void> {
  try {
    await ensureBuckets(
      { ...s3ConfigFromEnv(), originalsBucket: TEST_BUCKETS.originals, publicBucket: TEST_BUCKETS.public },
      { timeoutMs: 5_000 },
    );
  } catch (e) {
    if (!(e instanceof S3NotReadyError)) throw e;
    console.warn('S3 is not reachable: the S3 tests will fail');
  }
}
