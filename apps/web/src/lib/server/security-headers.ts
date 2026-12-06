/**
 * Security headers for every response (next.config.ts, `/:path*`). The CSP has no `script-src`:
 * the prerendered pages carry Next's inline scripts, and a nonce would make them dynamic.
 * `camera` is not blocked: the admin's photo input uses `capture`.
 */
export const SECURITY_HEADERS: readonly { key: string; value: string }[] = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  },
  { key: 'Permissions-Policy', value: 'microphone=(), geolocation=(), payment=(), usb=()' },
];
