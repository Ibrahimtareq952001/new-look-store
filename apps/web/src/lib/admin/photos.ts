/**
 * Photos from the family's phones (P5). The original is stored exactly as received, in the
 * private bucket. The site gets a cleaned copy: turned upright, with no EXIF/GPS/ICC (a photo's
 * location would show where it was taken), at most 2000px, WebP. Nothing else touches the
 * pixels, so the colours stay true (P6 brings the real processing).
 */
import { randomUUID } from 'node:crypto';
import { PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { uploads, type Db } from '@newlook/db';
import type { S3Config } from '@newlook/db/s3';

export type PhotoKind = 'jpeg' | 'png' | 'webp';

const MIME: Record<PhotoKind, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const EXT: Record<PhotoKind, string> = { jpeg: 'jpg', png: 'png', webp: 'webp' };

/** The largest side of the public copy. */
export const MAX_SIDE = 2000;

/** The type from the first bytes only; the file name and the browser's type are ignored. */
export function sniffImage(head: Uint8Array): PhotoKind | null {
  const at = (offset: number, bytes: number[]) => bytes.every((b, i) => head[offset + i] === b);
  if (head.length >= 3 && at(0, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (head.length >= 8 && at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (head.length >= 12 && at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'webp';
  return null;
}

/** Upright, at most 2000px, WebP, no metadata (sharp drops it unless asked to keep it). */
export async function cleanPhoto(input: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(input)
    .rotate()
    .resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export type UploadRow = typeof uploads.$inferSelect;

/**
 * Store both copies, then record the upload. Keys: `{yyyy}/{mm}/{uuid}.{ext}` in the originals
 * bucket, `products/{uuid}.webp` in the public bucket.
 */
export async function storePhoto(
  s3: S3Client,
  cfg: S3Config,
  db: Db,
  userId: string,
  original: Buffer,
  kind: PhotoKind,
): Promise<UploadRow> {
  const clean = await cleanPhoto(original);
  const id = randomUUID();
  const now = new Date();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const originalKey = `${now.getUTCFullYear()}/${month}/${id}.${EXT[kind]}`;
  const publicKey = `products/${id}.webp`;
  await s3.send(
    new PutObjectCommand({
      Bucket: cfg.originalsBucket,
      Key: originalKey,
      Body: original,
      ContentType: MIME[kind],
    }),
  );
  await s3.send(
    new PutObjectCommand({
      Bucket: cfg.publicBucket,
      Key: publicKey,
      Body: clean.data,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );
  const [row] = await db
    .insert(uploads)
    .values({ id, userId, originalKey, publicKey, width: clean.width, height: clean.height })
    .returning();
  return row!;
}
