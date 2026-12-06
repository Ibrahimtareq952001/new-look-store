/** Marks photos that stayed PENDING too long as FAILED (NLK-94), once at start and then on a timer. */
import type { Db } from '@newlook/db';
import { expireStaleStyling } from '@newlook/db/ai';

const EVERY_MS = 60_000;

export function startStyleExpiry(opts: {
  db: Db;
  /** Injectable so a test does not wait a minute. */
  intervalMs?: number;
  log?: (message: string) => void;
}): { stop: () => void } {
  const log = opts.log ?? ((m: string) => console.log(m));
  let running = false;

  async function sweep(): Promise<void> {
    if (running) return; // a slow run is not stacked on itself
    running = true;
    try {
      const n = await expireStaleStyling(opts.db, new Date());
      if (n.uploads > 0 || n.images > 0)
        log(`worker: ${n.uploads} upload(s) and ${n.images} photo(s) stuck on PENDING marked FAILED`);
    } catch (e) {
      log(`worker: could not expire stale styling: ${e instanceof Error ? e.message : 'error'}`);
    } finally {
      running = false;
    }
  }

  void sweep();
  const timer = setInterval(() => void sweep(), opts.intervalMs ?? EVERY_MS);
  return { stop: () => clearInterval(timer) };
}
