import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@newlook/core', '@newlook/db'],
  // Native argon2 binding stays a runtime require on the server.
  serverExternalPackages: ['@node-rs/argon2'],
};

export default withNextIntl(nextConfig);
