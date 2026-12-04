import 'server-only';
import { Redis } from 'ioredis';
import { getDb } from '@newlook/db';

const g = globalThis as unknown as { __newlookRedis?: Redis };

export function getRedis(): Redis {
  g.__newlookRedis ??= new Redis(process.env.REDIS_URL ?? 'redis://localhost:16379', {
    maxRetriesPerRequest: 2,
  });
  return g.__newlookRedis;
}

export { getDb };
