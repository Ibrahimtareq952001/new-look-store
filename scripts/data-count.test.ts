import { countTargets, formatCounts } from './data-count';

const dev = {
  DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook',
  S3_BUCKET_ORIGINALS: 'originals',
  S3_BUCKET_PUBLIC: 'public',
};

test('counts the shop by default', () => {
  expect(countTargets(dev, { e2e: false })).toEqual({
    database: 'newlook',
    databaseUrl: dev.DATABASE_URL,
    buckets: ['originals', 'public'],
  });
});

test('counts the e2e stores with --e2e', () => {
  expect(countTargets(dev, { e2e: true })).toMatchObject({
    database: 'newlook_e2e',
    databaseUrl: 'postgresql://newlook:newlook@localhost:15432/newlook_e2e',
    buckets: ['newlook-e2e-originals', 'newlook-e2e-public'],
  });
});

test('refuses without DATABASE_URL', () => {
  expect(() => countTargets({}, { e2e: false })).toThrow(/DATABASE_URL/);
});

test('never prints a connection string', () => {
  expect(formatCounts({ database: 'newlook', tables: { products: 2 }, buckets: { public: 1 } })).not.toMatch(
    /postgres(ql)?:|@/,
  );
});
