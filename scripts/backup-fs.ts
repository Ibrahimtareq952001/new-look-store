/** Small filesystem helpers shared by backup.ts, backup-prune.ts and the other backup scripts (no imports from them). */
import { closeSync, openSync, writeSync } from 'node:fs';
import { readFile, readdir, stat, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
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

/**
 * Exclusive lock `<root>/.lock` (O_EXCL, holds the pid). `pnpm backup` and `pnpm backup:prune`
 * take it, so they never run at the same time. A lock whose pid is dead is taken over.
 * Returns the release function.
 */
export async function acquireLock(root: string): Promise<() => Promise<void>> {
  const file = path.join(root, LOCK_NAME);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(file, 'wx', 0o600);
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return async () => {
        await unlink(file).catch(() => undefined);
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    const pid = Number.parseInt(await readFile(file, 'utf8').catch(() => ''), 10);
    if (Number.isInteger(pid) && pid > 0 && pidAlive(pid)) {
      throw new Error(`another backup or prune is running (pid ${pid}, lock ${file})`);
    }
    await unlink(file).catch(() => undefined); // stale: its owner is gone
  }
  throw new Error(`another backup or prune is running (lock ${file})`);
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}
