import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHeartbeat } from './heartbeat';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hb-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('startHeartbeat', () => {
  it('writes the file within 100 ms while alive', async () => {
    const path = join(dir, 'alive');
    const hb = startHeartbeat({ path, everyMs: 20, isAlive: () => true });
    await sleep(100);
    hb.stop();
    expect(existsSync(path)).toBe(true);
  });

  it('never writes while not alive', async () => {
    const path = join(dir, 'alive');
    const hb = startHeartbeat({ path, everyMs: 20, isAlive: () => false });
    await sleep(100);
    hb.stop();
    expect(existsSync(path)).toBe(false);
  });

  it('refreshes the file on every tick, then stops after stop()', async () => {
    const path = join(dir, 'alive');
    const hb = startHeartbeat({ path, everyMs: 20, isAlive: () => true });
    await sleep(30);
    const first = statSync(path).mtimeMs;
    await sleep(100);
    const second = statSync(path).mtimeMs;
    expect(second).toBeGreaterThan(first); // the interval fires, not just the first beat
    hb.stop();
    const before = statSync(path).mtimeMs;
    await sleep(100);
    expect(statSync(path).mtimeMs).toBe(before);
  });
});
