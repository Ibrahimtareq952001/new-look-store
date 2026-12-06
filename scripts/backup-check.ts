/**
 * Restore check: restores the newest backup into the scratch database `newlook_restore_check`,
 * compares row counts and photo counts with the manifest, and drops the scratch database again.
 * Never touches `newlook`. Run with `pnpm backup:check`.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { SCRATCH_DB, assertScratchDb, compareManifest, type BucketStats, type Manifest } from './backup-lib';
import {
  assertDockerRunning,
  backupRoot,
  countLocalObjects,
  countRows,
  listBackupDays,
  parseDbUrl,
  run,
  withDatabase,
} from './backup';

export interface CheckOptions {
  root?: string;
  databaseUrl?: string;
}

export interface CheckResult {
  day: string;
  ok: boolean;
  lines: string[];
  differences: string[];
}

async function withAdmin<T>(databaseUrl: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: withDatabase(databaseUrl, 'postgres') });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function dropScratchDb(databaseUrl: string, name: string): Promise<void> {
  assertScratchDb(name);
  await withAdmin(databaseUrl, (c) => c.query(`drop database if exists "${name}" with (force)`));
}

export async function createScratchDb(databaseUrl: string, name: string): Promise<void> {
  assertScratchDb(name);
  await withAdmin(databaseUrl, (c) => c.query(`create database "${name}"`));
}

export async function scratchDbExists(databaseUrl: string): Promise<boolean> {
  return withAdmin(databaseUrl, async (c) => {
    const r = await c.query('select 1 from pg_database where datname = $1', [SCRATCH_DB]);
    return r.rowCount === 1;
  });
}

export async function runCheck(opts: CheckOptions = {}): Promise<CheckResult> {
  const root = opts.root ?? backupRoot();
  const databaseUrl = opts.databaseUrl ?? process.env.DATABASE_URL;
  const { user } = parseDbUrl(databaseUrl);

  const days = await listBackupDays(root).catch(() => []);
  const day = days[days.length - 1];
  if (!day) throw new Error(`no complete backup (a day folder with manifest.json) found in ${root}`);
  const dir = path.join(root, day);
  const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')) as Manifest;

  await assertDockerRunning();
  await dropScratchDb(databaseUrl!, SCRATCH_DB);
  await createScratchDb(databaseUrl!, SCRATCH_DB);
  let tables: Record<string, number>;
  try {
    const restore = await run(
      'docker',
      [
        'compose',
        'exec',
        '-T',
        'postgres',
        'pg_restore',
        '--no-owner',
        '--no-privileges',
        '-U',
        user,
        '-d',
        SCRATCH_DB,
      ],
      { stdinFile: path.join(dir, manifest.db.file) },
    );
    if (restore.code !== 0)
      throw new Error(`pg_restore failed (exit ${restore.code}): ${restore.stderr.trim()}`);
    tables = await countRows(withDatabase(databaseUrl!, SCRATCH_DB));
  } finally {
    await dropScratchDb(databaseUrl!, SCRATCH_DB);
  }

  const objects: Record<string, BucketStats> = {};
  for (const bucket of Object.keys(manifest.objects)) objects[bucket] = await countLocalObjects(root, bucket);

  const differences = compareManifest(manifest, { tables, objects });
  const lines = Object.entries(tables).map(([t, n]) => `${t.padEnd(40)} ${n}`);
  for (const [b, s] of Object.entries(objects)) lines.push(`objects/${b}`.padEnd(40) + ` ${s.count} files`);
  return { day, ok: differences.length === 0, lines, differences };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCheck()
    .then((r) => {
      console.log(`restore check of backup ${r.day}`);
      for (const l of r.lines) console.log(l);
      if (r.ok) console.log('OK');
      else {
        console.error('MISMATCH:');
        for (const d of r.differences) console.error(`  ${d}`);
        process.exit(1);
      }
    })
    .catch((e: Error) => {
      console.error(`backup check FAILED: ${e.message}`);
      process.exit(1);
    });
}
