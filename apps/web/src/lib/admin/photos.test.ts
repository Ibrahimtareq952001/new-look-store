import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { users, uploads } from '@newlook/db';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';
import { cleanPhoto, sniffImage, storePhoto } from './photos';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name: string) => readFile(path.join(dir, name));
const head = async (name: string) => new Uint8Array((await fixture(name)).subarray(0, 32));

test('magic bytes decide the type, not the name', async () => {
  expect(sniffImage(await head('rotated-gps.jpg'))).toBe('jpeg');
  expect(sniffImage(await head('transparent.png'))).toBe('png');
  expect(sniffImage(await head('not-an-image.jpg'))).toBeNull();
  const webp = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#1F2A44' } })
    .webp()
    .toBuffer();
  expect(sniffImage(new Uint8Array(webp.subarray(0, 32)))).toBe('webp');
  expect(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]))).toBeNull(); // a WAV
  expect(sniffImage(new Uint8Array([0xff, 0xd8]))).toBeNull(); // too short to tell
});

test('the public copy is upright, at most 2000px, with no metadata, and keeps its colours', async () => {
  const input = await fixture('rotated-gps.jpg'); // 400×300 stored, orientation 6 → shows 300×400
  const out = await cleanPhoto(input);
  const meta = await sharp(out.data).metadata();
  expect([meta.format, out.width, out.height]).toEqual(['webp', 300, 400]);
  expect(meta.exif).toBeUndefined();
  expect(meta.orientation).toBeUndefined();
  expect(meta.icc).toBeUndefined();
  const before = await sharp(input).rotate().resize(1, 1).raw().toBuffer();
  const after = await sharp(out.data).resize(1, 1).raw().toBuffer();
  for (let i = 0; i < 3; i++) expect(Math.abs(before[i]! - after[i]!)).toBeLessThanOrEqual(3);
  // Turned the right way: the stored top-left (red) is now the top right.
  const corner = await sharp(out.data)
    .extract({ left: 260, top: 20, width: 20, height: 20 })
    .resize(1, 1)
    .raw()
    .toBuffer();
  expect(corner[0]).toBeGreaterThan(150);
  expect(corner[2]).toBeLessThan(80);
});

test('a big photo is shrunk to fit 2000px; a small one is never enlarged; transparency survives', async () => {
  const big = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#D9C9A8' } })
    .jpeg()
    .toBuffer();
  expect(await cleanPhoto(big)).toMatchObject({ width: 2000, height: 1500 });
  const png = await cleanPhoto(await fixture('transparent.png'));
  expect([png.width, png.height]).toEqual([64, 64]);
  expect((await sharp(png.data).metadata()).hasAlpha).toBe(true);
});

describe('storePhoto (real SeaweedFS and Postgres)', () => {
  let t: TestDb;
  let userId: string;
  const cfg = s3ConfigFromEnv();
  const s3 = createS3Client(cfg);

  beforeAll(async () => {
    t = await createTestDb();
    const [u] = await t.db
      .insert(users)
      .values({ username: 'photo-test', name: 'صور', role: 'EDITOR', passwordHash: 'x' })
      .returning();
    userId = u!.id;
  });
  afterAll(async () => {
    s3.destroy();
    await t.close();
  });

  test('the original is kept byte for byte; the public copy is a cached WebP; the upload is recorded', async () => {
    const original = await fixture('rotated-gps.jpg');
    const row = await storePhoto(s3, cfg, t.db, userId, original, 'jpeg');

    expect(row.originalKey).toMatch(/^\d{4}\/\d{2}\/[0-9a-f-]{36}\.jpg$/);
    expect(row.publicKey).toMatch(/^products\/[0-9a-f-]{36}\.webp$/);
    expect([row.width, row.height]).toEqual([300, 400]);

    const stored = await s3.send(new GetObjectCommand({ Bucket: cfg.originalsBucket, Key: row.originalKey }));
    expect(Buffer.from(await stored.Body!.transformToByteArray()).equals(original)).toBe(true);

    const pub = await s3.send(new HeadObjectCommand({ Bucket: cfg.publicBucket, Key: row.publicKey }));
    expect(pub.ContentType).toBe('image/webp');
    expect(pub.CacheControl).toBe('public, max-age=31536000, immutable');

    const [saved] = await t.db.select().from(uploads).where(eq(uploads.id, row.id));
    expect(saved).toMatchObject({ userId, originalKey: row.originalKey, publicKey: row.publicKey });
  });
});
