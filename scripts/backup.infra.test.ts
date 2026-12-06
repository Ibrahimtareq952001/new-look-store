import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runBackup } from './backup';
import { runCheck, scratchDbExists } from './backup-check';
import { countRows, localSize, objectPath } from './backup';
import { checkObjects, indexStats, type Manifest, type ObjectIndex } from './backup-lib';

// Needs the compose stack running. Only reads from the shop; writes into a temp folder.
describe('backup', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'newlook-backup-test-'));
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test('backs up, restores cleanly, and the second run downloads nothing', async () => {
    const log = () => undefined;
    const first = await runBackup({ root, log });

    const manifest = JSON.parse(await readFile(path.join(first.dir, 'manifest.json'), 'utf8')) as Manifest;
    expect((await stat(path.join(first.dir, 'newlook.dump'))).size).toBeGreaterThan(0);
    expect(manifest.tables).toEqual(await countRows(process.env.DATABASE_URL!));
    const index = JSON.parse(await readFile(path.join(first.dir, 'objects.json'), 'utf8')) as ObjectIndex;
    expect(indexStats(index)).toEqual(manifest.objects);
    expect(
      await checkObjects(index, async (b, k) => (await localSize(objectPath(root, b, k)))?.size ?? null),
    ).toEqual([]);

    const check = await runCheck({ root });
    expect(check.differences).toEqual([]);
    expect(check.ok).toBe(true);
    expect(await scratchDbExists(process.env.DATABASE_URL!)).toBe(false);

    const second = await runBackup({ root, log });
    expect(second.downloaded).toBe(0);
    expect(second.day).toBe(first.day);
  }, 600_000);
});
