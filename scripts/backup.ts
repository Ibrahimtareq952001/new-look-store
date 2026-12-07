/**
 * One backup: database dump, row counts, photo mirror, manifest, retention. Run with `pnpm backup`.
 * It only reads from the shop (the `newlook` database and the S3 buckets) and writes under
 * BACKUP_DIR (default ~/Backups/newlook). A day folder without manifest.json is not a backup.
 */
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GetObjectCommand, ListObjectsV2Command, type S3Client } from '@aws-sdk/client-s3';
import pg from 'pg';
import { withDatabase } from '@newlook/db/guard';
import { createS3Client, s3ConfigFromEnv, type S3Config } from './ensure-buckets';
import {
  cairoDate,
  daysToDelete,
  indexStats,
  needsDownload,
  waitUntil,
  type Manifest,
  type ObjectIndex,
} from './backup-lib';
import { runPrune } from './backup-prune';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MIN_FREE_BYTES = 2 * 1024 ** 3;
const DOWNLOAD_CONCURRENCY = 4;

export function backupRoot(env: NodeJS.ProcessEnv = process.env): string {
  return env.BACKUP_DIR ? path.resolve(env.BACKUP_DIR) : path.join(homedir(), 'Backups', 'newlook');
}

/** User and database name from a postgres URL. Never log the URL itself: it holds the password. */
export function parseDbUrl(url: string | undefined): { user: string; db: string } {
  if (!url) throw new Error('DATABASE_URL is not set');
  const u = new URL(url);
  const db = decodeURIComponent(u.pathname.slice(1));
  if (!u.username || !db) throw new Error('DATABASE_URL must include a user and a database name');
  return { user: decodeURIComponent(u.username), db };
}

export function fmtBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024).toFixed(1)} KB`;
}

interface RunResult {
  code: number | null;
  stderr: string;
}

/** Runs a command (no shell) from the repo root, optionally piping a file in and/or out. */
export function run(
  cmd: string,
  args: string[],
  io: { stdinFile?: string; stdoutFile?: string } = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: REPO_ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (c: Buffer) => {
      if (stderr.length < 20_000) stderr += c.toString();
    });
    const tasks: Promise<unknown>[] = [];
    if (io.stdoutFile) tasks.push(pipeline(child.stdout, createWriteStream(io.stdoutFile, { mode: 0o600 })));
    else child.stdout.resume();
    if (io.stdinFile) {
      tasks.push(pipeline(createReadStream(io.stdinFile), child.stdin).catch(() => undefined));
    } else child.stdin.end();
    child.on('error', reject);
    child.on('close', (code) => {
      Promise.allSettled(tasks).then((r) => {
        const failed = r.find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined;
        if (failed && code === 0) reject(failed.reason as Error);
        else resolve({ code, stderr });
      });
    });
  });
}

/** After a wake from sleep Docker Desktop may still be resuming: wait for it (and Postgres). */
export const DOCKER_WAIT_MS = 5 * 60_000;

export async function assertDockerRunning(timeoutMs = DOCKER_WAIT_MS): Promise<void> {
  const ready = await waitUntil(
    async () =>
      (await run('docker', ['info'])).code === 0 &&
      (await run('docker', ['compose', 'exec', '-T', 'postgres', 'pg_isready', '-q'])).code === 0,
    { timeoutMs, intervalMs: 5_000 },
  );
  if (!ready) {
    throw new Error(
      `Docker isn't running, or its postgres isn't ready, after waiting ${timeoutMs / 60_000} minutes (start Docker Desktop, then run the backup again)`,
    );
  }
}

/** True when `<root>/<day>` holds a finished backup (its manifest is written last). */
export async function hasBackupFor(root: string, day: string): Promise<boolean> {
  try {
    return (await stat(path.join(root, day, 'manifest.json'))).isFile();
  } catch {
    return false;
  }
}

/** Row counts of every public table plus drizzle.__drizzle_migrations, for the given database. */
export async function countRows(connectionString: string): Promise<Record<string, number>> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await countRowsWith(client);
  } finally {
    await client.end();
  }
}

/** Counts on an already-open connection (so it can run inside a snapshot transaction). */
export async function countRowsWith(client: pg.Client): Promise<Record<string, number>> {
  {
    const { rows } = await client.query<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
    );
    const counts: Record<string, number> = {};
    const qi = (s: string) => `"${s.replace(/"/g, '""')}"`;
    for (const { table_name } of rows) {
      const r = await client.query<{ n: string }>(`select count(*) as n from public.${qi(table_name)}`);
      counts[table_name] = Number(r.rows[0]!.n);
    }
    const mig = await client.query<{ n: string }>('select count(*) as n from drizzle.__drizzle_migrations');
    counts['drizzle.__drizzle_migrations'] = Number(mig.rows[0]!.n);
    return counts;
  }
}

// The e2e derives its database URL with it too, so it lives in @newlook/db/guard.
export { withDatabase };

export interface RemoteObject {
  key: string;
  size: number;
}

/** Every object of a bucket, or only those under `prefix` (the tests' own keys). */
export async function listBucket(s3: S3Client, bucket: string, prefix?: string): Promise<RemoteObject[]> {
  const out: RemoteObject[] = [];
  let token: string | undefined;
  do {
    const res = await s3.send(
      new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token, Prefix: prefix }),
    );
    for (const o of res.Contents ?? []) {
      if (o.Key && !o.Key.endsWith('/')) out.push({ key: o.Key, size: o.Size ?? 0 });
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return out;
}

export async function localSize(file: string): Promise<{ size: number } | null> {
  try {
    const s = await stat(file);
    return s.isFile() ? { size: s.size } : null;
  } catch {
    return null;
  }
}

export function objectPath(root: string, bucket: string, key: string): string {
  const base = path.join(root, 'objects', bucket);
  const full = path.resolve(base, key);
  if (!full.startsWith(base + path.sep)) throw new Error(`unsafe object key in ${bucket}: ${key}`);
  return full;
}

async function download(s3: S3Client, root: string, bucket: string, o: RemoteObject): Promise<boolean> {
  const dest = objectPath(root, bucket, o.key);
  await mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part-${process.pid}`;
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: o.key }));
    await pipeline(res.Body as Readable, createWriteStream(tmp));
    const got = (await stat(tmp)).size;
    if (got !== o.size) throw new Error(`${bucket}/${o.key}: downloaded ${got} bytes, expected ${o.size}`);
    await rename(tmp, dest);
    return true;
  } catch (e) {
    await rm(tmp, { force: true });
    // Deleted from the shop between listing and download: nothing to back up.
    if (e instanceof Error && e.name === 'NoSuchKey') return false;
    throw e;
  }
}

async function freeBytes(dir: string): Promise<number> {
  let d = dir;
  for (;;) {
    try {
      const s = await statfs(d);
      return s.bavail * s.bsize;
    } catch {
      const parent = path.dirname(d);
      if (parent === d) throw new Error(`cannot read free space for ${dir}`);
      d = parent;
    }
  }
}

export interface BackupOptions {
  root?: string;
  databaseUrl?: string;
  s3?: S3Config;
  now?: Date;
  log?: (line: string) => void;
}

export interface BackupResult {
  day: string;
  dir: string;
  manifest: Manifest;
  downloaded: number;
  skipped: number;
  downloadedBytes: number;
  removedDays: string[];
}

export async function runBackup(opts: BackupOptions = {}): Promise<BackupResult> {
  const root = opts.root ?? backupRoot();
  const databaseUrl = opts.databaseUrl ?? process.env.DATABASE_URL;
  const cfg = opts.s3 ?? s3ConfigFromEnv();
  const log = opts.log ?? ((l: string) => console.log(l));
  const { user, db } = parseDbUrl(databaseUrl);
  const day = cairoDate(opts.now ?? new Date());

  await assertDockerRunning();

  if ((await freeBytes(root)) < MIN_FREE_BYTES) {
    throw new Error(
      `not enough free disk space: ${fmtBytes(await freeBytes(root))} free, need at least ${fmtBytes(MIN_FREE_BYTES)}. Nothing was written.`,
    );
  }

  const s3 = createS3Client(cfg);
  try {
    await mkdir(root, { recursive: true, mode: 0o700 });
    await chmod(root, 0o700);
    // Leftovers of a crashed run are ours: remove them.
    for (const name of await readdir(root)) {
      if (name.startsWith('.tmp-')) await rm(path.join(root, name), { recursive: true, force: true });
    }

    const tmpDir = path.join(root, `.tmp-${day}-${process.pid}`);
    await mkdir(tmpDir, { mode: 0o700 });
    try {
      const dumpFile = path.join(tmpDir, 'newlook.dump');
      log('dumping database...');
      // One snapshot for both the dump and the row counts, so they always agree. The
      // transaction is read-only and stays open until the dump and the counts are done.
      const client = new pg.Client({ connectionString: databaseUrl });
      await client.connect();
      let tables: Record<string, number>;
      let dumpBytes: number;
      try {
        await client.query('begin isolation level repeatable read read only');
        const snap = await client.query<{ id: string }>('select pg_export_snapshot() as id');
        const snapshotId = snap.rows[0]!.id;
        const dump = await run(
          'docker',
          ['compose', 'exec', '-T', 'postgres', 'pg_dump', '-U', user, '-Fc', `--snapshot=${snapshotId}`, db],
          { stdoutFile: dumpFile },
        );
        if (dump.code !== 0) throw new Error(`pg_dump failed (exit ${dump.code}): ${dump.stderr.trim()}`);
        dumpBytes = (await stat(dumpFile)).size;
        if (dumpBytes === 0) throw new Error('pg_dump wrote an empty file');
        tables = await countRowsWith(client);
        await client.query('commit');
      } finally {
        await client.end();
      }
      log(`  newlook.dump ${fmtBytes(dumpBytes)}`);

      // List the photos AFTER the dump: every photo the dump references is already in the
      // shop by now, so it ends up in this day's index and mirror.
      const plan: { bucket: string; remote: RemoteObject[]; todo: RemoteObject[] }[] = [];
      for (const bucket of [cfg.originalsBucket, cfg.publicBucket]) {
        const remote = await listBucket(s3, bucket);
        const todo: RemoteObject[] = [];
        for (const o of remote) {
          if (needsDownload(await localSize(objectPath(root, bucket, o.key)), o)) todo.push(o);
        }
        plan.push({ bucket, remote, todo });
      }
      const pendingBytes = plan.reduce((n, p) => n + p.todo.reduce((m, o) => m + o.size, 0), 0);
      const free = await freeBytes(root);
      if (free < MIN_FREE_BYTES + pendingBytes) {
        throw new Error(
          `not enough free disk space: ${fmtBytes(free)} free, need at least ${fmtBytes(MIN_FREE_BYTES)} + ${fmtBytes(pendingBytes)} of new photos. Nothing was written.`,
        );
      }

      let downloaded = 0;
      let skipped = 0;
      let downloadedBytes = 0;
      const index: ObjectIndex = {};
      for (const { bucket, remote, todo } of plan) {
        log(`photos ${bucket}: ${remote.length} objects, ${todo.length} to download`);
        skipped += remote.length - todo.length;
        const gone = new Set<string>();
        const queue = [...todo];
        const worker = async () => {
          for (let o = queue.shift(); o; o = queue.shift()) {
            if (await download(s3, root, bucket, o)) {
              downloaded += 1;
              downloadedBytes += o.size;
            } else gone.add(o.key); // deleted from the shop since the listing
          }
        };
        await Promise.all(Array.from({ length: DOWNLOAD_CONCURRENCY }, worker));
        index[bucket] = Object.fromEntries(
          remote.filter((o) => !gone.has(o.key)).map((o) => [o.key, o.size]),
        );
      }
      await writeFile(path.join(tmpDir, 'objects.json'), JSON.stringify(index) + '\n', { mode: 0o600 });
      const objects = indexStats(index);

      const manifest: Manifest = {
        createdAt: new Date().toISOString(),
        db: { file: 'newlook.dump', bytes: dumpBytes },
        tables,
        objects,
      };
      // Manifest last, atomically; then the whole day folder swaps in as one rename.
      const tmpManifest = path.join(tmpDir, 'manifest.json.tmp');
      await writeFile(tmpManifest, JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
      await rename(tmpManifest, path.join(tmpDir, 'manifest.json'));

      const dir = path.join(root, day);
      await rm(dir, { recursive: true, force: true });
      await rename(tmpDir, dir);

      const removedDays = await applyRetention(root, day);
      for (const d of removedDays) log(`retention: removed ${d}`);
      return { day, dir, manifest, downloaded, skipped, downloadedBytes, removedDays };
    } catch (e) {
      await rm(tmpDir, { recursive: true, force: true });
      throw e;
    }
  } finally {
    s3.destroy();
  }
}

/** Day folders (YYYY-MM-DD with a manifest) that are old enough to go. Nothing else is touched. */
export async function listBackupDays(root: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(root, { withFileTypes: true })) {
    if (
      e.isDirectory() &&
      /^\d{4}-\d{2}-\d{2}$/.test(e.name) &&
      (await localSize(path.join(root, e.name, 'manifest.json')))
    ) {
      out.push(e.name);
    }
  }
  return out.sort();
}

async function applyRetention(root: string, today: string): Promise<string[]> {
  const doomed = daysToDelete(await listBackupDays(root), today);
  for (const d of doomed) await rm(path.join(root, d), { recursive: true, force: true });
  return doomed;
}

async function main(): Promise<BackupResult | null> {
  // launchd runs this at 03:00 (or on wake, if the Mac slept through it) and at login (in
  // case the Mac was off at 03:00). --if-missing makes the login run a no-op once today is done.
  if (process.argv.includes('--if-missing')) {
    const day = cairoDate(new Date());
    if (await hasBackupFor(backupRoot(), day)) {
      console.log(`backup ${day} already done, nothing to do`);
      return null;
    }
  }
  const result = await runBackup();
  await pruneAfterBackup(backupRoot(), result.day);
  return result;
}

/** Runs after the new day's manifest exists. Whatever happens here never changes the backup's exit code. */
async function pruneAfterBackup(root: string, day: string): Promise<void> {
  try {
    if (!(await hasBackupFor(root, day))) return;
    const p = await runPrune(root, { yes: true, today: day, log: () => undefined });
    console.log(`prune: removed ${p.count} photos (${fmtBytes(p.bytes)}) no kept backup lists`);
  } catch (e) {
    console.log(`prune skipped: ${(e as Error).message}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then((r) => {
      if (!r) return;
      const objs = Object.entries(r.manifest.objects)
        .map(([b, s]) => `${b}: ${s.count} files, ${fmtBytes(s.bytes)}`)
        .join('; ');
      console.log(
        `backup ${r.day} OK: dump ${fmtBytes(r.manifest.db.bytes)}; ${objs}; downloaded ${r.downloaded} new, ${r.skipped} already there -> ${r.dir}`,
      );
    })
    .catch((e: Error) => {
      console.error(`backup FAILED: ${e.message}`);
      process.exit(1);
    });
}
