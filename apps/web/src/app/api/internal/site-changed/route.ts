/**
 * POST /api/internal/site-changed { code }: the worker (apps/worker) says a listed product's photo
 * changed. Not under /admin and not behind a session: the bearer INTERNAL_TOKEN is the only key.
 * proxy.ts never sees /api/* (its matcher), so this route checks the token itself.
 *
 *   503 production without a real INTERNAL_TOKEN · 401 wrong or missing token · 400 no code · 200
 *
 * Like an admin save: the products tag expires at once, then the server visits the product's page
 * and the lists (ADR 0005, decision 2026-12-04). The worker never touches Next's cache itself.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { after, NextResponse, type NextRequest } from 'next/server';
import { formatProductCode, parseProductCode } from '@newlook/core/product-code';
import { TAGS } from '@/lib/site/cache-tags';
import { warmSiteFor } from '@/lib/site/warm-site';

const noStore = { 'Cache-Control': 'no-store' };
const answer = (status: number, body: object) => NextResponse.json(body, { status, headers: noStore });

/** Equal-length digests, so neither the token nor its length leaks through timing. */
const digest = (s: string) => createHash('sha256').update(s).digest();

function tokenMatches(header: string | null, expected: string): boolean {
  const m = /^Bearer (.+)$/.exec(header ?? '');
  return m !== null && timingSafeEqual(digest(m[1]!), digest(expected));
}

/** The product code from the body, written the one way the site's paths use (NL-0007). */
async function codeOf(req: NextRequest): Promise<string | null> {
  try {
    const code = ((await req.json()) as { code?: unknown } | null)?.code;
    const n = typeof code === 'string' ? parseProductCode(code) : null;
    return n === null ? null : formatProductCode(n);
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const expected = process.env.INTERNAL_TOKEN?.trim() ?? '';
  const placeholder = expected === '' || expected.startsWith('change-me');
  if (process.env.NODE_ENV === 'production' && placeholder) return answer(503, { error: 'not_configured' });
  if (expected === '' || !tokenMatches(req.headers.get('authorization'), expected)) {
    return answer(401, { error: 'token' });
  }

  const code = await codeOf(req);
  if (code === null) return answer(400, { error: 'code' });

  // { expire: 0 }: the next visit renders fresh (updateTag is for Server Actions only). The expiry
  // lands in this process's tags manifest, which the ADR 0005 patch also reads.
  revalidateTag(TAGS.products, { expire: 0 });
  after(() => warmSiteFor(code));
  return answer(200, { ok: true });
}
