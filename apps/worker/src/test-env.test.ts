import { s3ConfigFromEnv } from '@newlook/db/s3';
import { expect, test } from 'vitest';

test('the worker tests run against the test buckets, not the shop\'s', () => {
  expect(s3ConfigFromEnv()).toMatchObject({
    originalsBucket: 'newlook-test-originals',
    publicBucket: 'newlook-test-public',
  });
});
