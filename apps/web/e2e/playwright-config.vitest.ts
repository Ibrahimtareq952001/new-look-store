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

test("each web server's SITE_URL is its own origin: after-save warming hits that server, not the dev one", () => {
  const web = servers.filter((s) => /localhost:310[01]\//.test(String(s.url)));
  expect(web).toHaveLength(2);
  for (const s of web) expect(s.env?.SITE_URL, String(s.url)).toBe(new URL(String(s.url)).origin);
});

const project = (name: string) => config.projects?.find((p) => p.name === name);

test('the photo specs run after upload-window, which runs after the publish specs', () => {
  expect(project('upload-window')).toMatchObject({
    testMatch: /upload-window\.setup\.ts/,
    dependencies: ['admin-publish'],
  });
  expect(project('admin-photos')?.dependencies).toEqual(['upload-window']);
});

test('the phone-only touch specs run on the phone, never on the desktop', () => {
  const desktop = project('desktop')?.testMatch as RegExp;
  expect(desktop.test('site-touch.spec.ts')).toBe(true);
  expect(desktop.test('site-journey.spec.ts')).toBe(true);
  expect(desktop.test('site-touch-phone.spec.ts')).toBe(false);
});

test('the first server queues for the e2e worker; the second under a prefix no worker serves (2026-12-07)', async () => {
  const { E2E_NO_WORKER_PREFIX, E2E_QUEUE_PREFIX } = await import('./ai-env');
  const prefixOf = (port: number) =>
    servers.find((s) => String(s.url) === `http://localhost:${port}/admin/login`)?.env?.AI_QUEUE_PREFIX;
  const worker = servers.find((s) => s.cwd === '../worker');
  expect(worker?.env?.AI_QUEUE_PREFIX).toBe(E2E_QUEUE_PREFIX);
  expect(prefixOf(3100)).toBe(E2E_QUEUE_PREFIX);
  expect(prefixOf(3101)).toBe(E2E_NO_WORKER_PREFIX);
  expect(E2E_NO_WORKER_PREFIX).not.toBe(E2E_QUEUE_PREFIX);
  // The spec that needs it runs with the publish specs, not in the plain admin project.
  expect((project('admin-publish')?.testMatch as RegExp).test('admin-ai-down.spec.ts')).toBe(true);
  expect((project('admin')?.testIgnore as RegExp).test('admin-ai-down.spec.ts')).toBe(true);
});
