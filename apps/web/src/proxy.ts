/**
 * Optimistic gate for /admin: no session cookie → login screen.
 * The real check (database lookup, role) happens in requireUser/requireRole.
 */
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!pathname.startsWith('/admin/login') && !request.cookies.has('nl_session')) {
    return NextResponse.redirect(new URL('/admin/login', request.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ['/admin/:path*'] };
