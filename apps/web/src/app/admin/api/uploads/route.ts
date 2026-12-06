/**
 * POST /admin/api/uploads: one photo from the admin (multipart field "photo").
 * proxy.ts lets /admin/api/* through without a login redirect, so this route checks the origin
 * and the session itself (under /admin, because the session cookie's path is /admin).
 *
 *   401 no session · 403 another origin · 413 over 15 MB · 415 not a JPEG/PNG/WebP/HEIC we can read
 *   429 over 60 uploads in 10 minutes · 200 { id, previewUrl, width, height }
 *
 * After storing, the photo is queued for styling (P6). That never changes the answer: with the
 * queue down the upload is still 200, and the photo simply stays as it is.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth/current';
import { reserveInWindow } from '@/lib/auth/rate-limit';
import { queueStyling } from '@/lib/admin/ai';
import { sniffImage, storePhoto, UnreadablePhotoError } from '@/lib/admin/photos';
import { getDb, getRedis, getS3 } from '@/lib/server/clients';
import { mediaUrl, siteUrl } from '@/lib/site/media';

const MB = 1024 * 1024;
const MAX_PHOTO_BYTES = 15 * MB;
/** The photo plus the multipart wrapping around it. */
const MAX_BODY_BYTES = MAX_PHOTO_BYTES + 64 * 1024;
const UPLOADS_PER_WINDOW = 60;
const WINDOW_SEC = 10 * 60;

const answer = (status: number, error: string, headers?: HeadersInit) =>
  NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

/** Only the site itself may post here (the admin page's fetch always sends Origin). */
function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(/:$/, '');
  return origin === new URL(siteUrl()).origin || (host !== null && origin === `${proto}://${host}`);
}

/** The body, or null as soon as it passes `limit` bytes (a missing or wrong Content-Length can't get past). */
async function readCapped(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Buffer | null> {
  if (!body) return Buffer.alloc(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return answer(403, 'origin');
  const user = await getCurrentUser();
  if (!user) return answer(401, 'session');

  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return answer(413, 'size');

  const slot = await reserveInWindow(getRedis(), `upload-rate:${user.id}`, UPLOADS_PER_WINDOW, WINDOW_SEC);
  if (!slot.allowed) return answer(429, 'rate', { 'Retry-After': String(slot.retryAfterSec ?? WINDOW_SEC) });

  const body = await readCapped(req.body, MAX_BODY_BYTES);
  if (!body) return answer(413, 'size');

  let photo: FormDataEntryValue | null;
  try {
    const form = await new Response(new Uint8Array(body), {
      headers: { 'content-type': req.headers.get('content-type') ?? '' },
    }).formData();
    photo = form.get('photo');
  } catch {
    return answer(400, 'form');
  }
  if (!(photo instanceof Blob)) return answer(400, 'form');
  if (photo.size > MAX_PHOTO_BYTES) return answer(413, 'size');

  const bytes = Buffer.from(await photo.arrayBuffer());
  const kind = sniffImage(new Uint8Array(bytes.subarray(0, 32)));
  if (!kind) return answer(415, 'type');

  const { s3, cfg } = getS3();
  let row;
  try {
    row = await storePhoto(s3, cfg, getDb(), user.id, bytes, kind);
  } catch (e) {
    // The right first bytes but a broken image (a cut-short HEIC or JPEG): "not a photo we can use".
    if (e instanceof UnreadablePhotoError) return answer(415, 'type');
    throw e;
  }
  // Before answering: a save right after this answer copies the photo's PENDING onto the product.
  await queueStyling(getDb(), row.id);
  return NextResponse.json(
    { id: row.id, previewUrl: mediaUrl(row.publicKey), width: row.width, height: row.height },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
