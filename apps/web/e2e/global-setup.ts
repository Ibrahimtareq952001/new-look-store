import { Redis } from 'ioredis';
import { hashPassword } from '@newlook/core';
import { createDb, runMigrations } from '@newlook/db';
import { seed } from '@newlook/db/seed';

export const E2E_USER = { username: 'e2e-owner', password: 'e2e-pass-123' };

export default async function globalSetup() {
  const { db, pool } = createDb();
  await runMigrations(db);
  await seed(db, {
    whatsappNumber: '201000000000',
    ownerUsername: E2E_USER.username,
    ownerPassword: E2E_USER.password,
    hashPassword,
  });
  await pool.end();
  // Start every run with no login lockouts.
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:16379');
  const keys = await redis.keys('login-fail:*');
  if (keys.length) await redis.del(...keys);
  redis.disconnect();
}
