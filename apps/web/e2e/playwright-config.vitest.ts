import { expect, test } from 'vitest';

// A local run (CI unset) on a dev .env. TEST_WORKER_INDEX skips the NLK-97 build check, as in a
// Playwright worker; the config still applies the e2e env and the guard.
delete process.env.CI;
Object.assign(process.env, {
  TEST_WORKER_INDEX: '0',
  DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook',
  REDIS_URL: 'redis://localhost:16379',
  S3_BUCKET_ORIGINALS: 'originals',
  S3_BUCKET_PUBLIC: 'public',
  S3_PUBLIC_URL: 'http://localhost:8333/public',
});

const { default: config } = await import('../playwright.config');
const servers = [config.webServer ?? []].flat();

test('a local run never reuses a server it did not start: one already running may serve newlook', () => {
  const web = servers.filter((s) => /localhost:310[01]\//.test(String(s.url)));
  expect(web.map((s) => s.url)).toEqual([
    'http://localhost:3100/admin/login',
    'http://localhost:3101/admin/login',
  ]);
  for (const s of web) expect(s.reuseExistingServer, String(s.url)).toBe(false);
});

test('only the AI stub, which holds no data, may be reused', () => {
  const reused = servers.filter((s) => s.reuseExistingServer);
  expect(reused.map((s) => s.command)).toEqual(['pnpm exec tsx e2e/ai-stub.ts']);
});
