import { SECURITY_HEADERS } from './security-headers';

test('the security headers are exactly these five, in this order', () => {
  expect(SECURITY_HEADERS).toEqual([
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
    {
      key: 'Content-Security-Policy',
      value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
    },
    { key: 'Permissions-Policy', value: 'microphone=(), geolocation=(), payment=(), usb=()' },
  ]);
});
