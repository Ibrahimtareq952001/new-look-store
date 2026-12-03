/**
 * 1. /admin: optimistic gate (no session cookie → login). The real check is requireUser/requireRole.
 * 2. Everything else: next-intl routing (Arabic at /, English at /en).
 */
import { NextResponse, type NextRequest } from 'next/server';
import createIntlMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';
import { SESSION_COOKIE, REMEMBER_COOKIE, cookieOptions } from './lib/auth/cookie';

const intl = createIntlMiddleware(routing);

export function proxy(request: NextRequest) {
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

  return intl(request);
}

export const config = {
  // Skip Next internals and real static files. Other dotted paths (/wp-login.php) still go
  // through i18n so they get the localized 404 with lang and dir.
  matcher: ['/((?!_next|_vercel|brand/|.*\\.(?:svg|png|jpe?g|webp|avif|ico|woff2?|txt|xml|webmanifest)$).*)'],
};
