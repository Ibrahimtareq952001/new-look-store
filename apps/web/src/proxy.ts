/**
 * 1. /admin: optimistic gate (no session cookie → login). The real check is requireUser/requireRole.
 * 2. Everything else: next-intl routing (Arabic at /, English at /en).
 */
import { NextResponse, type NextRequest } from 'next/server';
import createIntlMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

const intl = createIntlMiddleware(routing);

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (!pathname.startsWith('/admin/login') && !request.cookies.has('nl_session')) {
      return NextResponse.redirect(new URL('/admin/login', request.url));
    }
    return NextResponse.next();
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
  // Skip Next internals and files with an extension (fonts, images, favicon).
  matcher: ['/((?!_next|_vercel|.*\\..*).*)'],
};
