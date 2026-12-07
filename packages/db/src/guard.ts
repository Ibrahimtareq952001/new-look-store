/**
 * The e2e setup and the demo seed write fixed data: a known e2e owner and password, the test
 * WhatsApp number, demo products. They must only ever touch a database on this machine.
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function refuseUnlessDevDatabase(
  url: string | undefined,
  env: Record<string, string | undefined>,
): void {
  if (env.NODE_ENV === 'production')
    throw new Error('NODE_ENV=production: test and demo data are for development only');
  if (env.SITE_PUBLIC === 'true')
    throw new Error('SITE_PUBLIC=true: test and demo data are for development only');
  if (!url) throw new Error('DATABASE_URL is not set');
  const host = new URL(url).hostname;
  if (!LOCAL_HOSTS.has(host))
    throw new Error(`The database at "${host}" is not on this machine: refusing to write test data`);
}

/**
 * The local e2e runs on its own stores, never the shop's dev data (NLK-96): this database, these
 * buckets and this Redis database. CI runs on throwaway services of its own and keeps its names.
 */
export const E2E_DATABASE = 'newlook_e2e';
export const E2E_BUCKETS = { originals: 'newlook-e2e-originals', public: 'newlook-e2e-public' } as const;
export const E2E_REDIS_DB = 1;
/** This project's local dev compose ports; CI uses the stock 5432 and 6379. */
const LOCAL_DEV_POSTGRES_PORT = '15432';
const LOCAL_DEV_REDIS_PORT = '16379';

/** True on a CI runner: `CI` is set to anything but `false` or `0`. */
export function isCi(env: Record<string, string | undefined>): boolean {
  const ci = env.CI;
  return ci !== undefined && ci !== '' && ci !== 'false' && ci !== '0';
}

/** Parses a URL without letting Node's error (whose `input` holds the password) escape. */
export function parseUrl(name: string, url: string): URL {
  try {
    return new URL(url);
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
}

/**
 * The same URL with another database: the path of a Postgres URL, or the number of a Redis one.
 * User, password, host, port and query stay.
 */
export function withDatabase(url: string, db: string, name = 'DATABASE_URL'): string {
  const u = parseUrl(name, url);
  u.pathname = `/${db}`;
  return u.toString();
}

/** The Redis database a URL names; none, or an empty path, is database 0. */
function redisDb(url: string): string {
  const path = parseUrl('REDIS_URL', url).pathname.replace(/^\/+|\/+$/g, '');
  return path === '' ? '0' : path;
}

/**
 * Refuses a local e2e run that would write anywhere but the e2e stores. Names what it found and
 * what it needs; never prints a URL (it holds the password).
 */
export function refuseMainDataForE2e(env: Record<string, string | undefined>): void {
  if (isCi(env)) {
    // A truthy CI in a local shell must not unlock the dev stores: CI's services are on 5432/6379.
    const onDevPort = (name: string, url: string | undefined, port: string) =>
      url !== undefined && url !== '' && parseUrl(name, url).port === port;
    if (
      onDevPort('DATABASE_URL', env.DATABASE_URL, LOCAL_DEV_POSTGRES_PORT) ||
      onDevPort('REDIS_URL', env.REDIS_URL, LOCAL_DEV_REDIS_PORT)
    )
      throw new Error(
        `e2e refuses to run with CI set on the local dev ports (Postgres ${LOCAL_DEV_POSTGRES_PORT} / Redis ${LOCAL_DEV_REDIS_PORT}): CI runs on its own services`,
      );
    return;
  }
  if (!env.DATABASE_URL) throw new Error('e2e refuses to run: DATABASE_URL is not set');
  const database = decodeURIComponent(parseUrl('DATABASE_URL', env.DATABASE_URL).pathname.slice(1));
  if (database !== E2E_DATABASE)
    throw new Error(`e2e refuses the database "${database}": it runs only on "${E2E_DATABASE}"`);
  const buckets = [
    ['S3_BUCKET_ORIGINALS', env.S3_BUCKET_ORIGINALS ?? 'originals', E2E_BUCKETS.originals],
    ['S3_BUCKET_PUBLIC', env.S3_BUCKET_PUBLIC ?? 'public', E2E_BUCKETS.public],
  ] as const;
  for (const [name, found, required] of buckets)
    if (found !== required)
      throw new Error(`e2e refuses the bucket "${found}" (${name}): it runs only on "${required}"`);
  const db = redisDb(env.REDIS_URL ?? 'redis://localhost:16379');
  if (db !== String(E2E_REDIS_DB))
    throw new Error(`e2e refuses Redis database ${db}: it runs only on Redis database ${E2E_REDIS_DB}`);
}
