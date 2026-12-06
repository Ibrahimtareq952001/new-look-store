/**
 * Photos from the family's phones (P5). The original is stored exactly as received, in the
 * private bucket. The site gets a cleaned copy: turned upright, with no EXIF/GPS/ICC (a photo's
 * location would show where it was taken), at most 2000px, WebP. Nothing else touches the
 * pixels, so the colours stay true (P6 brings the real processing).
 *
 * HEIC/HEIF (iPhones, decision 2026-12-04): the sharp we install reads no HEVC (licensing), so a
 * HEIC is decoded to pixels with libheif (WebAssembly, via heic-decode), which also applies its
 * rotation, then cleaned like any photo. The original is kept as HEIC.
 */
import { randomUUID } from 'node:crypto';
import { PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import decodeHeic from 'heic-decode';
import sharp, { type Sharp } from 'sharp';
import { uploads, type Db } from '@newlook/db';
import type { S3Config } from '@newlook/db/s3';
import { createLimit, imageConcurrency } from './limit';

export type PhotoKind = 'jpeg' | 'png' | 'webp' | 'heic';

const MIME: Record<PhotoKind, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
};
const EXT: Record<PhotoKind, string> = { jpeg: 'jpg', png: 'png', webp: 'webp', heic: 'heic' };

/** HEIF major brands from phones (ISO-BMFF `ftyp` at byte 4). AVIF and videos are not accepted. */
const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1']);

/** The bytes say image, but nothing can read it (cut short, broken). The route answers 415. */
export class UnreadablePhotoError extends Error {
  constructor(cause: unknown) {
    super(`unreadable photo: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'UnreadablePhotoError';
  }
}

/** The largest side of the public copy. */
export const MAX_SIDE = 2000;

/** The type from the first bytes only; the file name and the browser's type are ignored. */
export function sniffImage(head: Uint8Array): PhotoKind | null {
  const at = (offset: number, bytes: number[]) => bytes.every((b, i) => head[offset + i] === b);
  if (head.length >= 3 && at(0, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (head.length >= 8 && at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (head.length >= 12 && at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'webp';
  if (head.length >= 12 && at(4, [0x66, 0x74, 0x79, 0x70])) {
    const brand = String.fromCharCode(...head.subarray(8, 12));
    if (HEIF_BRANDS.has(brand)) return 'heic';
  }
  return null;
}

/** A HEIC's primary image as upright pixels; the alpha channel only when something is see-through. */
async function heicPixels(input: Buffer): Promise<Sharp> {
  const image = await decodeHeic({ buffer: input });
  const rgba = Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  let opaque = true;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== 255) {
      opaque = false;
      break;
    }
  }
  const pixels = sharp(rgba, { raw: { width: image.width, height: image.height, channels: 4 } });
  return opaque ? pixels.removeAlpha() : pixels;
}

/** Upright, at most 2000px, WebP, no metadata (sharp drops it unless asked to keep it). */
export async function cleanPhoto(input: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  try {
    const isHeic = sniffImage(new Uint8Array(input.subarray(0, 32))) === 'heic';
    const source = isHeic ? await heicPixels(input) : sharp(input).rotate();
    const { data, info } = await source
      .resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch (e) {
    throw new UnreadablePhotoError(e);
  }
}

/** At most IMAGE_CONCURRENCY photos (2 by default) convert at once on this server; the rest wait. */
export const conversions = createLimit(imageConcurrency(process.env));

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
  const clean = await conversions.run(() => cleanPhoto(original));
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
