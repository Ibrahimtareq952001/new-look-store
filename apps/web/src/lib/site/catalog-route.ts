/**
 * Filtered catalog pages render as whole HTML, without JavaScript (Task 7 rule): the proxy
 * puts the canonical query string into the path, /collection/work/__q/<base64url>, and the
 * page reads it from params. A query read from searchParams would have to stream inside
 * Suspense, and streamed content only shows once a script swaps it in.
 */
import { catalogHref, occasionFromSlug, parseCatalogQuery } from '@newlook/core/catalog';

export const QUERY_SEGMENT = '__q';

export function encodeQuery(search: string): string {
  return Buffer.from(search, 'utf8').toString('base64url');
}

export function decodeQuery(segment: string): string {
  return Buffer.from(segment, 'base64url').toString('utf8');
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
