import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@newlook/core', '@newlook/db'],
  // Native argon2 binding stays a runtime require on the server.
  serverExternalPackages: ['@node-rs/argon2'],
};

export default nextConfig;
