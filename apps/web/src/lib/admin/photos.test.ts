import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { eq, inArray } from 'drizzle-orm';
import { users, uploads } from '@newlook/db';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';
import { cleanPhoto, conversions, sniffImage, storePhoto, UnreadablePhotoError } from './photos';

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

/** An ISO-BMFF header: a box size, "ftyp", then the major brand. */
const ftyp = (brand: string) =>
  new Uint8Array([0, 0, 0, 0x24, ...Buffer.from('ftyp'), ...Buffer.from(brand), 0, 0, 0, 0]);
/** The EXIF GPS IFD pointer tag (0x8825), in either byte order. */
const hasGpsTag = (b: Buffer) =>
  b.includes(Buffer.from([0x88, 0x25])) || b.includes(Buffer.from([0x25, 0x88]));

describe('HEIC/HEIF from iPhones (decision 2026-12-04)', () => {
  test('HEIF brands are known by their first bytes; other ISO files are not photos', async () => {
    for (const brand of ['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1']) {
      expect(sniffImage(ftyp(brand)), brand).toBe('heic');
    }
    expect(sniffImage(await head('rotated-gps.heic'))).toBe('heic');
    expect(sniffImage(ftyp('isom'))).toBeNull(); // an MP4 video
    expect(sniffImage(ftyp('avif'))).toBeNull();
  });

  test('a HEIC becomes an upright WebP with no metadata and its colours', async () => {
    const input = await fixture('rotated-gps.heic');
    expect(hasGpsTag(input)).toBe(true); // the fixture carries GPS (0°N 0°E), so its removal is tested
    const out = await cleanPhoto(input);
    const meta = await sharp(out.data).metadata();
    expect([meta.format, out.width, out.height]).toEqual(['webp', 300, 400]);
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(meta.hasAlpha).toBe(false);
    expect(hasGpsTag(out.data)).toBe(false);
    const corner = await sharp(out.data)
      .extract({ left: 260, top: 20, width: 20, height: 20 })
      .resize(1, 1)
      .raw()
      .toBuffer();
    expect(corner[0]).toBeGreaterThan(150); // red, at the top right: turned the right way
    expect(corner[2]).toBeLessThan(80);
  });

  test('a broken HEIC, or a broken JPEG, is an unreadable photo (a clear 415), never a crash', async () => {
    const unreadable = { name: 'UnreadablePhotoError' };
    await expect(cleanPhoto(await fixture('broken.heic'))).rejects.toMatchObject(unreadable);
    await expect(cleanPhoto(await fixture('broken.heic'))).rejects.toThrow(UnreadablePhotoError);
    const jpegHead = (await fixture('rotated-gps.jpg')).subarray(0, 200);
    await expect(cleanPhoto(Buffer.concat([jpegHead, Buffer.alloc(300)]))).rejects.toMatchObject(unreadable);
  });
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

  test('a HEIC original is kept as HEIC; the site gets a WebP', async () => {
    const original = await fixture('rotated-gps.heic');
    const row = await storePhoto(s3, cfg, t.db, userId, original, 'heic');
    expect(row.originalKey).toMatch(/\.heic$/);
    expect([row.width, row.height]).toEqual([300, 400]);
    const stored = await s3.send(new GetObjectCommand({ Bucket: cfg.originalsBucket, Key: row.originalKey }));
    expect(stored.ContentType).toBe('image/heic');
    expect(Buffer.from(await stored.Body!.transformToByteArray()).equals(original)).toBe(true);
    const pub = await s3.send(new HeadObjectCommand({ Bucket: cfg.publicBucket, Key: row.publicKey }));
    expect(pub.ContentType).toBe('image/webp');
  });

  test('8 uploads at once: at most 2 photos are converted at the same moment, and all 8 arrive', async () => {
    expect(conversions.max).toBe(2); // IMAGE_CONCURRENCY=2 (.env), and 2 when unset
    const original = await fixture('rotated-gps.heic'); // the slowest kind to convert
    conversions.resetPeak();
    const rows = await Promise.all(
      Array.from({ length: 8 }, () => storePhoto(s3, cfg, t.db, userId, original, 'heic')),
    );
    expect(conversions.peak).toBe(2);
    expect([conversions.active, conversions.waiting]).toEqual([0, 0]);
    const saved = await t.db.select().from(uploads).where(inArray(uploads.id, rows.map((r) => r.id)));
    expect(saved).toHaveLength(8);
  });
});
