import { existsSync, writeFileSync } from 'node:fs';
import { Redis } from 'ioredis';
import { hashPassword } from '@newlook/core';
import { like } from 'drizzle-orm';
import { createDb, products, runMigrations, sizeSystems, users } from '@newlook/db';
import { seed } from '@newlook/db/seed';
import { seedDemo } from '@newlook/db/demo';
import { refuseMainDataForE2e, refuseUnlessDevDatabase } from '@newlook/db/guard';
import { BUILD_ID_PATH, USED_MARKER_PATH } from './build-freshness';
import { ensureE2eStores } from './e2e-env';

export const E2E_USER = { username: 'e2e-owner', password: 'e2e-pass-123' };
/** An account that adds and edits, like Abdelrahman's (P5). */
export const E2E_EDITOR = { username: 'e2e-editor', password: 'e2e-editor-pass-1', name: 'عبدالرحمن' };

export default async function globalSetup() {
  // From here on this build is used: the server writes pages to disk (ADR 0005) and the specs
  // change the data, so the next local run must start from a fresh build (NLK-97).
  if (existsSync(BUILD_ID_PATH)) writeFileSync(USED_MARKER_PATH, new Date().toISOString());
  await prepareData();
}

/** The e2e data; also what `e2e:prepare` runs, which must not mark the build as used. */
export async function prepareData() {
  // It creates a known e2e owner and resets the WhatsApp number: never outside this machine.
  refuseUnlessDevDatabase(process.env.DATABASE_URL, process.env);
  // Only newlook_e2e, its buckets and Redis database 1, never the shop's dev data (NLK-96).
  refuseMainDataForE2e(process.env);
  await ensureE2eStores();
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
  // What the add/edit specs typed ("تجربة" in every name), left by a run that was cut off. Cleared
  // here and in global-teardown.ts, never per spec: admin-add and admin-edit run side by side, and
  // one spec's afterAll deleted the other's products mid-test (Task 7).
  await db.delete(products).where(like(products.nameAr, '%تجربة%'));
  await db.delete(sizeSystems).where(like(sizeSystems.nameAr, '%تجربة%'));
  const editorHash = await hashPassword(E2E_EDITOR.password);
  await db
    .insert(users)
    .values({
      username: E2E_EDITOR.username,
      name: E2E_EDITOR.name,
      role: 'EDITOR',
      passwordHash: editorHash,
    })
    .onConflictDoUpdate({ target: users.username, set: { passwordHash: editorHash, closedAt: null } });
  await pool.end();
  // Start every run with no login lockouts and no upload limits (Redis database 1 locally).
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:16379');
  const keys = [...(await redis.keys('login-fail:*')), ...(await redis.keys('upload-rate:*'))];
  if (keys.length) await redis.del(...keys);
  redis.disconnect();
}
