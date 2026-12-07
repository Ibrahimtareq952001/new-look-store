/**
 * The e2e's Redis, in one place (NLK-96): database 1 locally, never the shop's database 0. Every
 * open goes through withE2eRedis, which refuses the shop's stores before it connects.
 */
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { users } from '@newlook/db';
import { refuseMainDataForE2e } from '@newlook/db/guard';
import { withDb } from './db';

/** Opens process.env.REDIS_URL after the guard, runs `fn`, and always disconnects. */
export async function withE2eRedis<T>(fn: (r: Redis) => Promise<T>): Promise<T> {
  refuseMainDataForE2e(process.env);
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:16379', { maxRetriesPerRequest: 3 });
  try {
    return await fn(redis);
  } finally {
    redis.disconnect();
  }
}

/** Deletes the keys that match `pattern` with SCAN + DEL (never KEYS, FLUSHDB or FLUSHALL). */
export async function deleteMatching(redis: Redis, pattern: string): Promise<number> {
  let cursor = '0';
  let deleted = 0;
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 500);
    cursor = next;
    if (keys.length) deleted += await redis.del(...keys);
  } while (cursor !== '0');
  return deleted;
}

/** How many uploads this account has made in the current upload window (api/uploads). */
export async function uploadsInWindow(username: string): Promise<number> {
  const [user] = await withDb((db) =>
    db.select({ id: users.id }).from(users).where(eq(users.username, username)),
  );
  if (!user) throw new Error(`no account ${username}`);
  return withE2eRedis(async (r) => Number(await r.get(`upload-rate:${user.id}`)) || 0);
}
