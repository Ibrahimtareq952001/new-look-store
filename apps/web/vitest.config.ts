import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    globals: true,
    include: ['src/**/*.test.ts', 'e2e/**/*.vitest.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // next-intl imports "next/server" without an extension; let Vite resolve it (proxy.test.ts).
    server: { deps: { inline: ['next-intl'] } },
  },
});
