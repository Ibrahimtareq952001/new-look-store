import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { expect, test } from 'vitest';
import { refuseMainDataForE2e } from '@newlook/db/guard';
import { applyE2eEnv, e2eEnv, ensureDatabase } from './e2e-env';

const TEST_SERVER_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://newlook:newlook@localhost:15432/newlook_test';

const dev = {
  DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook',
  REDIS_URL: 'redis://localhost:16379',
  S3_BUCKET_ORIGINALS: 'originals',
  S3_BUCKET_PUBLIC: 'public',
  S3_PUBLIC_URL: 'http://localhost:8333/public',
};

test('swaps only the database name, the buckets and the Redis database', () => {
  expect(e2eEnv(dev)).toEqual({
    DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook_e2e',
    S3_BUCKET_ORIGINALS: 'newlook-e2e-originals',
    S3_BUCKET_PUBLIC: 'newlook-e2e-public',
    S3_PUBLIC_URL: 'http://localhost:8333/newlook-e2e-public',
    REDIS_URL: 'redis://localhost:16379/1',
  });
});

test('keeps query parameters', () => {
  expect(e2eEnv({ ...dev, DATABASE_URL: dev.DATABASE_URL + '?sslmode=disable' }).DATABASE_URL).toBe(
    'postgresql://newlook:newlook@localhost:15432/newlook_e2e?sslmode=disable',
  );
});

test('REDIS_URL with /0 or a trailing slash becomes /1', () => {
  expect(e2eEnv({ ...dev, REDIS_URL: 'redis://localhost:16379/0' }).REDIS_URL).toBe(
    'redis://localhost:16379/1',
  );
  expect(e2eEnv({ ...dev, REDIS_URL: 'redis://localhost:16379/' }).REDIS_URL).toBe(
    'redis://localhost:16379/1',
  );
});

test('an S3_PUBLIC_URL not ending in the public bucket is refused', () => {
  expect(() => e2eEnv({ ...dev, S3_PUBLIC_URL: 'https://photos.example.com' })).toThrow(/S3_PUBLIC_URL/);
});

test('refuses to start without DATABASE_URL', () => {
  expect(() => e2eEnv({ ...dev, DATABASE_URL: undefined })).toThrow(
    'DATABASE_URL is not set: run pnpm --filter @newlook/web e2e',
  );
});

test('is idempotent', () => {
  const env: Record<string, string | undefined> = { ...dev };
  applyE2eEnv(env);
  const once = { ...env };
  applyE2eEnv(env);
  expect(env).toEqual(once);
});

test('changes nothing in CI', () => expect(e2eEnv({ ...dev, CI: 'true' })).toEqual({}));

test('its result passes the guard', () => {
  expect(() => refuseMainDataForE2e({ ...dev, ...e2eEnv(dev) })).not.toThrow();
});

test('a variable already set wins over the .env file (next.config.ts and the worker rely on it)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nlk-envfile-'));
  try {
    const file = join(dir, '.env');
    writeFileSync(file, 'DATABASE_URL=from-file\n');
    const childEnv = { ...process.env, DATABASE_URL: 'from-env' };
    const viaLoadEnvFile = execFileSync(
      process.execPath,
      ['-e', `process.loadEnvFile(${JSON.stringify(file)}); console.log(process.env.DATABASE_URL)`],
      { env: childEnv, encoding: 'utf8' },
    ).trim();
    const viaEnvFileFlag = execFileSync(
      process.execPath,
      [`--env-file-if-exists=${file}`, '-e', 'console.log(process.env.DATABASE_URL)'],
      { env: childEnv, encoding: 'utf8' },
    ).trim();
    expect(viaLoadEnvFile).toBe('from-env');
    expect(viaEnvFileFlag).toBe('from-env');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ensureDatabase creates once, then finds it', async () => {
  const name = `t_e2e_${randomBytes(4).toString('hex')}`;
  try {
    expect(await ensureDatabase(TEST_SERVER_URL, name)).toBe('created');
    expect(await ensureDatabase(TEST_SERVER_URL, name)).toBe('exists');
  } finally {
    // Only the database this test made.
    const client = new pg.Client({ connectionString: TEST_SERVER_URL });
    await client.connect();
    try {
      await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    } finally {
      await client.end();
    }
  }
});

test('ensureDatabase refuses a name that is not [a-z0-9_]', async () => {
  await expect(ensureDatabase(TEST_SERVER_URL, 'x; drop')).rejects.toThrow(/bad database name/);
});
