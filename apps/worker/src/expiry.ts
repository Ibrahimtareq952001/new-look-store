/**
 * The worker's sweep, once at start and then on a timer: every PENDING photo and every QUEUED or
 * RUNNING job that the one rule fails (core's aiItemFailure, decision 2026-12-07: running past its
 * limit, or waiting while the queue has not moved for 10 minutes) is marked FAILED. The web's reads
 * apply the same rule, so what the sweep writes is what the screens already show.
 */
import type { Db } from '@newlook/db';
import { expireStaleJobs, expireStaleStyling } from '@newlook/db/ai';

const EVERY_MS = 60_000;

export function startStyleExpiry(opts: {
  db: Db;
  /** Injectable so a test does not wait a minute. */
  intervalMs?: number;
  /** The clock the rule is judged at; a test fakes it. */
  now?: () => Date;
  log?: (message: string) => void;
}): { stop: () => void } {
  const log = opts.log ?? ((m: string) => console.log(m));
  const now = opts.now ?? (() => new Date());
  let running = false;

  async function sweep(): Promise<void> {
    if (running) return; // a slow run is not stacked on itself
    running = true;
    try {
      const at = now();
      const n = await expireStaleStyling(opts.db, at);
      if (n.uploads > 0 || n.images > 0)
        log(`worker: ${n.uploads} upload(s) and ${n.images} photo(s) stuck on PENDING marked FAILED`);
      const jobs = await expireStaleJobs(opts.db, at);
      if (jobs > 0) log(`worker: ${jobs} AI job(s) past their limit marked FAILED`);
    } catch (e) {
      log(`worker: could not expire stale AI work: ${e instanceof Error ? e.message : 'error'}`);
    } finally {
      running = false;
    }
  }

  void sweep();
  const timer = setInterval(() => void sweep(), opts.intervalMs ?? EVERY_MS);
  return { stop: () => clearInterval(timer) };
}
