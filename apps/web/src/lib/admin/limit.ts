/**
 * A semaphore: at most `max` jobs run at once, the rest wait in order (first come, first served).
 * Photo conversion uses it so a burst of uploads can't eat the server's memory: a 12 MP HEIC
 * takes ~1 s and ~630 MB while it converts (decision 2026-12-04).
 */
export type Limit = {
  run<T>(job: () => Promise<T>): Promise<T>;
  readonly max: number;
  readonly active: number;
  readonly waiting: number;
  /** The most jobs that ran at the same moment since the last resetPeak(). */
  readonly peak: number;
  resetPeak(): void;
};

export function createLimit(max: number): Limit {
  let active = 0;
  let peak = 0;
  const queue: (() => void)[] = [];

  const take = async () => {
    if (active < max) active += 1;
    // The job that finishes hands its place straight to the next in line, so a newcomer
    // can never jump the queue between a release and a wake-up.
    else await new Promise<void>((resolve) => queue.push(resolve));
    peak = Math.max(peak, active);
  };
  const release = () => {
    const next = queue.shift();
    if (next) next();
    else active -= 1;
  };

  return {
    async run(job) {
      await take();
      try {
        return await job();
      } finally {
        release();
      }
    },
    max,
    get active() {
      return active;
    },
    get waiting() {
      return queue.length;
    },
    get peak() {
      return peak;
    },
    resetPeak() {
      peak = active;
    },
  };
}

/** IMAGE_CONCURRENCY from the environment: 2 when unset, a whole number from 1 to 16. */
export function imageConcurrency(env: Record<string, string | undefined>): number {
  const raw = env.IMAGE_CONCURRENCY?.trim();
  if (!raw) return 2;
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || n < 1 || n > 16) {
    throw new Error(`IMAGE_CONCURRENCY must be a whole number from 1 to 16, got "${raw}"`);
  }
  return n;
}
