import {
  assertScratchDb,
  cairoDate,
  checkObjects,
  compareManifest,
  daysToDelete,
  needsDownload,
  waitUntil,
  type Manifest,
} from './backup-lib';
import { hasBackupFor } from './backup';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const range = (start: string, n: number): string[] =>
  Array.from({ length: n }, (_, i) =>
    new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
  );

describe('daysToDelete', () => {
  test('20 consecutive days: the 6 oldest go, except the first of the month', () => {
    const days = range('2026-12-01', 20); // 12-01 .. 12-20
    const del = daysToDelete(days, '2026-12-20');
    // last 14 = 12-07..12-20 kept; 12-01 is the oldest of its month and is kept
    expect(del).toEqual(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  });

  test('20 days starting mid-month: the 6 oldest are all deleted but the month oldest', () => {
    const days = range('2026-12-05', 20); // 12-05 .. 12-24
    const del = daysToDelete(days, '2026-12-24');
    expect(del).toEqual(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']);
  });

  test('keeps the oldest of each month across 3 months', () => {
    const days = [
      '2026-09-10',
      '2026-09-20',
      '2026-10-03',
      '2026-10-30',
      '2026-11-02',
      '2026-11-15',
      '2026-12-05',
    ];
    expect(daysToDelete(days, '2026-12-05')).toEqual(['2026-09-20', '2026-10-30', '2026-11-15']);
  });

  test('today is in the list and is never deleted', () => {
    const days = range('2026-11-01', 40);
    const today = days[days.length - 1]!;
    expect(daysToDelete(days, today)).not.toContain(today);
  });

  test('ignores names that are not dates', () => {
    const days = [
      'objects',
      'backup.log',
      '2026-13-45',
      '2026-1-5',
      '2026-09-10',
      '2026-09-11',
      '2026-12-05',
    ];
    expect(daysToDelete(days, '2026-12-05')).toEqual(['2026-09-11']);
  });

  test('is order independent', () => {
    const days = range('2026-12-01', 20);
    expect(daysToDelete([...days].reverse(), '2026-12-20')).toEqual(daysToDelete(days, '2026-12-20'));
  });
});

describe('needsDownload', () => {
  test('missing local file', () => expect(needsDownload(null, { size: 5 })).toBe(true));
  test('same size', () => expect(needsDownload({ size: 5 }, { size: 5 })).toBe(false));
  test('different size', () => expect(needsDownload({ size: 4 }, { size: 5 })).toBe(true));
});

describe('compareManifest', () => {
  const expected: Manifest = {
    createdAt: '2026-12-06T00:00:00.000Z',
    db: { file: 'newlook.dump', bytes: 10 },
    tables: { products: 3, users: 2 },
    objects: { originals: { count: 4, bytes: 100 }, public: { count: 8, bytes: 50 } },
  };
  const actual = { tables: { ...expected.tables }, objects: { ...expected.objects } };

  test('equal gives no differences', () => expect(compareManifest(expected, actual)).toEqual([]));

  test('table count differs', () => {
    const d = compareManifest(expected, { ...actual, tables: { products: 3, users: 5 } });
    expect(d).toHaveLength(1);
    expect(d[0]).toMatch(/users/);
    expect(d[0]).toMatch(/2/);
    expect(d[0]).toMatch(/5/);
  });

  test('missing table', () => {
    const d = compareManifest(expected, { ...actual, tables: { products: 3 } });
    expect(d).toHaveLength(1);
    expect(d[0]).toMatch(/users/);
  });

  test('object count differs', () => {
    const d = compareManifest(expected, {
      ...actual,
      objects: { originals: { count: 3, bytes: 100 }, public: { count: 8, bytes: 50 } },
    });
    expect(d).toHaveLength(1);
    expect(d[0]).toMatch(/originals/);
  });
});

describe('assertScratchDb', () => {
  test('refuses newlook', () => expect(() => assertScratchDb('newlook')).toThrow());
  test('refuses newlook_test', () => expect(() => assertScratchDb('newlook_test')).toThrow());
  test('refuses look-alikes', () => expect(() => assertScratchDb('newlook_restore_check2')).toThrow());
  test('allows the scratch name', () => expect(() => assertScratchDb('newlook_restore_check')).not.toThrow());
});

describe('cairoDate', () => {
  test('22:30Z is already tomorrow in Cairo', () =>
    expect(cairoDate(new Date('2026-12-05T22:30:00Z'))).toBe('2026-12-06'));
  test('midday', () => expect(cairoDate(new Date('2026-12-05T10:00:00Z'))).toBe('2026-12-05'));
});

describe('checkObjects', () => {
  const index = { originals: { 'a.jpg': 10, 'b/c.jpg': 20 }, public: { 'p.webp': 5 } };
  const disk =
    (files: Record<string, number>) =>
    async (bucket: string, key: string): Promise<number | null> =>
      files[`${bucket}/${key}`] ?? null;
  const all = { 'originals/a.jpg': 10, 'originals/b/c.jpg': 20, 'public/p.webp': 5 };

  test('everything present with the right size', async () => {
    expect(await checkObjects(index, disk(all))).toEqual([]);
  });
  test('a missing key', async () => {
    const rest: Record<string, number> = { ...all };
    delete rest['originals/a.jpg'];
    const d = await checkObjects(index, disk(rest));
    expect(d).toHaveLength(1);
    expect(d[0]).toMatch(/originals\/a\.jpg/);
    expect(d[0]).toMatch(/missing/);
  });
  test('a size mismatch', async () => {
    const d = await checkObjects(index, disk({ ...all, 'public/p.webp': 4 }));
    expect(d).toHaveLength(1);
    expect(d[0]).toMatch(/public\/p\.webp/);
    expect(d[0]).toMatch(/10|5/);
  });
  test('an extra file on disk is fine', async () => {
    expect(await checkObjects(index, disk({ ...all, 'public/extra.webp': 9 }))).toEqual([]);
  });
});

describe('waitUntil', () => {
  // A fake clock: sleep() moves time forward instead of waiting.
  const clock = () => {
    let t = 0;
    return { now: () => t, sleep: async (ms: number) => void (t += ms) };
  };

  test('ready at once: one probe, true', async () => {
    let calls = 0;
    const c = clock();
    const ok = await waitUntil(async () => (calls++, true), { timeoutMs: 300_000, intervalMs: 5_000, ...c });
    expect(ok).toBe(true);
    expect(calls).toBe(1);
  });
  test('ready on the third probe (Docker waking up): true', async () => {
    let calls = 0;
    const c = clock();
    const ok = await waitUntil(async () => ++calls >= 3, { timeoutMs: 300_000, intervalMs: 5_000, ...c });
    expect(ok).toBe(true);
    expect(calls).toBe(3);
    expect(c.now()).toBe(10_000);
  });
  test('never ready: false once the timeout has passed, not before', async () => {
    let calls = 0;
    const c = clock();
    const ok = await waitUntil(async () => (calls++, false), { timeoutMs: 300_000, intervalMs: 5_000, ...c });
    expect(ok).toBe(false);
    expect(c.now()).toBeGreaterThanOrEqual(300_000);
    expect(calls).toBe(61);
  });
  test('a probe that throws counts as not ready', async () => {
    let calls = 0;
    const c = clock();
    const ok = await waitUntil(
      async () => {
        if (++calls < 2) throw new Error('docker: connection refused');
        return true;
      },
      { timeoutMs: 300_000, intervalMs: 5_000, ...c },
    );
    expect(ok).toBe(true);
  });
});

describe('hasBackupFor', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'nl-backup-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test('a day folder with a manifest is a backup', async () => {
    await mkdir(path.join(root, '2026-12-06'));
    await writeFile(path.join(root, '2026-12-06', 'manifest.json'), '{}');
    expect(await hasBackupFor(root, '2026-12-06')).toBe(true);
  });
  test('a day folder without a manifest is not', async () => {
    await mkdir(path.join(root, '2026-12-06'));
    expect(await hasBackupFor(root, '2026-12-06')).toBe(false);
  });
  test('another day does not count', async () => {
    await mkdir(path.join(root, '2026-12-05'));
    await writeFile(path.join(root, '2026-12-05', 'manifest.json'), '{}');
    expect(await hasBackupFor(root, '2026-12-06')).toBe(false);
  });
  test('a missing root is no backup, not an error', async () => {
    expect(await hasBackupFor(path.join(root, 'nope'), '2026-12-06')).toBe(false);
  });
});
