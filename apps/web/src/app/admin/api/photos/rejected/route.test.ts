/**
 * GET /admin/api/photos/rejected?key=…: the styled copy the colour check rejected, for
 * StateBadImage's "بعد المعالجة" photo (Task 9b). It lives in the private originals bucket.
 */
import { randomUUID } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { NUMBERS, validateProductForm } from '@newlook/core';
import { productImages, uploads, users } from '@newlook/db';
import { createProduct } from '@newlook/db/admin';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { seed } from '@newlook/db/seed';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';

vi.mock('server-only', () => ({}));

const h = vi.hoisted(() => ({
  db: undefined as unknown,
  user: null as { id: string; role: 'EDITOR' } | null,
  /** The client the mocked getS3 hands the route: a test spies on its `send`. */
  s3: undefined as undefined | { send: (...a: never[]) => unknown },
}));
vi.mock('@/lib/auth/current', () => ({ getCurrentUser: async () => h.user }));
vi.mock('@/lib/server/clients', async () => {
  const { createS3Client, s3ConfigFromEnv } = await import('@newlook/db/s3');
  const cfg = s3ConfigFromEnv();
  const s3 = createS3Client(cfg);
  h.s3 = s3;
  return { getDb: () => h.db, getS3: () => ({ s3, cfg }) };
});

const cfg = s3ConfigFromEnv();
const s3 = createS3Client(cfg);

let t: TestDb;
let me: { id: string; role: 'EDITOR' };
/** A live photo whose colour moved, with its rejected copy stored (never deleted: originals stay). */
let photo: { id: string; rejectedKey: string; originalKey: string; processedKey: string };
let bytes: Buffer;

beforeAll(async () => {
  t = await createTestDb();
  h.db = t.db;
  await seed(t.db, {
    whatsappNumber: '201000000000',
    ownerUsername: 'owner',
    ownerPassword: 'not-a-real-password',
    hashPassword: async (p) => `hashed:${p}`,
  });
  const [u] = await t.db
    .insert(users)
    .values({ username: 'abdelrahman', name: 'عبدالرحمن', role: 'EDITOR', passwordHash: 'x' })
    .returning({ id: users.id });
  me = { id: u!.id, role: 'EDITOR' };

  const uploadId = randomUUID();
  const rejectedKey = `rejected/${uploadId}.webp`;
  await t.db.insert(uploads).values({
    id: uploadId,
    userId: me.id,
    originalKey: `2026/12/${uploadId}.jpg`,
    publicKey: `products/${uploadId}.webp`,
    width: 300,
    height: 400,
    styleStatus: 'COLOR_CHANGED',
    rejectedKey,
  });
  const form = validateProductForm(
    {
      nameAr: 'قميص تجربة',
      descriptionAr: '',
      materialAr: '',
      nameEn: '',
      descriptionEn: '',
      materialEn: '',
      typeKey: 'shirt',
      occasions: ['WORK'],
      colour: { nameAr: 'أبيض', nameEn: '', hex: '#F4F2EC' },
      uploadIds: [uploadId],
      system: { key: NUMBERS.key, values: [...NUMBERS.values] },
      rangeFrom: '38',
      rangeTo: '46',
      available: ['40'],
      price: '',
      isNew: true,
    },
    'hidden',
  );
  if (!form.ok) throw new Error(JSON.stringify(form.errors));
  await createProduct(t.db, me, form.value, 'hidden');
  const [img] = await t.db.select().from(productImages).where(eq(productImages.uploadId, uploadId));
  photo = {
    id: img!.id,
    rejectedKey: img!.rejectedKey!,
    originalKey: img!.originalKey,
    processedKey: img!.processedKey!,
  };
  bytes = await sharp({ create: { width: 40, height: 50, channels: 3, background: '#ECEBE8' } })
    .webp()
    .toBuffer();
  await s3.send(
    new PutObjectCommand({
      Bucket: cfg.originalsBucket,
      Key: rejectedKey,
      Body: bytes,
      ContentType: 'image/webp',
    }),
  );
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => {
  h.user = me;
});

async function get(key: string | null) {
  const { GET } = await import('./route');
  const url = new URL('http://localhost:3000/admin/api/photos/rejected');
  if (key !== null) url.searchParams.set('key', key);
  const res = await GET(new NextRequest(url));
  return {
    status: res.status,
    cache: res.headers.get('cache-control'),
    type: res.headers.get('content-type'),
    body: Buffer.from(await res.arrayBuffer()),
  };
}

test('without a session: 401, not stored', async () => {
  h.user = null;
  expect(await get(photo.rejectedKey)).toMatchObject({ status: 401, cache: 'private, no-store' });
});

test('a real rejected key: 200, the webp bytes, private and not stored', async () => {
  const res = await get(photo.rejectedKey);
  expect(res).toMatchObject({ status: 200, cache: 'private, no-store', type: 'image/webp' });
  expect(res.body.equals(bytes)).toBe(true);
});

test('any other key is a 404: unknown, malformed, the photo’s own original or clean copy', async () => {
  for (const key of [
    null,
    '',
    `rejected/${randomUUID()}.webp`,
    photo.originalKey, // in the same private bucket: never served by this route
    photo.processedKey,
    `rejected/../${photo.originalKey}`,
  ]) {
    const res = await get(key);
    expect([res.status, res.cache], String(key)).toEqual([404, 'private, no-store']);
  }
});

test('a deleted photo’s rejected copy is a 404', async () => {
  await t.db.update(productImages).set({ deletedAt: new Date() }).where(eq(productImages.id, photo.id));
  try {
    expect((await get(photo.rejectedKey)).status).toBe(404);
  } finally {
    await t.db.update(productImages).set({ deletedAt: null }).where(eq(productImages.id, photo.id));
  }
});

test('a storage error other than a missing key is a 500 that is still private and not stored', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  await get(photo.rejectedKey); // loads the route, so the mocked client exists
  const send = vi.spyOn(h.s3 as { send: (c: unknown) => Promise<unknown> }, 'send').mockImplementation(async (c) => {
    if (c instanceof GetObjectCommand) throw Object.assign(new Error('boom'), { name: 'InternalError' });
    return {};
  });
  try {
    const res = await get(photo.rejectedKey);
    expect(res.status).toBe(500);
    expect(res.cache).toBe('private, no-store');
    expect(JSON.parse(res.body.toString())).toEqual({ error: 'storage' });
    expect(error).toHaveBeenCalledWith('rejected photo: storage error', 'InternalError');
  } finally {
    send.mockRestore();
    error.mockRestore();
  }
});
