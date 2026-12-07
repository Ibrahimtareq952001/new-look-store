import { indexStats, objectsToPrune, type ObjectIndex } from './backup-lib';
import { acquireLock, objectPath } from './backup-fs';
import { PruneRefused, runPrune } from './backup-prune';
import { pruneAfterBackup } from './backup';
import { existsSync } from 'node:fs';
import {
  chmod,
  utimes,
  mkdtemp,
  mkdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
  readdir,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('objectsToPrune', () => {
  test('compares keys case-insensitively (APFS)', () => {
    expect(objectsToPrune([{ bucket: 'a', key: 'Photo.JPG' }], [{ a: { 'photo.jpg': 1 } }])).toEqual([]);
  });

  test('returns on-disk objects no kept index lists, per bucket', () => {
    const onDisk = [
      { bucket: 'a', key: 'x.jpg' },
      { bucket: 'a', key: 'y.jpg' },
      { bucket: 'b', key: 'x.jpg' },
      { bucket: 'c', key: 'z.jpg' },
    ];
    const kept: ObjectIndex[] = [{ a: { 'x.jpg': 1 } }, { b: { 'x.jpg': 1 }, a: {} }];
    expect(objectsToPrune(onDisk, kept)).toEqual([
      { bucket: 'a', key: 'y.jpg' },
      { bucket: 'c', key: 'z.jpg' },
    ]);
  });

  test('a key kept by any one day is kept; no kept days prunes everything', () => {
    const onDisk = [{ bucket: 'a', key: 'k' }];
    expect(objectsToPrune(onDisk, [{ a: {} }, { a: { k: 3 } }])).toEqual([]);
    expect(objectsToPrune(onDisk, [])).toEqual([{ bucket: 'a', key: 'k' }]);
  });

  test('compares keys regardless of unicode normalization', () => {
    const nfd = 'café.jpg';
    const nfc = 'café.jpg';
    expect(objectsToPrune([{ bucket: 'a', key: nfd }], [{ a: { [nfc]: 1 } }])).toEqual([]);
  });
});

/** An explicit boot time, so no lock test depends on the machine's real uptime. */
const longAgo = (): number => Date.now() - 24 * 3_600_000;
const TODAY = '2026-12-07';
let root: string;
const logs: string[] = [];
const log = (l: string) => logs.push(l);

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'nlk-prune-'));
  logs.length = 0;
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function putObject(bucket: string, key: string, body = 'xx'): Promise<void> {
  const f = objectPath(root, bucket, key);
  await mkdir(path.dirname(f), { recursive: true });
  await writeFile(f, body);
}
async function putDay(day: string, index: unknown | null, manifestObjects?: unknown): Promise<void> {
  const d = path.join(root, day);
  await mkdir(d, { recursive: true });
  const objects =
    manifestObjects ?? (index && typeof index === 'object' ? indexStats(index as ObjectIndex) : {});
  await writeFile(path.join(d, 'manifest.json'), JSON.stringify({ objects }));
  await writeFile(path.join(d, 'newlook.dump'), 'dump');
  if (index !== null)
    await writeFile(path.join(d, 'objects.json'), typeof index === 'string' ? index : JSON.stringify(index));
}
const has = (...p: string[]) => existsSync(path.join(root, ...p));

async function threeDays() {
  // Two backups on disk. A third day was removed by retention: its unique photos are orphans.
  await putDay('2026-11-01', { originals: { 'a/1.jpg': 2, 'shared.jpg': 2 }, public: {} });
  await putDay('2026-12-07', { originals: { 'shared.jpg': 2, 'new.jpg': 2 }, public: {} });
  for (const k of ['a/1.jpg', 'shared.jpg', 'old/only.jpg', 'new.jpg', 'orphan.jpg'])
    await putObject('originals', k);
  await putObject('public', 'old/p.jpg');
}

describe('runPrune', () => {
  test('--yes prunes what no kept day lists and keeps shared ones', async () => {
    await threeDays();
    const r = await runPrune(root, { yes: true, today: TODAY, log });
    expect(r.deleted).toBe(true);
    expect(r.count).toBe(3);
    expect(has('objects/originals/old/only.jpg')).toBe(false);
    expect(has('objects/originals/orphan.jpg')).toBe(false);
    expect(has('objects/public/old/p.jpg')).toBe(false);
    for (const k of ['a/1.jpg', 'shared.jpg', 'new.jpg']) expect(has('objects/originals', k)).toBe(true);
    // days, dumps and manifests are untouched
    for (const d of ['2026-11-01', '2026-12-07']) {
      expect(has(d, 'manifest.json')).toBe(true);
      expect(has(d, 'newlook.dump')).toBe(true);
      expect(has(d, 'objects.json')).toBe(true);
    }
  });

  test('dry run is the default and deletes nothing', async () => {
    await threeDays();
    const r = await runPrune(root, { today: TODAY, log });
    expect(r.deleted).toBe(false);
    expect(r.count).toBe(3);
    expect(has('objects/originals/orphan.jpg')).toBe(true);
    expect(has('objects/originals/old/only.jpg')).toBe(true);
    const out = logs.join('\n');
    expect(out).toContain('originals');
    expect(out).toContain('orphan.jpg');
    expect(out).toMatch(/dry run/i);
  });

  test('refuses when a kept day has no objects.json', async () => {
    await threeDays();
    await rm(path.join(root, '2026-12-07', 'objects.json'));
    await expect(runPrune(root, { yes: true, today: TODAY, log })).rejects.toBeInstanceOf(PruneRefused);
    expect(has('objects/originals/orphan.jpg')).toBe(true);
  });

  test('refuses when a kept day has an unparsable objects.json', async () => {
    await threeDays();
    await writeFile(path.join(root, '2026-12-07', 'objects.json'), '{oops');
    await expect(runPrune(root, { yes: true, today: TODAY, log })).rejects.toBeInstanceOf(PruneRefused);
    await writeFile(path.join(root, '2026-12-07', 'objects.json'), '{"originals":{"k":"big"}}');
    await expect(runPrune(root, { yes: true, today: TODAY, log })).rejects.toBeInstanceOf(PruneRefused);
    expect(has('objects/originals/orphan.jpg')).toBe(true);
  });

  test('C1: every day with a manifest is kept, whatever the date (gap scenario)', async () => {
    await putDay('2026-11-01', { originals: { 'old.jpg': 2 } });
    await putDay('2026-11-10', { originals: { 'new.jpg': 2 } });
    await putObject('originals', 'old.jpg');
    await putObject('originals', 'new.jpg');
    await putObject('originals', 'orphan.jpg');
    const r = await runPrune(root, { yes: true, today: '2026-12-01', log });
    expect(r.keptDays).toEqual(['2026-11-01', '2026-11-10']);
    expect(has('objects/originals/new.jpg')).toBe(true);
    expect(has('objects/originals/old.jpg')).toBe(true);
    expect(has('objects/originals/orphan.jpg')).toBe(false);
  });

  test('C2: refuses when an index is empty or partial compared with its manifest', async () => {
    await putObject('originals', 'a.jpg');
    await putObject('originals', 'b.jpg');
    const manifest = { originals: { count: 2, bytes: 4 } };
    for (const idx of [
      {},
      { originals: {} },
      { originals: { 'a.jpg': 2 } },
      { originals: { 'a.jpg': 2, 'b.jpg': 3 } },
    ]) {
      await putDay('2026-12-07', idx, manifest);
      await expect(runPrune(root, { yes: true, log })).rejects.toThrow(/does not match/);
    }
    expect(has('objects/originals/a.jpg')).toBe(true);
    expect(has('objects/originals/b.jpg')).toBe(true);
  });

  test('C2: refuses when a bucket folder is in no kept manifest', async () => {
    await putDay('2026-12-07', { originals: { 'k.jpg': 2 } });
    await putObject('originals', 'k.jpg');
    await putObject('mystery', 'x.jpg');
    await expect(runPrune(root, { yes: true, log })).rejects.toThrow(/mystery/);
    expect(has('objects/mystery/x.jpg')).toBe(true);
  });

  test('I1: listed keys with //, ./, ../ and case differences are never deleted', async () => {
    const keys = ['a//b.jpg', 'c/./d.jpg', 'x/../e.jpg'];
    await putDay('2026-12-07', {
      originals: { ...Object.fromEntries(keys.map((k) => [k, 2])), 'Photo.JPG': 2 },
    });
    for (const k of keys) await putObject('originals', k);
    await putObject('originals', 'photo.jpg'); // stored under another case than listed
    await putObject('originals', 'orphan.jpg');
    const r = await runPrune(root, { yes: true, log });
    expect(r.count).toBe(1);
    expect(has('objects/originals/a/b.jpg')).toBe(true);
    expect(has('objects/originals/c/d.jpg')).toBe(true);
    expect(has('objects/originals/e.jpg')).toBe(true);
    expect(has('objects/originals/photo.jpg')).toBe(true);
    expect(has('objects/originals/orphan.jpg')).toBe(false);
  });

  test('I2: refuses while another run holds the lock, and releases its own', async () => {
    await threeDays();
    await writeFile(path.join(root, '.lock'), String(process.pid));
    await expect(runPrune(root, { yes: true, log })).rejects.toThrow(/running/);
    expect(has('objects/originals/orphan.jpg')).toBe(true);
    await rm(path.join(root, '.lock'));
    await runPrune(root, { yes: true, log });
    expect(has('.lock')).toBe(false);
  });

  test('I2: a stale lock (dead pid) is taken over', async () => {
    await threeDays();
    await writeFile(path.join(root, '.lock'), '999999');
    const r = await runPrune(root, { yes: true, log });
    expect(r.count).toBe(3);
    expect(has('.lock')).toBe(false);
  });

  test('I2: acquireLock is exclusive', async () => {
    const release = await acquireLock(root, { bootTime: longAgo() });
    await expect(acquireLock(root, { bootTime: longAgo() })).rejects.toThrow(/running/);
    await release();
    await (
      await acquireLock(root, { bootTime: longAgo() })
    )();
  });

  test('N2: a lock older than 6 hours is stale even if its pid is alive (pid reuse, EPERM pid 1)', async () => {
    for (const pid of [String(process.ppid), '1']) {
      await writeFile(path.join(root, '.lock'), pid);
      const old = new Date(Date.now() - 7 * 3_600_000);
      await utimes(path.join(root, '.lock'), old, old);
      await (
        await acquireLock(root, { bootTime: longAgo() })
      )();
    }
    await writeFile(path.join(root, '.lock'), '1');
    await expect(acquireLock(root, { bootTime: longAgo() })).rejects.toThrow(/running/); // pid 1 alive, lock fresh: held
    await rm(path.join(root, '.lock'));
  });

  test('N2: a lock older than the boot time is stale', async () => {
    await writeFile(path.join(root, '.lock'), String(process.ppid));
    const t = new Date(Date.now() - 3_600_000);
    await utimes(path.join(root, '.lock'), t, t);
    await expect(acquireLock(root, { bootTime: Date.now() - 7_200_000 })).rejects.toThrow(/running/);
    await (
      await acquireLock(root, { bootTime: Date.now() - 1_800_000 })
    )();
  });

  test('N1: an empty or unreadable fresh lock is held, not stale; an old one is taken over', async () => {
    await writeFile(path.join(root, '.lock'), '');
    await expect(acquireLock(root, { bootTime: longAgo() })).rejects.toThrow(/running/);
    await writeFile(path.join(root, '.lock'), 'garbage');
    await expect(acquireLock(root, { bootTime: longAgo() })).rejects.toThrow(/running/);
    const old = new Date(Date.now() - 7 * 3_600_000);
    await utimes(path.join(root, '.lock'), old, old);
    await (
      await acquireLock(root, { bootTime: longAgo() })
    )();
    expect((await readdir(root)).filter((n) => n.startsWith('.lock'))).toEqual([]);
  });

  test('N1: the lock is written whole, with the pid, and leaves no temp files', async () => {
    const release = await acquireLock(root, { bootTime: longAgo() });
    expect(await readFile(path.join(root, '.lock'), 'utf8')).toMatch(new RegExp(`^${process.pid} \\S+$`));
    expect((await readdir(root)).filter((n) => n.startsWith('.lock'))).toEqual(['.lock']);
    await release();
  });

  test('N4: waitMs polls until the lock is free, then gives up', async () => {
    await writeFile(path.join(root, '.lock'), String(process.pid));
    let polls = 0;
    const sleep = async () => {
      if (++polls === 2) await rm(path.join(root, '.lock'));
    };
    await (
      await acquireLock(root, { bootTime: longAgo(), waitMs: 600_000, pollMs: 5_000, sleep })
    )();
    expect(polls).toBe(2);
    await writeFile(path.join(root, '.lock'), String(process.pid));
    let t = 0;
    await expect(
      acquireLock(root, {
        bootTime: longAgo(),
        waitMs: 10_000,
        pollMs: 5_000,
        sleep: async () => void (t += 5_000),
        now: () => t,
      }),
    ).rejects.toThrow(/running/);
    expect(t).toBe(10_000);
    await rm(path.join(root, '.lock'));
  });

  test('N5: the log line is written before the unlink, so a failed delete is still listed', async () => {
    await putDay('2026-12-07', { originals: { 'k.jpg': 2 } });
    await putObject('originals', 'k.jpg');
    await putObject('originals', 'a.jpg');
    await putObject('originals', 'sub/z.jpg');
    const sub = path.join(root, 'objects/originals/sub');
    await chmod(sub, 0o500);
    try {
      await expect(runPrune(root, { yes: true, today: TODAY, log })).rejects.toThrow(/may list one file/);
    } finally {
      await chmod(sub, 0o700);
    }
    const lines = (await readFile(path.join(root, 'prune-2026-12-07.log'), 'utf8')).trim().split('\n');
    expect(lines).toEqual(['originals\ta.jpg\t2', 'originals\tsub/z.jpg\t2']);
  });

  test('R1: release leaves a lock that another run created in the meantime', async () => {
    const release = await acquireLock(root, { bootTime: longAgo() });
    await rm(path.join(root, '.lock'));
    await writeFile(path.join(root, '.lock'), '4242');
    await release();
    expect(await readFile(path.join(root, '.lock'), 'utf8')).toBe('4242');
    await rm(path.join(root, '.lock'));
  });

  test("R1b: release leaves another run's lock even when it reuses our inode", async () => {
    const release = await acquireLock(root, { bootTime: longAgo() });
    // Same file, same inode, another run's contents: what Linux gives when an inode is reused at once.
    await writeFile(path.join(root, '.lock'), '4242 other-run');
    await release();
    expect(await readFile(path.join(root, '.lock'), 'utf8')).toBe('4242 other-run');
    await rm(path.join(root, '.lock'));
  });

  test('I2: *.part-* files are neither counted nor deleted', async () => {
    await putDay('2026-12-07', { originals: { 'k.jpg': 2 } });
    await putObject('originals', 'k.jpg');
    await putObject('originals', 'k.jpg.part-4242');
    const r = await runPrune(root, { yes: true, log });
    expect(r.count).toBe(0);
    expect(has('objects/originals/k.jpg.part-4242')).toBe(true);
  });

  test('I3: real deletions are appended to prune-<day>.log (mode 0600); dry run writes none', async () => {
    await threeDays();
    await runPrune(root, { today: TODAY, log });
    expect(has('prune-2026-12-07.log')).toBe(false);
    await runPrune(root, { yes: true, today: TODAY, log });
    const f = path.join(root, 'prune-2026-12-07.log');
    expect(((await stat(f)).mode & 0o777).toString(8)).toBe('600');
    const lines = (await readFile(f, 'utf8')).trim().split('\n').sort();
    expect(lines).toEqual(
      ['originals\told/only.jpg\t2', 'originals\torphan.jpg\t2', 'public\told/p.jpg\t2'].sort(),
    );
  });

  test('M2: an unlink failure reports how far it got', async () => {
    await putDay('2026-12-07', { originals: { 'k.jpg': 2 } });
    await putObject('originals', 'k.jpg');
    await putObject('originals', 'a.jpg');
    await putObject('originals', 'sub/z.jpg');
    const sub = path.join(root, 'objects/originals/sub');
    await chmod(sub, 0o500);
    try {
      await expect(runPrune(root, { yes: true, log })).rejects.toThrow(/prune failed after deleting 1 of 2/);
    } finally {
      await chmod(sub, 0o700);
    }
    expect(has('objects/originals/a.jpg')).toBe(false);
  });

  test('refuses while a .tmp-* folder exists', async () => {
    await threeDays();
    await mkdir(path.join(root, '.tmp-2026-12-07-123'));
    await expect(runPrune(root, { yes: true, today: TODAY, log })).rejects.toThrow(/running/);
    expect(has('objects/originals/orphan.jpg')).toBe(true);
  });

  test('refuses with no backup days', async () => {
    await putObject('originals', 'orphan.jpg');
    await mkdir(path.join(root, '2026-12-07')); // no manifest: not a backup
    await expect(runPrune(root, { yes: true, today: TODAY, log })).rejects.toBeInstanceOf(PruneRefused);
    expect(has('objects/originals/orphan.jpg')).toBe(true);
  });

  test('removes emptied directories but never objects/ or a bucket folder', async () => {
    await putDay('2026-12-07', { originals: { 'keep.jpg': 2 }, public: {} });
    await putObject('originals', 'keep.jpg');
    await putObject('originals', 'deep/er/gone.jpg');
    await putObject('public', 'only/gone.jpg');
    await runPrune(root, { yes: true, today: TODAY, log });
    expect(has('objects/originals/deep')).toBe(false);
    expect(has('objects/public/only')).toBe(false);
    expect(has('objects/public')).toBe(true);
    expect(has('objects/originals/keep.jpg')).toBe(true);
    expect(has('objects')).toBe(true);
  });

  test('does not follow symlinks out of the root', async () => {
    await putDay('2026-12-07', { originals: { 'keep.jpg': 2 } });
    await putObject('originals', 'keep.jpg');
    const outside = await mkdtemp(path.join(tmpdir(), 'nlk-outside-'));
    try {
      await writeFile(path.join(outside, 'precious.txt'), 'x');
      await symlink(outside, path.join(root, 'objects', 'originals', 'linkdir'));
      await symlink(path.join(outside, 'precious.txt'), path.join(root, 'objects', 'originals', 'linkfile'));
      const r = await runPrune(root, { yes: true, today: TODAY, log });
      expect(r.count).toBe(0);
      expect(await readFile(path.join(outside, 'precious.txt'), 'utf8')).toBe('x');
      expect(await readdir(outside)).toEqual(['precious.txt']);
      expect(has('objects/originals/linkdir')).toBe(true);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});

describe('pruneAfterBackup (the automatic run)', () => {
  const lines: string[] = [];
  const out = (l: string) => lines.push(l);
  beforeEach(() => {
    lines.length = 0;
  });

  test('prunes and logs one summary line once the day manifest exists', async () => {
    await putDay('2026-12-07', { originals: { 'k.jpg': 2 } });
    await putObject('originals', 'k.jpg');
    await putObject('originals', 'orphan.jpg');
    await pruneAfterBackup(root, '2026-12-07', out);
    expect(has('objects/originals/orphan.jpg')).toBe(false);
    expect(lines).toEqual(['prune: removed 1 photos (0.0 KB) no kept backup lists']);
  });

  test('does nothing when that day has no manifest', async () => {
    await putDay('2026-12-06', { originals: { 'k.jpg': 2 } });
    await putObject('originals', 'orphan.jpg');
    await pruneAfterBackup(root, '2026-12-07', out);
    expect(has('objects/originals/orphan.jpg')).toBe(true);
    expect(lines).toEqual([]);
  });

  test('a refusal is logged with its reason and never thrown', async () => {
    await putDay('2026-12-07', { originals: { 'k.jpg': 2 } });
    await rm(path.join(root, '2026-12-07', 'objects.json'));
    await putObject('originals', 'orphan.jpg');
    await expect(pruneAfterBackup(root, '2026-12-07', out)).resolves.toBeUndefined();
    expect(lines.join('\n')).toMatch(/prune (skipped|failed).*objects\.json/);
    expect(has('objects/originals/orphan.jpg')).toBe(true);
  });

  test('never throws, even for a missing folder or a throwing logger', async () => {
    await expect(pruneAfterBackup(path.join(root, 'nope'), '2026-12-07', out)).resolves.toBeUndefined();
    await putDay('2026-12-07', { originals: {} });
    await expect(
      pruneAfterBackup(root, '2026-12-07', () => {
        throw new Error('log broke');
      }),
    ).resolves.toBeUndefined();
  });

  test('a partial failure is logged as failed', async () => {
    await putDay('2026-12-07', { originals: { 'k.jpg': 2 } });
    await putObject('originals', 'k.jpg');
    await putObject('originals', 'sub/z.jpg');
    const sub = path.join(root, 'objects/originals/sub');
    await chmod(sub, 0o500);
    try {
      await pruneAfterBackup(root, '2026-12-07', out);
    } finally {
      await chmod(sub, 0o700);
    }
    expect(lines.join('\n')).toMatch(/prune failed after deleting 0 of 1/);
  });
});
