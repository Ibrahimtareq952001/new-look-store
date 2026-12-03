import type { NextConfig } from 'next';
import { existsSync } from 'node:fs';
import createNextIntlPlugin from 'next-intl/plugin';

// One .env at the repo root serves every package (see README).
if (existsSync('../../.env')) process.loadEnvFile('../../.env');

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
