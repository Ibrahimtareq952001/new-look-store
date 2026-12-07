import { defineConfig, devices } from '@playwright/test';
import {
  E2E_AI_PORT,
  E2E_AI_TOKEN,
  E2E_AI_URL,
  E2E_INTERNAL_TOKEN,
  E2E_NO_WORKER_PREFIX,
  E2E_QUEUE_PREFIX,
} from './e2e/ai-env';
import { currentBuildState } from './e2e/build-freshness';
import { applyE2eEnv, E2E_PORT, e2eOrigin } from './e2e/e2e-env';
import { isCi, refuseMainDataForE2e } from '@newlook/db/guard';

// NLK-96: a local e2e runs on newlook_e2e, the newlook-e2e-* buckets and Redis database 1, never the
// shop's dev data. However it was started (`pnpm test:e2e`, a bare `playwright test`), this switches
// to them or refuses; the web servers, the stub and the worker inherit process.env. CI: no change.
applyE2eEnv(process.env);
refuseMainDataForE2e(process.env);
/** CI=false or CI=0 is a local run, as in the guard. */
const CI = isCi(process.env);

const PORT = E2E_PORT;
const PUBLIC_PORT = PORT + 1;
/** The e2e web servers queue AI jobs under their own prefix and take the worker's site-changed call. */
const AI_ENV = { INTERNAL_TOKEN: E2E_INTERNAL_TOKEN, AI_QUEUE_PREFIX: E2E_QUEUE_PREFIX };

// NLK-97: a local run on a stale or already-used build fails with no real bug. Playwright loads this
// file again in every worker, after global-setup has marked the build as used, so only the main
// process checks (workers have TEST_WORKER_INDEX). CI builds right before its one run.
if (!CI && process.env.TEST_WORKER_INDEX === undefined) {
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
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : 'list',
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
      // site-touch-phone.spec.ts (the menu, "other sizes") is phone-only: mobile runs it, this does not.
      testMatch: /site-journey|site-touch\.spec/,
    },
    // The admin, on a phone (P5). It runs after the site specs, which need the demo data
    // as seeded, and each admin spec puts back what it changes.
    {
      name: 'admin',
      use: { ...devices['Pixel 7'] },
      testMatch: /admin-/,
      testIgnore: /admin-(add|edit|numbers|photo-order|ai-jobs|translate|photos-ai|ai-down)/,
      dependencies: ['mobile', 'desktop'],
    },
    // Adding and editing products, after the other admin specs: each publish renders pages and
    // converts photos, and next to it the "a customer a moment later" checks would measure
    // that load, not the shop's (a warm visit took 1.2 s instead of 0.3 s).
    {
      name: 'admin-publish',
      use: { ...devices['Pixel 7'] },
      // The numbers count every walk-in, so they run apart from the walk-in button's spec.
      // The AI specs (P6) publish too, and wait on the worker. admin-ai-down runs on the second
      // server, where no worker serves its queue (E2E_NO_WORKER_PREFIX).
      testMatch: /admin-(add|edit|numbers|ai-jobs|translate|ai-down)/,
      dependencies: ['admin'],
    },
    // The publish specs upload as the owner too: the photo specs below start with a fresh upload
    // window (e2e/upload-window.setup.ts clears the e2e Redis's upload-rate:* keys, nothing else).
    {
      name: 'upload-window',
      testMatch: /upload-window\.setup\.ts/,
      dependencies: ['admin-publish'],
    },
    // Ordering photos (NLK-70), last and on its own: its uploads and conversions, next to the
    // publish specs, made their logins and publishes miss the 5 s waits (2 runs of 5, 2026-12-06).
    {
      name: 'admin-photos',
      use: { ...devices['Pixel 7'] },
      testMatch: /admin-(photo-order|photos-ai)/,
      dependencies: ['upload-window'],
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
      // SITE_URL is this server, so after-save warming visits it, not .env's dev server (NLK-96).
      env: { SITE_URL: e2eOrigin(PORT), ALLOW_LOCAL_URLS: 'true', ...AI_ENV },
      // Never reused, locally too: a server already on this port (from main, the other checkout or
      // a crashed older run) may serve newlook, and the specs would write to it (NLK-96).
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `pnpm start --hostname localhost --port ${PUBLIC_PORT}`,
      url: `http://localhost:${PUBLIC_PORT}/admin/login`,
      // A queue no worker serves: its AI buttons meet a worker that is down (admin-ai-down.spec.ts).
      env: {
        SITE_URL: e2eOrigin(PUBLIC_PORT),
        SITE_PUBLIC: 'true',
        ALLOW_LOCAL_URLS: 'true',
        ...AI_ENV,
        AI_QUEUE_PREFIX: E2E_NO_WORKER_PREFIX,
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    // The AI service, faked (e2e/ai-stub.ts): no model runs in a test (P6).
    {
      command: 'pnpm exec tsx e2e/ai-stub.ts',
      url: `${E2E_AI_URL}/health`,
      env: { AI_TOKEN: E2E_AI_TOKEN, E2E_AI_PORT: String(E2E_AI_PORT) },
      // The stub holds no data, so a running one may be reused.
      reuseExistingServer: !CI,
      timeout: 30_000,
    },
    // The worker (apps/worker), on the same database, Redis and S3 as the web server above, with
    // the stub as its AI and that server as its site. It has no port: ready when Redis answers.
    {
      command: 'pnpm start',
      cwd: '../worker',
      wait: { stdout: /worker: queue "ai" ready/ },
      env: {
        AI_SERVICE_URL: E2E_AI_URL,
        AI_TOKEN: E2E_AI_TOKEN,
        SITE_URL: e2eOrigin(PORT),
        AI_CONCURRENCY: '1',
        ...AI_ENV,
      },
      // Lets a running job finish (index.ts closes the worker on SIGTERM).
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      timeout: 60_000,
    },
  ],
});
