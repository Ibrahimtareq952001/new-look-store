/**
 * `pnpm backup:prune`: deletes the photos under BACKUP_DIR/objects that no kept backup lists.
 * Kept = every day folder that has a manifest on disk (retention decides which days go, not prune). Dry run by
 * default, `--yes` deletes. It only ever touches files under objects/ (never a day folder, a dump
 * or a manifest), and never follows a symlink. `pnpm backup` runs it with deletion on at the end.
 */
import { open, lstat, readdir, readFile, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  cairoDate,
  indexStats,
  objectsToPrune,
  type BucketStats,
  type ObjectIndex,
  type ObjectRef,
} from './backup-lib';
import { acquireLock, backupRoot, fmtBytes, listBackupDays, objectPath } from './backup-fs';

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

async function readManifestObjects(root: string, day: string): Promise<Record<string, BucketStats>> {
  try {
    const m = JSON.parse(await readFile(path.join(root, day, 'manifest.json'), 'utf8')) as { objects?: unknown };
    if (typeof m.objects === 'object' && m.objects !== null && !Array.isArray(m.objects)) {
      return m.objects as Record<string, BucketStats>;
    }
  } catch {
    // fall through
  }
  throw new PruneRefused(`${day}/manifest.json cannot be read or has no photo counts: not pruning anything`);
}

/** Every kept day's index must match its manifest exactly, or a damaged index would wipe photos. */
function sameStats(a: Record<string, BucketStats>, b: Record<string, BucketStats>): boolean {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return (
    ka.length === kb.length &&
    ka.every((k, i) => k === kb[i] && a[k]!.count === b[k]!.count && a[k]!.bytes === b[k]!.bytes)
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

/** A download in flight (`<key>.part-<pid>`) is not a photo: never counted, never deleted. */
const PART_RE = /\.part-\d+$/;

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
      else if (st.isFile() && !PART_RE.test(name)) out.push({ bucket, key, size: st.size });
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

  try {
    await readdir(root);
  } catch {
    throw new PruneRefused(`no backup folder at ${root}: not pruning anything`);
  }
  let release: (() => Promise<void>) | undefined;
  if (opts.yes) {
    try {
      release = await acquireLock(root);
    } catch (e) {
      throw new PruneRefused(`${(e as Error).message}: not pruning anything`);
    }
  }
  try {
    return await prune(root, opts.yes === true, today, log);
  } finally {
    await release?.();
  }
}

async function prune(root: string, yes: boolean, today: string, log: (l: string) => void): Promise<PruneResult> {
  if ((await readdir(root)).some((n) => n.startsWith('.tmp-'))) {
    throw new PruneRefused('a backup is running (.tmp-* folder exists): not pruning anything');
  }

  const keptDays = await listBackupDays(root);
  if (keptDays.length === 0) throw new PruneRefused('no kept backup days: not pruning anything');
  const keptKeys: ObjectIndex[] = [];
  const keptBuckets = new Set<string>();
  for (const d of keptDays) {
    const index = await readIndex(root, d);
    const expected = await readManifestObjects(root, d);
    if (!sameStats(indexStats(index), expected)) {
      throw new PruneRefused(`${d}/objects.json does not match the photo counts in its manifest: not pruning anything`);
    }
    for (const b of Object.keys(expected)) keptBuckets.add(b);
    // Protect by the path backup.ts stores the photo at (objectPath), not by the raw key.
    const byPath: ObjectIndex = {};
    for (const [bucket, keys] of Object.entries(index)) {
      const base = path.join(root, 'objects', bucket);
      const m: Record<string, number> = (byPath[bucket] = {});
      for (const [key, size] of Object.entries(keys)) {
        let full: string;
        try {
          full = objectPath(root, bucket, key);
        } catch (e) {
          throw new PruneRefused(`${d}: ${(e as Error).message}: not pruning anything`);
        }
        m[path.relative(base, full).split(path.sep).join('/')] = size;
      }
    }
    keptKeys.push(byPath);
  }

  const disk = await listDisk(root);
  const strangers = [...new Set(disk.map((o) => o.bucket))].filter((b) => !keptBuckets.has(b));
  if (strangers.length > 0) {
    throw new PruneRefused(`objects/${strangers.join(', objects/')} is in no kept backup's manifest: not pruning anything`);
  }
  const sizes = new Map(disk.map((o) => [`${o.bucket}\0${o.key}`, o.size]));
  const doomedObjects = objectsToPrune(disk, keptKeys).sort(
    (a, b) => (a.bucket + '\0' + a.key < b.bucket + '\0' + b.key ? -1 : 1),
  );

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

  if (yes && doomedObjects.length > 0) {
    // Every deletion is recorded: bucket<TAB>key<TAB>bytes.
    const record = await open(path.join(root, `prune-${today}.log`), 'a', 0o600);
    let done = 0;
    try {
      for (const o of doomedObjects) {
        const bucketDir = path.join(root, 'objects', o.bucket);
        const file = path.join(bucketDir, ...o.key.split('/'));
        // Log first: the record may list one file whose delete then failed, never miss one.
        await record.appendFile(`${o.bucket}\t${o.key}\t${sizes.get(`${o.bucket}\0${o.key}`) ?? 0}\n`);
        try {
          await unlink(file);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw new Error(
              `prune failed after deleting ${done} of ${doomedObjects.length} (the deletion log may list one file that was not deleted, ${o.bucket}/${o.key}): ${(e as Error).message}`,
              { cause: e },
            );
          }
          done += 1; // already gone
          continue;
        }
        done += 1;
        await removeEmptyUp(path.dirname(file), bucketDir);
      }
    } finally {
      await record.close();
    }
  } else if (!yes && doomedObjects.length > 0) {
    log('dry run: nothing deleted. Run `pnpm backup:prune -- --yes` to delete these photos.');
  } else if (!yes) {
    log('dry run: nothing to prune.');
  }

  return { deleted: yes, keptDays, count: doomedObjects.length, bytes, perBucket };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runPrune(backupRoot(), { yes: process.argv.includes('--yes') }).catch((e: Error) => {
    console.error(`prune ${e instanceof PruneRefused ? 'REFUSED' : 'FAILED'}: ${e.message}`);
    process.exit(1);
  });
}
