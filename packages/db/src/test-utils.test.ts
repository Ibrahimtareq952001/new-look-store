import pg from 'pg';
import { expect, test } from 'vitest';
import { closablePool, createTestDb, testS3Env } from './test-utils';

const baseUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://newlook:newlook@localhost:15432/newlook_test';

// pg's Pool.end() resolves before its clients' sockets have closed. A forced DROP DATABASE right
// after it terminates a backend that is still closing, and that client's "error" has no listener
// any more, so it surfaces as an unhandled error in CI (NLK-100).
test('ending a closable pool waits until every one of its clients has ended', async () => {
  const { pool, end } = closablePool(baseUrl);
  const ended: boolean[] = [];
  pool.on('connect', (c: pg.PoolClient) => {
    const i = ended.push(false) - 1;
    c.on('end', () => (ended[i] = true));
  });
  await Promise.all(Array.from({ length: 8 }, () => pool.query('select pg_sleep(0.01)')));
  expect(ended.length).toBeGreaterThan(1);

  await end();

  expect(ended.every(Boolean)).toBe(true);
});

test('a test database closes and is dropped after several connections were used', async () => {
  const t = await createTestDb(baseUrl);
  await Promise.all(Array.from({ length: 8 }, () => t.db.execute('select pg_sleep(0.01)')));
  await t.close();
});

test("the tests get their own buckets, never the shop's", () => {
  expect(testS3Env({ S3_ENDPOINT: 'http://localhost:8333/' })).toEqual({
    S3_BUCKET_ORIGINALS: 'newlook-test-originals',
    S3_BUCKET_PUBLIC: 'newlook-test-public',
    S3_PUBLIC_URL: 'http://localhost:8333/newlook-test-public',
  });
  expect(testS3Env({}).S3_PUBLIC_URL).toBe('http://localhost:8333/newlook-test-public');
});
