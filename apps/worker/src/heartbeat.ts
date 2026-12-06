import { writeFileSync } from 'node:fs';

/**
 * Writes the time to a file every `everyMs` while `isAlive()`, so the compose healthcheck can
 * tell a worker that is running from one that hung (it reads the file's age).
 */
export function startHeartbeat(opts: { path?: string; everyMs?: number; isAlive: () => boolean }): {
  stop(): void;
} {
  const path = opts.path ?? '/tmp/worker-alive';
  const beat = () => {
    if (!opts.isAlive()) return;
    try {
      writeFileSync(path, new Date().toISOString());
    } catch {
      // A failed write only lets the healthcheck go stale, which is the right signal.
    }
  };
  beat();
  const timer = setInterval(beat, opts.everyMs ?? 30_000);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
