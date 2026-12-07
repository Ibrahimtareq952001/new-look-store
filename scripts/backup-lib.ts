/** Pure logic for `pnpm backup` and `pnpm backup:check` (no I/O, so it is unit-tested). */

export const SCRATCH_DB = 'newlook_restore_check';
export const KEEP_RECENT_DAYS = 14;

export interface BucketStats {
  count: number;
  bytes: number;
}

export interface Manifest {
  createdAt: string;
  db: { file: string; bytes: number };
  tables: Record<string, number>;
  objects: Record<string, BucketStats>;
}

/** The day's photo index: every key of the post-dump listing with its size, per bucket. */
export type ObjectIndex = Record<string, Record<string, number>>;

export function indexStats(index: ObjectIndex): Record<string, BucketStats> {
  const out: Record<string, BucketStats> = {};
  for (const [bucket, keys] of Object.entries(index)) {
    const sizes = Object.values(keys);
    out[bucket] = { count: sizes.length, bytes: sizes.reduce((a, b) => a + b, 0) };
  }
  return out;
}

/**
 * Every indexed key must exist on disk with exactly the indexed size. Extra files on disk are
 * fine here (the objects folder is shared by all days; `pnpm backup:prune` removes the ones no
 * kept day lists).
 */
export async function checkObjects(
  index: ObjectIndex,
  sizeOnDisk: (bucket: string, key: string) => Promise<number | null>,
): Promise<string[]> {
  const out: string[] = [];
  for (const [bucket, keys] of Object.entries(index)) {
    for (const [key, size] of Object.entries(keys)) {
      const got = await sizeOnDisk(bucket, key);
      if (got === null) out.push(`photo ${bucket}/${key} is missing on disk (expected ${size} bytes)`);
      else if (got !== size) out.push(`photo ${bucket}/${key}: expected ${size} bytes, found ${got}`);
    }
  }
  return out;
}

export interface ObjectRef {
  bucket: string;
  key: string;
}

/** NFC and lower case: APFS is case-insensitive, and folding more only protects more files. */
const fold = (key: string): string => key.normalize('NFC').toLowerCase();

/**
 * On-disk objects that no kept day's index lists (same bucket, same key). Keys are compared
 * in NFC and lower case, so a filesystem that hands back another form never gets a listed photo deleted.
 */
export function objectsToPrune(onDisk: ObjectRef[], kept: ObjectIndex[]): ObjectRef[] {
  const listed = new Map<string, Set<string>>();
  for (const index of kept) {
    for (const [bucket, keys] of Object.entries(index)) {
      let set = listed.get(bucket);
      if (!set) listed.set(bucket, (set = new Set()));
      for (const key of Object.keys(keys)) set.add(fold(key));
    }
  }
  return onDisk.filter((o) => !listed.get(o.bucket)?.has(fold(o.key)));
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Milliseconds for a `YYYY-MM-DD` name, or null when it is not a real calendar date. */
function dayMs(name: string): number | null {
  const m = DAY_RE.exec(name);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === name ? ms : null;
}

/**
 * Which day folders to delete. Kept: the last 14 calendar days up to `today`, and the oldest
 * day of each month. Names that are not real dates are ignored (never returned).
 */
export function daysToDelete(days: string[], today: string): string[] {
  const todayMs = dayMs(today);
  if (todayMs === null) throw new Error(`today is not a date: ${today}`);
  const valid = [...new Set(days)].filter((d) => dayMs(d) !== null).sort();
  const oldestOfMonth = new Set<string>();
  for (const d of valid) {
    const month = d.slice(0, 7);
    if (![...oldestOfMonth].some((k) => k.startsWith(month))) oldestOfMonth.add(d);
  }
  const cutoff = todayMs - (KEEP_RECENT_DAYS - 1) * 86_400_000;
  return valid.filter((d) => dayMs(d)! < cutoff && !oldestOfMonth.has(d));
}

/** Objects never change once written, so a missing file or a different size is all we check. */
export function needsDownload(local: { size: number } | null, remote: { size: number }): boolean {
  return local === null || local.size !== remote.size;
}

/** Human-readable differences between the manifest and what a restore/disk shows. Empty = OK. */
export function compareManifest(
  expected: Manifest,
  actual: { tables: Record<string, number>; objects: Record<string, BucketStats> },
): string[] {
  const out: string[] = [];
  for (const [name, n] of Object.entries(expected.tables)) {
    const got = actual.tables[name];
    if (got === undefined) out.push(`table ${name} is missing after restore (expected ${n} rows)`);
    else if (got !== n) out.push(`table ${name}: expected ${n} rows, found ${got}`);
  }
  for (const name of Object.keys(actual.tables)) {
    if (!(name in expected.tables))
      out.push(`table ${name} is not in the manifest (found ${actual.tables[name]} rows)`);
  }
  for (const [bucket, s] of Object.entries(expected.objects)) {
    const got = actual.objects[bucket];
    if (!got) out.push(`bucket ${bucket}: no objects folder on disk (expected ${s.count})`);
    else if (got.count !== s.count)
      out.push(`bucket ${bucket}: expected ${s.count} objects, found ${got.count} on disk`);
  }
  return out;
}

/** The restore check drops and recreates a database; this is the only name it may touch. */
export function assertScratchDb(name: string): void {
  if (name !== SCRATCH_DB) {
    throw new Error(`refusing to drop or create database "${name}": only "${SCRATCH_DB}" is allowed`);
  }
}

/** `YYYY-MM-DD` in Africa/Cairo. */
export function cairoDate(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Polls `probe` until it answers true or `timeoutMs` has passed. A probe that throws counts as
 * "not ready". Used after the Mac wakes up: launchd starts the 03:00 backup at once, while
 * Docker Desktop may still be resuming.
 */
export async function waitUntil(
  probe: () => Promise<boolean>,
  opts: {
    timeoutMs: number;
    intervalMs: number;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<boolean> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = now() + opts.timeoutMs;
  for (;;) {
    if (await probe().catch(() => false)) return true;
    if (now() >= deadline) return false;
    await sleep(opts.intervalMs);
  }
}
