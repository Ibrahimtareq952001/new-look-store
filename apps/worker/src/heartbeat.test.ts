import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WORKER_ALIVE_TTL_MS, WORKER_BEAT_MS, workerAliveKey } from '@newlook/core/ai';
import { Redis } from 'ioredis';
import { HEARTBEAT_EVERY_MS, redisHeartbeat, startHeartbeat } from './heartbeat';
import { testRedisUrl } from './test-support';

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

describe('the Redis heartbeat the web reads (decision 2026-12-07)', () => {
  let redis: Redis;
  const prefix = `test-hb-${randomBytes(4).toString('hex')}`;
  const key = workerAliveKey(prefix);
  beforeAll(() => {
    redis = new Redis(testRedisUrl(), { maxRetriesPerRequest: 1 });
  });
  afterAll(async () => {
    await redis.del(key);
    redis.disconnect();
  });

  it('beats every 30 s by default, the same numbers as the compose healthcheck', () => {
    expect(HEARTBEAT_EVERY_MS).toBe(WORKER_BEAT_MS);
  });

  it('sets <prefix>:worker-alive with a 90 s TTL while alive, and refreshes it', async () => {
    const hb = startHeartbeat({
      path: join(dir, 'alive'),
      everyMs: 20,
      isAlive: () => true,
      ...redisHeartbeat(redis, prefix),
    });
    try {
      await sleep(300);
      expect(await redis.exists(key)).toBe(1);
      const ttl = await redis.pttl(key);
      // Set once only, 300 ms would be gone from it: refreshed, it is near 90 s.
      expect(ttl).toBeGreaterThan(WORKER_ALIVE_TTL_MS - 150);
      expect(ttl).toBeLessThanOrEqual(WORKER_ALIVE_TTL_MS);
      expect(existsSync(join(dir, 'alive'))).toBe(true); // the file beat stays
    } finally {
      await hb.stop();
    }
  });

  it('the key is there once `first` resolves, so a worker that says it is ready reads as alive', async () => {
    await redis.del(key);
    // A Redis that takes 100 ms to answer the beat.
    const slow = {
      set: async (...args: Parameters<Redis['set']>) => {
        await sleep(100);
        return redis.set(...args);
      },
      del: (k: string) => redis.del(k),
    } as unknown as Redis;
    const hb = startHeartbeat({
      path: join(dir, 'alive'),
      everyMs: 60_000,
      isAlive: () => true,
      ...redisHeartbeat(slow, prefix),
    });
    await hb.first;
    expect(await redis.exists(key)).toBe(1);
    await hb.stop();
  });

  it('sets no key while not alive', async () => {
    await redis.del(key);
    const hb = startHeartbeat({
      path: join(dir, 'alive'),
      everyMs: 20,
      isAlive: () => false,
      ...redisHeartbeat(redis, prefix),
    });
    await sleep(100);
    await hb.stop();
    expect(await redis.exists(key)).toBe(0);
  });

  it('stop() deletes the key, so a clean shutdown reads as down at once', async () => {
    const hb = startHeartbeat({
      path: join(dir, 'alive'),
      everyMs: 20,
      isAlive: () => true,
      ...redisHeartbeat(redis, prefix),
    });
    await sleep(60);
    expect(await redis.exists(key)).toBe(1);
    await hb.stop();
    expect(await redis.exists(key)).toBe(0);
    await sleep(60);
    expect(await redis.exists(key)).toBe(0); // no beat after stop
  });

  it('a Redis that errors or never answers never throws, and stop() still ends within its bound', async () => {
    const logs: string[] = [];
    const broken = {
      set: () => Promise.reject(new Error('redis down')),
      del: () => new Promise(() => undefined), // never answers
    } as unknown as Redis;
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    try {
      const hb = startHeartbeat({
        path: join(dir, 'alive'),
        everyMs: 20,
        isAlive: () => true,
        ...redisHeartbeat(broken, prefix, { timeoutMs: 100, log: (m) => logs.push(m) }),
      });
      await sleep(100);
      const started = Date.now();
      await hb.stop();
      expect(Date.now() - started).toBeLessThan(1_000);
      expect(logs.some((m) => m.includes('redis down'))).toBe(true);
      expect(existsSync(join(dir, 'alive'))).toBe(true); // the file beat goes on regardless
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
    expect(unhandled).toEqual([]);
  });
});
