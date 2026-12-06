/**
 * 1. /admin: optimistic gate (no session cookie → login). The real check is requireUser/requireRole.
 *    /admin/api/* route handlers never come here (see the matcher): they answer 401 themselves, and
 *    a body passing through the proxy is cut at 10 MB. They live under /admin for the cookie's path.
 * 2. The collection: an unknown occasion (/collection/fr) is a real 404, and a product code
 *    typed into search (?q=nl0142) goes straight to that product when it is listed.
 * 3. Everything else: next-intl routing (Arabic at /, English at /en), plus language memory:
 *    - any /en page remembers English (nl_lang=en);
 *    - ?lang=ar (the "عربي" link) remembers Arabic and drops the parameter;
 *    - only `/` redirects by the cookie, so a shared link always opens in its own language.
 */
import { NextRequest, NextResponse } from 'next/server';
import createIntlMiddleware from 'next-intl/middleware';
import {
  catalogHref,
  codeFromSearch,
  occasionFromSlug,
  pageWithin,
  parseCatalogQuery,
} from '@newlook/core/catalog';
import { formatProductCode, parseProductCode } from '@newlook/core/product-code';
import { getDb } from '@newlook/db';
import { CATALOG_PAGE_SIZE, countCatalog, isListedCode } from '@newlook/db/catalog';
import { routing } from './i18n/routing';
import { SESSION_COOKIE, REMEMBER_COOKIE, cookieOptions } from './lib/auth/cookie';
import { canonicalCatalog, encodeQuery, QUERY_SEGMENT, toParams } from './lib/site/catalog-route';
import { LANG_COOKIE } from './lib/site/paths';

const intl = createIntlMiddleware(routing);

const COLLECTION = /^(\/en)?\/collection(?:\/(.*?))?\/?$/;
const PRODUCT = /^(\/en)?\/p\/([^/]+)\/?$/;

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    const token = request.cookies.get(SESSION_COOKIE)?.value;
    if (!pathname.startsWith('/admin/login') && !token) {
      return NextResponse.redirect(new URL('/admin/login', request.url));
    }
    const res = NextResponse.next();
    // Sliding "remember me": every visit pushes the cookie 30 days ahead (the DB row slides too).
    if (token && request.cookies.has(REMEMBER_COOKIE)) {
      res.cookies.set(SESSION_COOKIE, token, cookieOptions(true));
      res.cookies.set(REMEMBER_COOKIE, '1', cookieOptions(true));
    }
    return res;
  }

  // /EN, /En/... → /en (Review Focus 5)
  const first = pathname.split('/')[1] ?? '';
  if (first !== 'en' && first.toLowerCase() === 'en') {
    const url = request.nextUrl.clone();
    url.pathname = '/en' + pathname.slice(3);
    return NextResponse.redirect(url, 308);
  }

  if (request.nextUrl.searchParams.get('lang') === 'ar') {
    const url = request.nextUrl.clone();
    url.searchParams.delete('lang');
    const res = NextResponse.redirect(url, 307);
    res.cookies.set(LANG_COOKIE, 'ar', LANG_COOKIE_OPTIONS);
    return res;
  }

  if (pathname === '/' && request.cookies.get(LANG_COOKIE)?.value === 'en') {
    const url = request.nextUrl.clone();
    url.pathname = '/en';
    return NextResponse.redirect(url, 307);
  }

  const collection = COLLECTION.exec(pathname);
  if (collection) return rememberEnglish(request, await collectionRoute(request, collection));

  // /p/nl-0142, /p/NL0142, /p/NL-142, /p/NL-٠١٤٢ → /p/NL-0142 (308). Not a listed product → 404.
  const productPath = PRODUCT.exec(pathname);
  if (productPath) {
    const [, prefix = '', raw = ''] = productPath;
    let typed = raw;
    try {
      typed = decodeURIComponent(raw);
    } catch {}
    const n = parseProductCode(typed);
    const url = request.nextUrl.clone();
    // NL0142 (no dash) is read the way search reads it; a bare number is not a product address.
    const code = n !== null ? formatProductCode(n) : /^nl/i.test(typed.trim()) ? codeFromSearch(typed) : null;
    if (code && code !== raw) {
      url.pathname = `${prefix}/p/${code}`;
      return NextResponse.redirect(url, 308);
    }
    // Hidden, sold out everywhere, no photo yet, or no such code: a real 404. The page can't
    // set the status itself, because a code it wasn't built with streams into the shell.
    if (!code || !(await isListedCode(getDb(), code))) {
      url.pathname = `/${prefix ? 'en' : 'ar'}/p-not-found`;
      url.search = '';
      return rememberEnglish(request, NextResponse.rewrite(url));
    }
  }

  return rememberEnglish(request, intl(request));
}

/**
 * /collection[/occasion][?query]:
 * - an unknown occasion or extra segments → the 404 page, with status 404;
 * - a listed product code in ?q= → that product (307);
 * - any other query → its canonical form (307), then served from /collection/…/__q/<query>
 *   so the page renders whole, without JavaScript (lib/site/catalog-route.ts);
 * - a canonical page past the end → the last page (307).
 */
async function collectionRoute(request: NextRequest, [, prefix = '', rest]: RegExpExecArray) {
  const locale = prefix ? 'en' : 'ar';
  const internal = (path: string) => {
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}${path}`;
    url.search = '';
    return NextResponse.rewrite(url);
  };
  if (rest && (rest.includes('/') || !occasionFromSlug(rest))) return internal('/collection-not-found');

  const search = request.nextUrl.searchParams;
  const q = search.get('q');
  const code = q ? codeFromSearch(q) : null;
  if (code && (await isListedCode(getDb(), code))) {
    const url = request.nextUrl.clone();
    url.pathname = `${prefix}/p/${code}`;
    url.search = '';
    return NextResponse.redirect(url, 307);
  }

  const bare = `/collection${rest ? `/${rest}` : ''}`;
  if (!request.nextUrl.search) return internal(bare);
  let canonical: ReturnType<typeof canonicalCatalog>;
  try {
    canonical = canonicalCatalog(locale, request.nextUrl.pathname, search);
  } catch {
    // A query no rule expected: show the plain page rather than an error.
    return internal(bare);
  }
  // Compare as the URL parser writes them, so an escape it adds can never cause a redirect loop.
  const url = request.nextUrl.clone();
  url.pathname = canonical.path;
  url.search = canonical.search;
  if (url.pathname !== request.nextUrl.pathname || url.search !== request.nextUrl.search) {
    return NextResponse.redirect(url, 307);
  }
  // An old link past the last page goes to the last page (or page 1 when nothing is left), with a
  // real redirect: the page itself can't, because a redirect thrown there streams into the shell.
  const query = parseCatalogQuery(toParams(search), rest ? occasionFromSlug(rest) : null);
  if (query.page > 1) {
    const page = pageWithin(query.page, await countCatalog(getDb(), query), CATALOG_PAGE_SIZE);
    if (page !== query.page)
      return NextResponse.redirect(new URL(catalogHref(locale, query, { page }), url), 307);
  }
  return internal(`${bare}/${QUERY_SEGMENT}/${encodeQuery(canonical.search).join('/')}`);
}

/** Any /en page remembers English (nl_lang=en). */
function rememberEnglish(request: NextRequest, res: NextResponse) {
  const first = request.nextUrl.pathname.split('/')[1] ?? '';
  if (first === 'en' && request.cookies.get(LANG_COOKIE)?.value !== 'en') {
    res.cookies.set(LANG_COOKIE, 'en', LANG_COOKIE_OPTIONS);
  }
  return res;
}

const LANG_COOKIE_OPTIONS = {
  path: '/',
  maxAge: 60 * 60 * 24 * 365,
  sameSite: 'lax',
  httpOnly: true,
} as const;

export const config = {
  // Skip Next internals, route handlers (/api, /admin/api) and real static files. Other dotted paths (/wp-login.php) still go
  // through i18n so they get the localized 404 with lang and dir.
  matcher: [
    '/((?!_next|_vercel|api/|admin/api/|brand/|.*\\.(?:svg|png|jpe?g|webp|avif|ico|woff2?|txt|xml|webmanifest)$).*)',
  ],
};
