import { writeFileSync } from 'node:fs';
import { WORKER_ALIVE_TTL_MS, WORKER_BEAT_MS, workerAliveKey } from '@newlook/core/ai';
import type { Redis } from 'ioredis';

/** How often the worker beats: core's WORKER_BEAT_MS, the compose healthcheck's numbers. */
export const HEARTBEAT_EVERY_MS = WORKER_BEAT_MS;

/** A beat that also tells someone else (redisHeartbeat). Never throws: failures are its own to log. */
type Hooks = { onBeat?: () => Promise<void>; onStop?: () => Promise<void> };

/**
 * Writes the time to a file every `everyMs` while `isAlive()`, so the compose healthcheck can
 * tell a worker that is running from one that hung (it reads the file's age), and runs `onBeat`
 * on the same beat (the Redis key the web reads). stop() ends the beats, waits for one still on
 * its way, then runs `onStop`.
 */
export function startHeartbeat(opts: { path?: string; everyMs?: number; isAlive: () => boolean } & Hooks): {
  stop(): Promise<void>;
  first: Promise<void>;
} {
  const path = opts.path ?? '/tmp/worker-alive';
  let inFlight: Promise<void> | undefined;
  const beat = () => {
    if (!opts.isAlive()) return;
    try {
      writeFileSync(path, new Date().toISOString());
    } catch {
      // A failed write only lets the healthcheck go stale, which is the right signal.
    }
    inFlight = opts.onBeat?.();
  };
  beat();
  const first = inFlight ?? Promise.resolve();
  const timer = setInterval(beat, opts.everyMs ?? HEARTBEAT_EVERY_MS);
  timer.unref();
  return {
    /** The first beat, landed (or failed and logged): the worker says it is ready after it. */
    first,
    stop: async () => {
      clearInterval(timer);
      await inFlight; // a beat still on its way must not land after the delete
      await opts.onStop?.();
    },
  };
}

/** `p`, or a rejection after `ms`: a Redis that never answers can't hold a beat or a shutdown. */
function bounded<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/**
 * The heartbeat the web can read (decision 2026-12-07; the file lives in the worker's container):
 * every beat sets `<prefix>:worker-alive` with a 90 s TTL, and stop() deletes it, so a clean
 * shutdown reads as "down" at once and a dead worker's key is gone 90 s after its last beat. A Redis
 * error or silence is logged, never thrown, and never holds the worker up longer than `timeoutMs`.
 */
export function redisHeartbeat(
  redis: Redis,
  prefix: string | undefined,
  opts: { timeoutMs?: number; log?: (message: string) => void } = {},
): Required<Hooks> {
  const key = workerAliveKey(prefix);
  const timeoutMs = opts.timeoutMs ?? 2_000;
  const log = opts.log ?? ((m: string) => console.error(m));
  const run = async (what: string, call: () => Promise<unknown>) => {
    try {
      await bounded(call(), timeoutMs);
    } catch (e) {
      log(`worker: heartbeat ${what} failed: ${e instanceof Error ? e.message : 'error'}`);
    }
  };
  return {
    onBeat: () => run('set', () => redis.set(key, new Date().toISOString(), 'PX', WORKER_ALIVE_TTL_MS)),
    onStop: () => run('delete', () => redis.del(key)),
  };
}
