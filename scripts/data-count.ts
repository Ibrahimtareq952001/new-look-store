/**
 * `pnpm data:count [-- --e2e]`: row counts of every table and object counts of both buckets, of the
 * shop's dev data (default) or of the e2e stores (`--e2e`, NLK-96). Read-only: it only counts.
 * Prints database and bucket names, never a connection string.
 */
import { pathToFileURL } from 'node:url';
import { E2E_BUCKETS, E2E_DATABASE } from '@newlook/db/guard';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { countRows, listBucket, parseDbUrl, withDatabase } from './backup';

export interface CountTargets {
  database: string;
  databaseUrl: string;
  buckets: [string, string];
}

export function countTargets(env: Record<string, string | undefined>, opts: { e2e: boolean }): CountTargets {
  const url = env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (opts.e2e) {
    return {
      database: E2E_DATABASE,
      databaseUrl: withDatabase(url, E2E_DATABASE),
      buckets: [E2E_BUCKETS.originals, E2E_BUCKETS.public],
    };
  }
  return {
    database: parseDbUrl(url).db,
    databaseUrl: url,
    buckets: [env.S3_BUCKET_ORIGINALS ?? 'originals', env.S3_BUCKET_PUBLIC ?? 'public'],
  };
}

export function formatCounts(c: {
  database: string;
  tables: Record<string, number>;
  buckets: Record<string, number>;
}): string {
  return JSON.stringify({ database: c.database, tables: c.tables, buckets: c.buckets }, null, 2);
}

async function main(): Promise<void> {
  const targets = countTargets(process.env, { e2e: process.argv.includes('--e2e') });
  const tables = await countRows(targets.databaseUrl);
  const s3 = createS3Client(s3ConfigFromEnv());
  const buckets: Record<string, number> = {};
  try {
    for (const bucket of targets.buckets) buckets[bucket] = (await listBucket(s3, bucket)).length;
  } finally {
    s3.destroy();
  }
  console.log(formatCounts({ database: targets.database, tables, buckets }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: Error) => {
    console.error(`could not count: ${e.name}: ${e.message}`);
    process.exit(1);
  });
}
