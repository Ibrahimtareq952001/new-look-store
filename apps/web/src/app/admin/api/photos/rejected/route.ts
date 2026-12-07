/**
 * GET /admin/api/photos/rejected?key=rejected/….webp: the styled copy the colour check rejected,
 * for StateBadImage's "بعد المعالجة" photo (Task 9b). It lives in the private originals bucket, so
 * it is never a public URL: this route reads it with the server's own S3 credentials.
 * proxy.ts lets /admin/api/* through without a login redirect, so this route checks the session
 * itself (under /admin, because the session cookie's path is /admin).
 *
 *   401 no session · 404 any key that is not the rejected copy of a live product photo · 200 the WebP
 *   · 500 any other storage error
 *
 * Every answer is `private, no-store`: the copy is overwritten in place by a later rejection, and a
 * shared cache must never keep it.
 */
import { GetObjectCommand, NoSuchKey } from '@aws-sdk/client-s3';
import { NextResponse, type NextRequest } from 'next/server';
import { isRejectedKey } from '@newlook/db/ai';
import { getCurrentUser } from '@/lib/auth/current';
import { getDb, getS3 } from '@/lib/server/clients';

const NOT_STORED = { 'Cache-Control': 'private, no-store' };
/** The worker's only shape (apps/worker, handlers.ts): checked before the database is asked. */
const REJECTED = /^rejected\/[0-9a-f-]{36}\.webp$/;

const answer = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: NOT_STORED });

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return answer(401, 'session');
  const key = req.nextUrl.searchParams.get('key') ?? '';
  if (!REJECTED.test(key) || !(await isRejectedKey(getDb(), key))) return answer(404, 'photo');

  const { s3, cfg } = getS3();
  let bytes: Uint8Array;
  try {
    const out = await s3.send(new GetObjectCommand({ Bucket: cfg.originalsBucket, Key: key }));
    bytes = await out.Body!.transformToByteArray();
  } catch (e) {
    if (e instanceof NoSuchKey) return answer(404, 'photo');
    // Never the message, key or URL: only the error's name.
    console.error('rejected photo: storage error', e instanceof Error ? e.name : 'unknown');
    return answer(500, 'storage');
  }
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      ...NOT_STORED,
      'Content-Type': 'image/webp',
      'Content-Length': String(bytes.byteLength),
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
