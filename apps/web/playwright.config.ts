import { defineConfig, devices } from '@playwright/test';
import { currentBuildState } from './e2e/build-freshness';

const PORT = Number(process.env.E2E_PORT ?? 3100);
const PUBLIC_PORT = PORT + 1;

// NLK-97: a local run on a stale or already-used build fails with no real bug. Playwright loads this
// file again in every worker, after global-setup has marked the build as used, so only the main
// process checks (workers have TEST_WORKER_INDEX). CI builds right before its one run.
if (!process.env.CI && process.env.TEST_WORKER_INDEX === undefined) {
  const state = currentBuildState();
  if (state !== 'fresh') {
    if (process.env.E2E_ALLOW_STALE_BUILD === '1') {
      console.warn(`WARNING: E2E_ALLOW_STALE_BUILD=1, running on a build that is ${state}.`);
    } else {
      throw new Error(
        `The e2e build is ${state}: run \`pnpm --filter @newlook/web e2e\` (it prepares and builds when needed), or set E2E_ALLOW_STALE_BUILD=1 to run anyway.`,
      );
    }
  }
}

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'ar-EG',
    trace: 'retain-on-failure',
    // CI installs Playwright's Chromium; elsewhere a system Chrome can be named.
    ...(process.env.PW_CHROME_PATH ? { launchOptions: { executablePath: process.env.PW_CHROME_PATH } } : {}),
  },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testIgnore: /site-seo-public|admin-/ },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
      testMatch: /site-journey|site-touch/,
    },
    // The admin, on a phone (P5). It runs after the site specs, which need the demo data
    // as seeded, and each admin spec puts back what it changes.
    {
      name: 'admin',
      use: { ...devices['Pixel 7'] },
      testMatch: /admin-/,
      testIgnore: /admin-(add|edit|numbers|photo-order)/,
      dependencies: ['mobile', 'desktop'],
    },
    // Adding and editing products, after the other admin specs: each publish renders pages and
    // converts photos, and next to it the "a customer a moment later" checks would measure
    // that load, not the shop's (a warm visit took 1.2 s instead of 0.3 s).
    {
      name: 'admin-publish',
      use: { ...devices['Pixel 7'] },
      // The numbers count every walk-in, so they run apart from the walk-in button's spec.
      testMatch: /admin-(add|edit|numbers)/,
      dependencies: ['admin'],
    },
    // Ordering photos (NLK-70), last and on its own: its uploads and conversions, next to the
    // publish specs, made their logins and publishes miss the 5 s waits (2 runs of 5, 2026-12-06).
    {
      name: 'admin-photos',
      use: { ...devices['Pixel 7'] },
      testMatch: /admin-photo-order/,
      dependencies: ['admin-publish'],
    },
    // The same build, served with SITE_PUBLIC=true: launch-day sitemap and robots.
    {
      name: 'public',
      use: { ...devices['Pixel 7'], baseURL: `http://localhost:${PUBLIC_PORT}` },
      testMatch: /site-seo-public/,
    },
  ],
  webServer: [
    {
      command: `pnpm start --hostname localhost --port ${PORT}`,
      url: `http://localhost:${PORT}/admin/login`,
      // A production build on localhost: allow the local SITE_URL / S3_PUBLIC_URL (instrumentation.ts).
      env: { ALLOW_LOCAL_URLS: 'true' },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `pnpm start --hostname localhost --port ${PUBLIC_PORT}`,
      url: `http://localhost:${PUBLIC_PORT}/admin/login`,
      env: { SITE_PUBLIC: 'true', ALLOW_LOCAL_URLS: 'true' },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
