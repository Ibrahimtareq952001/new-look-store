import { expect, test } from 'vitest';
import { serveSpec } from './serve';

const dev = {
  DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook',
  REDIS_URL: 'redis://localhost:16379',
  S3_BUCKET_ORIGINALS: 'originals',
  S3_BUCKET_PUBLIC: 'public',
  S3_PUBLIC_URL: 'http://localhost:8333/public',
};

test('serves the build on localhost:3100 only, never on every interface', () => {
  const { command, args } = serveSpec(dev);
  expect([command, ...args]).toEqual(['pnpm', 'start', '--hostname', 'localhost', '--port', '3100']);
});

test('E2E_PORT moves the port, not the host', () => {
  expect(serveSpec({ ...dev, E2E_PORT: '3300' }).args).toEqual([
    'start',
    '--hostname',
    'localhost',
    '--port',
    '3300',
  ]);
});

test('the server gets the e2e stores and the e2e AI queue, like the Playwright servers', () => {
  expect(serveSpec(dev).env).toMatchObject({
    DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook_e2e',
    S3_BUCKET_ORIGINALS: 'newlook-e2e-originals',
    S3_BUCKET_PUBLIC: 'newlook-e2e-public',
    S3_PUBLIC_URL: 'http://localhost:8333/newlook-e2e-public',
    REDIS_URL: 'redis://localhost:16379/1',
    ALLOW_LOCAL_URLS: 'true',
    AI_QUEUE_PREFIX: 'e2e',
  });
});

test('other variables pass through (SITE_PUBLIC=true for a launch-day server)', () => {
  expect(serveSpec({ ...dev, SITE_PUBLIC: 'true' }).env.SITE_PUBLIC).toBe('true');
});

test('does not change the env it was given', () => {
  const env = { ...dev };
  serveSpec(env);
  expect(env).toEqual(dev);
});

test('refuses without DATABASE_URL', () => {
  expect(() => serveSpec({ ...dev, DATABASE_URL: undefined })).toThrow(/DATABASE_URL is not set/);
});
