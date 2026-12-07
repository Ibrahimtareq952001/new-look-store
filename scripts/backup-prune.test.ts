import { objectsToPrune, type ObjectIndex } from './backup-lib';
import { PruneRefused, runPrune } from './backup-prune';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('objectsToPrune', () => {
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
  const f = path.join(root, 'objects', bucket, key);
  await mkdir(path.dirname(f), { recursive: true });
  await writeFile(f, body);
}
async function putDay(day: string, index: unknown | null): Promise<void> {
  const d = path.join(root, day);
  await mkdir(d, { recursive: true });
  await writeFile(path.join(d, 'manifest.json'), '{}');
  await writeFile(path.join(d, 'newlook.dump'), 'dump');
  if (index !== null) await writeFile(path.join(d, 'objects.json'), typeof index === 'string' ? index : JSON.stringify(index));
}
const has = (...p: string[]) => existsSync(path.join(root, ...p));

async function threeDays() {
  // 11-01: oldest of Nov (kept). 11-15: removed by retention. 12-07: today (kept).
  await putDay('2026-11-01', { originals: { 'a/1.jpg': 2, 'shared.jpg': 2 } });
  await putDay('2026-11-15', { originals: { 'old/only.jpg': 2, 'shared.jpg': 2 }, public: { 'old/p.jpg': 2 } });
  await putDay('2026-12-07', { originals: { 'shared.jpg': 2, 'new.jpg': 2 }, public: {} });
  for (const k of ['a/1.jpg', 'shared.jpg', 'old/only.jpg', 'new.jpg', 'orphan.jpg']) await putObject('originals', k);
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
    // days, dumps and manifests are untouched, even the day retention would remove
    for (const d of ['2026-11-01', '2026-11-15', '2026-12-07']) {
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

  test('a day removed by retention with a broken objects.json does not block', async () => {
    await threeDays();
    await rm(path.join(root, '2026-11-15', 'objects.json'));
    const r = await runPrune(root, { yes: true, today: TODAY, log });
    expect(r.count).toBe(3);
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
    await putDay('2026-12-07', { originals: { 'keep.jpg': 2 } });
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
