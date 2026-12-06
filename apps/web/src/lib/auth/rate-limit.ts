/**
 * Login limit in Redis: MAX_FAILURES attempts per key per WINDOW_SEC.
 * Each attempt is reserved atomically BEFORE the password is checked, so parallel
 * requests cannot all slip past the check (review finding 1). A successful login
 * clears the key, so only failures count in practice.
 */
import type { Redis } from 'ioredis';

export const MAX_FAILURES = 10;
export const WINDOW_SEC = 15 * 60;

const k = (key: string) => `login-fail:${key}`;

// INCR and the first EXPIRE in one step: a crash can never leave a key without a TTL.
const RESERVE = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end
return {n, ttl}`;

export function reserveAttempt(
  redis: Redis,
  key: string,
): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  return reserveInWindow(redis, k(key), MAX_FAILURES, WINDOW_SEC);
}

/** The same atomic reservation for any limit: `max` uses of `key` per `windowSec` (P5 uploads). */
export async function reserveInWindow(
  redis: Redis,
  key: string,
  max: number,
  windowSec: number,
): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const [n, ttl] = (await redis.eval(RESERVE, 1, key, windowSec)) as [number, number];
  return n <= max ? { allowed: true } : { allowed: false, retryAfterSec: ttl };
}

export async function clearFailures(redis: Redis, key: string): Promise<void> {
  await redis.del(k(key));
}
