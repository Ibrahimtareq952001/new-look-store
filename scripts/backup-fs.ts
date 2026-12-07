/** Small filesystem helpers shared by backup.ts, backup-prune.ts and the other backup scripts (no imports from them). */
import { randomBytes } from 'node:crypto';
import { link, lstat, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir, uptime } from 'node:os';
import path from 'node:path';

export function backupRoot(env: NodeJS.ProcessEnv = process.env): string {
  return env.BACKUP_DIR ? path.resolve(env.BACKUP_DIR) : path.join(homedir(), 'Backups', 'newlook');
}

export function fmtBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024).toFixed(1)} KB`;
}

/** True when `<root>/<day>` holds a finished backup (its manifest is written last). */
export async function hasBackupFor(root: string, day: string): Promise<boolean> {
  try {
    return (await stat(path.join(root, day, 'manifest.json'))).isFile();
  } catch {
    return false;
  }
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

const LOCK_NAME = '.lock';
const LOCK_MAX_AGE_MS = 6 * 3_600_000;

export interface LockOptions {
  /** Keep trying for this long when the lock is held (default: refuse at once). */
  waitMs?: number;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Boot time in ms since epoch; a lock written before it is stale. Default: from os.uptime(). */
  bootTime?: number;
}

/**
 * Exclusive lock `<root>/.lock` holding the pid. `pnpm backup` and `pnpm backup:prune` take it,
 * so they never run at the same time. It appears atomically (written to a temp file, then
 * `link()`ed). A lock is stale when its pid is dead, or when it is older than the last boot or
 * than 6 hours (a crashed run whose pid was reused). An empty or unreadable lock is held unless
 * it is that old. Returns the release function.
 */
export async function acquireLock(root: string, opts: LockOptions = {}): Promise<() => Promise<void>> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = now() + (opts.waitMs ?? 0);
  for (;;) {
    const release = await tryLock(root, opts.bootTime);
    if (release) return release;
    if (now() >= deadline) {
      throw new Error(`another backup or prune is running (lock ${path.join(root, LOCK_NAME)})`);
    }
    await sleep(opts.pollMs ?? 5_000);
  }
}

async function isStale(file: string, bootTime: number): Promise<boolean> {
  let mtime: number;
  try {
    mtime = (await stat(file)).mtimeMs;
  } catch {
    return false;
  }
  if (mtime < bootTime || Date.now() - mtime > LOCK_MAX_AGE_MS) return true;
  const pid = Number.parseInt(await readFile(file, 'utf8').catch(() => ''), 10);
  return Number.isInteger(pid) && pid > 0 && !pidAlive(pid);
}

/** One attempt: the release function, or null when another run holds the lock. */
async function tryLock(root: string, bootOpt?: number): Promise<(() => Promise<void>) | null> {
  const file = path.join(root, LOCK_NAME);
  const bootTime = bootOpt ?? Date.now() - uptime() * 1000;
  const uniq = `${process.pid}-${randomBytes(4).toString('hex')}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const tmp = path.join(root, `${LOCK_NAME}.tmp-${uniq}`);
    // "<pid> <token>": the pid tells a dead holder; the token tells our lock from another run's,
    // even when that one reuses our freed inode (Linux does this at once).
    const body = `${process.pid} ${uniq}-${attempt}`;
    await writeFile(tmp, body, { flag: 'wx', mode: 0o600 });
    try {
      await link(tmp, file);
      const mine = await lstat(file);
      return async () => {
        // Only remove the file this run created, never another run's lock.
        const now = await lstat(file).catch(() => null);
        if (!now || now.dev !== mine.dev || now.ino !== mine.ino) return;
        if ((await readFile(file, 'utf8').catch(() => '')) !== body) return;
        await unlink(file).catch(() => undefined);
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    } finally {
      await unlink(tmp).catch(() => undefined);
    }
    if (!(await isStale(file, bootTime))) return null;
    // Take over: move it aside first, so only one contender can; then re-check what we moved.
    const aside = path.join(root, `${LOCK_NAME}.stale-${uniq}`);
    try {
      await rename(file, aside);
    } catch {
      return null; // someone else took it
    }
    const stillStale = await isStale(aside, bootTime);
    if (!stillStale) {
      // We moved a live lock that replaced the stale one: put it back and refuse.
      await link(aside, file).catch(() => undefined);
      await unlink(aside).catch(() => undefined);
      return null;
    }
    await unlink(aside).catch(() => undefined);
  }
  return null;
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}
