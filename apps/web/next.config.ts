import type { NextConfig } from 'next';
import { existsSync } from 'node:fs';
import createNextIntlPlugin from 'next-intl/plugin';
import { SECURITY_HEADERS } from './src/lib/server/security-headers';

// One .env at the repo root serves every package (see README).
if (existsSync('../../.env')) process.loadEnvFile('../../.env');

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: [...SECURITY_HEADERS] }];
  },
  cacheComponents: true,
  partialPrefetching: true,
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@newlook/core', '@newlook/db'],
  // Native bindings (argon2, sharp) and libheif's WebAssembly stay runtime requires on the server.
  serverExternalPackages: ['@node-rs/argon2', 'sharp', 'heic-decode', 'libheif-js'],
  // forbidden() for EDITORs on OWNER-only admin pages and actions.
  experimental: { authInterrupts: true },
  // Phones on the same Wi-Fi can open `next dev` (README: "open it from your phone").
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '*.local'],
};

export default withNextIntl(nextConfig);
