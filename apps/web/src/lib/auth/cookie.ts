/** One place for the admin session cookie (used by the login action and proxy.ts). */
export const SESSION_COOKIE = 'nl_session';
/** Present when the user ticked "افتكرني على الموبايل ده". */
export const REMEMBER_COOKIE = 'nl_remember';
export const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

/**
 * Secure only when the site is served over HTTPS (SITE_URL). Over plain HTTP on the
 * local network a Secure cookie would be dropped by the phone and loop back to login.
 */
export function cookieOptions(remember: boolean) {
  return {
    httpOnly: true,
    secure: (process.env.SITE_URL ?? '').startsWith('https://'),
    sameSite: 'lax' as const,
    path: '/admin',
    ...(remember ? { maxAge: COOKIE_MAX_AGE } : {}),
  };
}
