/**
 * Filtered catalog pages render as whole HTML, without JavaScript (Task 7 rule): the proxy
 * puts the canonical query string into the path, /collection/work/__q/<base64url>, and the
 * page reads it from params. A query read from searchParams would have to stream inside
 * Suspense, and streamed content only shows once a script swaps it in.
 */
import { catalogHref, occasionFromSlug, parseCatalogQuery } from '@newlook/core/catalog';

export const QUERY_SEGMENT = '__q';

/** Each cached page is a file named after its path: keep every segment well under 255 bytes. */
const SEGMENT_MAX = 200;

/**
 * The query as path segments: base64url of the decoded pairs (an Arabic word is 2 bytes a letter,
 * not 6 as %-escapes), cut into pieces of at most SEGMENT_MAX characters.
 */
export function encodeQuery(search: string): string[] {
  const text = JSON.stringify([...new URLSearchParams(search)]);
  const all = Buffer.from(text, 'utf8').toString('base64url');
  const out: string[] = [];
  for (let i = 0; i < all.length; i += SEGMENT_MAX) out.push(all.slice(i, i + SEGMENT_MAX));
  return out;
}

/** Back to a query string. Anything that does not decode is an empty query. */
export function decodeQuery(segments: readonly string[]): string {
  try {
    const pairs: unknown = JSON.parse(Buffer.from(segments.join(''), 'base64url').toString('utf8'));
    if (!Array.isArray(pairs)) return '';
    const ok = pairs.filter(
      (p): p is [string, string] => Array.isArray(p) && typeof p[0] === 'string' && typeof p[1] === 'string',
    );
    return new URLSearchParams(ok).toString();
  } catch {
    return '';
  }
}

export function toParams(search: URLSearchParams): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [key, value] of search) (out[key] ??= []).push(value);
  return out;
}

/** "/en/collection/winter" + any query → the canonical href, its path and its query string. */
export function canonicalCatalog(locale: 'ar' | 'en', pathname: string, search: URLSearchParams) {
  const slug = /\/collection\/([^/]+)/.exec(pathname)?.[1];
  const occasion = slug ? occasionFromSlug(slug) : null;
  const href = catalogHref(locale, parseCatalogQuery(toParams(search), occasion), {});
  const at = href.indexOf('?');
  return at < 0
    ? { href, path: href, search: '' }
    : { href, path: href.slice(0, at), search: href.slice(at + 1) };
}
