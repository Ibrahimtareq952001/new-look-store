import { Redis } from 'ioredis';
import { hashPassword } from '@newlook/core';
import { createDb, runMigrations } from '@newlook/db';
import { seed } from '@newlook/db/seed';
import { seedDemo } from '@newlook/db/demo';
import { refuseUnlessDevDatabase } from '@newlook/db/guard';

export const E2E_USER = { username: 'e2e-owner', password: 'e2e-pass-123' };

export default async function globalSetup() {
  // It creates a known e2e owner and resets the WhatsApp number: never outside this machine.
  refuseUnlessDevDatabase(process.env.DATABASE_URL, process.env);
  const { db, pool } = createDb();
  await runMigrations(db);
  await seed(db, {
    whatsappNumber: '201000000000',
    ownerUsername: E2E_USER.username,
    ownerPassword: E2E_USER.password,
    hashPassword,
  });
  // Demo products for the site specs: 8 listed + 22 plain ones, so paging has 30 (Task 7).
  // Photos are not uploaded; the specs check links and text, not pixels.
  await seedDemo(db, 22);
  await pool.end();
  // Start every run with no login lockouts.
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:16379');
  const keys = await redis.keys('login-fail:*');
  if (keys.length) await redis.del(...keys);
  redis.disconnect();
}
