/**
 * The upload route when the job queue is down (Review Focus 1). One Redis serves the upload
 * limit and the queue, so the limit is stubbed here and only the queue's connection is dead.
 */
import { readFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { NextRequest } from 'next/server';
import { uploads, users } from '@newlook/db';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';
import { siteUrl } from '@/lib/site/media';

vi.mock('server-only', () => ({}));

const h = vi.hoisted(() => ({
  db: undefined as unknown,
  user: undefined as { id: string; role: 'EDITOR' } | undefined,
  // Nothing listens on port 1: every queue command fails.
  deadRedis: undefined as unknown,
}));

vi.mock('@/lib/auth/current', () => ({ getCurrentUser: async () => h.user ?? null }));
// The real queueStyling and enqueue, watched: the route must try to queue the photo.
vi.mock('@/lib/admin/ai', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/admin/ai')>();
  return { ...real, queueStyling: vi.fn(real.queueStyling) };
});
vi.mock('@/lib/auth/rate-limit', () => ({ reserveInWindow: async () => ({ allowed: true }) }));
vi.mock('@/lib/server/clients', () => {
  const cfg = s3ConfigFromEnv();
  const s3 = createS3Client(cfg);
  return {
    getDb: () => h.db,
    getRedis: () => h.deadRedis,
    getS3: () => ({ s3, cfg }),
  };
});

let t: TestDb;

beforeAll(async () => {
  t = await createTestDb();
  h.db = t.db;
  h.deadRedis = new Redis('redis://127.0.0.1:1', { maxRetriesPerRequest: 2 }).on('error', () => undefined);
  const [u] = await t.db
    .insert(users)
    .values({ username: 'abdelrahman', name: 'عبدالرحمن', role: 'EDITOR', passwordHash: 'x' })
    .returning({ id: users.id });
  h.user = { id: u!.id, role: 'EDITOR' };
});
afterAll(async () => {
  (h.deadRedis as Redis).disconnect();
  await t.close();
});

test('an upload answers 200 even when the queue is down, and its photo is not left waiting', async () => {
  const { POST } = await import('./route');
  const { queueStyling } = await import('@/lib/admin/ai');
  const photo = await readFile(new URL('../../../../lib/admin/fixtures/rotated-gps.jpg', import.meta.url));
  const form = new FormData();
  form.set('photo', new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }), 'shirt.jpg');
  const req = new NextRequest(`${siteUrl()}/admin/api/uploads`, {
    method: 'POST',
    headers: { origin: new URL(siteUrl()).origin },
    body: form,
  });

  const started = Date.now();
  const res = await POST(req);
  expect(Date.now() - started).toBeLessThan(5_000);

  expect(res.status).toBe(200);
  const body = (await res.json()) as { id: string; previewUrl: string; width: number; height: number };
  // The same answer as in P5.
  expect(Object.keys(body).sort()).toEqual(['height', 'id', 'previewUrl', 'width']);
  expect(body).toMatchObject({ width: 300, height: 400 });
  expect(queueStyling).toHaveBeenCalledWith(t.db, body.id);
  await expect(vi.mocked(queueStyling).mock.results[0]!.value).resolves.toBe(false);
  const [row] = await t.db.select().from(uploads).where(eq(uploads.id, body.id));
  expect(row!.styleStatus).toBe('NONE');
});
