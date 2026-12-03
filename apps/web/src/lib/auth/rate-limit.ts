/** Fixed-window login limit in Redis: MAX_FAILURES failures per key per WINDOW_SEC. */
import type { Redis } from 'ioredis';

export const MAX_FAILURES = 10;
export const WINDOW_SEC = 15 * 60;

const k = (key: string) => `login-fail:${key}`;

export async function checkLoginAllowed(
  redis: Redis,
  key: string,
): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const count = Number((await redis.get(k(key))) ?? 0);
  if (count < MAX_FAILURES) return { allowed: true };
  const ttl = await redis.ttl(k(key));
  return { allowed: false, retryAfterSec: ttl > 0 ? ttl : WINDOW_SEC };
}

export async function recordFailure(redis: Redis, key: string): Promise<void> {
  const n = await redis.incr(k(key));
  if (n === 1) await redis.expire(k(key), WINDOW_SEC);
}

export async function clearFailures(redis: Redis, key: string): Promise<void> {
  await redis.del(k(key));
}
