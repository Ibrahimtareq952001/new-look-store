/**
 * `pnpm backup:prune`: deletes the photos under BACKUP_DIR/objects that no kept backup lists.
 * Kept = every day folder with a manifest that retention (`daysToDelete`) would keep. Dry run by
 * default, `--yes` deletes. It only ever touches files under objects/ (never a day folder, a dump
 * or a manifest), and never follows a symlink. `pnpm backup` runs it with deletion on at the end.
 */
import { lstat, readdir, readFile, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cairoDate, daysToDelete, objectsToPrune, type ObjectIndex, type ObjectRef } from './backup-lib';
import { backupRoot, fmtBytes, listBackupDays } from './backup';

/** The prune would not be safe: nothing was deleted. */
export class PruneRefused extends Error {}

export interface PruneOptions {
  yes?: boolean;
  today?: string;
  log?: (line: string) => void;
}

export interface PruneResult {
  deleted: boolean;
  keptDays: string[];
  count: number;
  bytes: number;
  perBucket: Record<string, { count: number; bytes: number }>;
}

function isIndex(v: unknown): v is ObjectIndex {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  return Object.values(v).every(
    (keys) =>
      typeof keys === 'object' &&
      keys !== null &&
      !Array.isArray(keys) &&
      Object.values(keys).every((n) => typeof n === 'number' && Number.isFinite(n)),
  );
}

async function readIndex(root: string, day: string): Promise<ObjectIndex> {
  const file = path.join(root, day, 'objects.json');
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    const why = (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'is missing' : 'cannot be read';
    throw new PruneRefused(`${day}/objects.json ${why}: not pruning anything`);
  }
  if (!isIndex(parsed)) throw new PruneRefused(`${day}/objects.json is not a photo index: not pruning anything`);
  return parsed;
}

interface DiskObject extends ObjectRef {
  size: number;
}

/** Regular files under objects/<bucket>/, by lstat. Symlinks and other entries are skipped. */
async function listDisk(root: string): Promise<DiskObject[]> {
  const out: DiskObject[] = [];
  const objectsDir = path.join(root, 'objects');
  try {
    if (!(await lstat(objectsDir)).isDirectory()) return out;
  } catch {
    return out;
  }
  const walk = async (dir: string, bucket: string, rel: string): Promise<void> => {
    for (const name of await readdir(dir)) {
      const full = path.join(dir, name);
      const st = await lstat(full);
      const key = rel ? `${rel}/${name}` : name;
      if (st.isDirectory()) await walk(full, bucket, key);
      else if (st.isFile()) out.push({ bucket, key, size: st.size });
    }
  };
  for (const bucket of await readdir(objectsDir)) {
    const dir = path.join(objectsDir, bucket);
    if ((await lstat(dir)).isDirectory()) await walk(dir, bucket, '');
  }
  return out;
}

/** Removes `dir` and then its parents while they are empty, stopping before `stop`. */
async function removeEmptyUp(dir: string, stop: string): Promise<void> {
  for (let d = dir; d !== stop && d.startsWith(stop + path.sep); d = path.dirname(d)) {
    try {
      await rmdir(d); // fails on a directory that still has content
    } catch {
      return;
    }
  }
}

export async function runPrune(root: string, opts: PruneOptions = {}): Promise<PruneResult> {
  const log = opts.log ?? ((l: string) => console.log(l));
  const today = opts.today ?? cairoDate(new Date());

  let top: string[];
  try {
    top = await readdir(root);
  } catch {
    throw new PruneRefused(`no backup folder at ${root}: not pruning anything`);
  }
  if (top.some((n) => n.startsWith('.tmp-'))) {
    throw new PruneRefused('a backup is running (.tmp-* folder exists): not pruning anything');
  }

  const days = await listBackupDays(root);
  const doomed = new Set(daysToDelete(days, today));
  const keptDays = days.filter((d) => !doomed.has(d));
  if (keptDays.length === 0) throw new PruneRefused('no kept backup days: not pruning anything');
  const indexes: ObjectIndex[] = [];
  for (const d of keptDays) indexes.push(await readIndex(root, d));

  const disk = await listDisk(root);
  const sizes = new Map(disk.map((o) => [`${o.bucket}\0${o.key}`, o.size]));
  const doomedObjects = objectsToPrune(disk, indexes);

  const perBucket: PruneResult['perBucket'] = {};
  const examples: Record<string, string[]> = {};
  let bytes = 0;
  for (const o of doomedObjects) {
    const size = sizes.get(`${o.bucket}\0${o.key}`) ?? 0;
    const b = (perBucket[o.bucket] ??= { count: 0, bytes: 0 });
    b.count += 1;
    b.bytes += size;
    bytes += size;
    const ex = (examples[o.bucket] ??= []);
    if (ex.length < 3) ex.push(o.key);
  }

  log(`prune: ${keptDays.length} kept backup day(s), ${disk.length} photos on disk`);
  for (const [bucket, b] of Object.entries(perBucket)) {
    log(`  ${bucket}: ${b.count} photos, ${fmtBytes(b.bytes)} no kept backup lists`);
    for (const k of examples[bucket]!) log(`    e.g. ${k}`);
  }

  if (opts.yes) {
    const bucketDirs = new Map<string, string>();
    for (const o of doomedObjects) {
      const bucketDir = path.join(root, 'objects', o.bucket);
      bucketDirs.set(bucketDir, bucketDir);
      const file = path.join(bucketDir, ...o.key.split('/'));
      await unlink(file);
      await removeEmptyUp(path.dirname(file), bucketDir);
    }
  } else if (doomedObjects.length > 0) {
    log('dry run: nothing deleted. Run `pnpm backup:prune -- --yes` to delete these photos.');
  } else {
    log('dry run: nothing to prune.');
  }

  return {
    deleted: Boolean(opts.yes),
    keptDays,
    count: doomedObjects.length,
    bytes,
    perBucket,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runPrune(backupRoot(), { yes: process.argv.includes('--yes') }).catch((e: Error) => {
    console.error(`prune ${e instanceof PruneRefused ? 'REFUSED' : 'FAILED'}: ${e.message}`);
    process.exit(1);
  });
}
