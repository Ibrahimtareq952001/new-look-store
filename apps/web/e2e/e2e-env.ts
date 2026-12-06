/**
 * The local e2e runs on its own stores (NLK-96): database `newlook_e2e`, buckets
 * `newlook-e2e-originals` and `newlook-e2e-public`, Redis database 1. They are derived from `.env`
 * here, in one place; only the database name, the bucket names and the Redis database change.
 *
 * playwright.config.ts, run.ts and prepare.ts apply them first, so everything they start (the
 * build, the web servers, the worker, Playwright's workers) inherits them. Next's and the worker's
 * `.env` loading never override a variable already set. CI keeps its own throwaway services.
 */
import pg from 'pg';
import { E2E_BUCKETS, E2E_DATABASE, E2E_REDIS_DB, isCi } from '@newlook/db/guard';
import { ensureBuckets, s3ConfigFromEnv } from '@newlook/db/s3';

type Env = Record<string, string | undefined>;

/** Parses a URL without letting Node's error (whose `input` holds the password) escape. */
function parseUrl(name: string, url: string): URL {
  try {
    return new URL(url);
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
}

function withPath(name: string, url: string, path: string): string {
  const u = parseUrl(name, url);
  u.pathname = path;
  return u.toString();
}

/** The e2e values of the variables that name a store; `{}` in CI. */
export function e2eEnv(env: Env): Record<string, string> {
  if (isCi(env)) return {};
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set: run pnpm --filter @newlook/web e2e');

  // Photos are served from the public bucket: its URL ends in that bucket's name (.env.example).
  const publicBucket = env.S3_BUCKET_PUBLIC ?? 'public';
  const publicUrl = parseUrl('S3_PUBLIC_URL', env.S3_PUBLIC_URL ?? 'http://localhost:8333/public');
  const segments = publicUrl.pathname.split('/');
  const last = segments.findLastIndex((s) => s !== '');
  if (last === -1 || decodeURIComponent(segments[last]!) !== publicBucket)
    throw new Error(
      `cannot derive the e2e S3_PUBLIC_URL: it must end in the public bucket's name ("${publicBucket}")`,
    );
  segments[last] = E2E_BUCKETS.public;
  publicUrl.pathname = segments.join('/');

  return {
    DATABASE_URL: withPath('DATABASE_URL', env.DATABASE_URL, `/${E2E_DATABASE}`),
    S3_BUCKET_ORIGINALS: E2E_BUCKETS.originals,
    S3_BUCKET_PUBLIC: E2E_BUCKETS.public,
    S3_PUBLIC_URL: publicUrl.toString(),
    REDIS_URL: withPath('REDIS_URL', env.REDIS_URL ?? 'redis://localhost:16379', `/${E2E_REDIS_DB}`),
  };
}

/** Switches `env` to the e2e stores. Safe to call again (Playwright loads its config in every worker). */
export function applyE2eEnv(env: Env = process.env): void {
  Object.assign(env, e2eEnv(env));
}

const DUPLICATE_DATABASE = '42P04';
const UNIQUE_VIOLATION = '23505';

/** Creates the database `name` on the server at `serverUrl` when it is missing. */
export async function ensureDatabase(serverUrl: string, name: string): Promise<'created' | 'exists'> {
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`bad database name "${name}"`);
  const client = new pg.Client({ connectionString: serverUrl });
  await client.connect();
  try {
    const found = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (found.rowCount) return 'exists';
    try {
      await client.query(`CREATE DATABASE "${name}"`);
      return 'created';
    } catch (e) {
      // Another process made it between the check and the create.
      const code = (e as { code?: string }).code;
      if (code === DUPLICATE_DATABASE || code === UNIQUE_VIOLATION) return 'exists';
      throw e;
    }
  } finally {
    await client.end();
  }
}

/** The e2e database and buckets, made when missing. In CI both already exist. */
export async function ensureE2eStores(env: Env = process.env): Promise<void> {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set: run pnpm --filter @newlook/web e2e');
  const database = decodeURIComponent(parseUrl('DATABASE_URL', env.DATABASE_URL).pathname.slice(1));
  const made = await ensureDatabase(withPath('DATABASE_URL', env.DATABASE_URL, '/postgres'), database);
  if (made === 'created') console.log(`e2e: created the database "${database}"`);
  await ensureBuckets(s3ConfigFromEnv(env));
}
