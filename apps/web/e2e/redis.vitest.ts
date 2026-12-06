import { afterEach, expect, test, vi } from 'vitest';
import { withE2eRedis } from './redis';

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

test('withE2eRedis refuses the shop Redis (database 0) before it connects', async () => {
  delete process.env.CI;
  Object.assign(process.env, {
    DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook_e2e',
    S3_BUCKET_ORIGINALS: 'newlook-e2e-originals',
    S3_BUCKET_PUBLIC: 'newlook-e2e-public',
    REDIS_URL: 'redis://localhost:16379/0',
  });
  const fn = vi.fn();
  await expect(withE2eRedis(fn)).rejects.toThrow(/refuses Redis database 0/);
  expect(fn).not.toHaveBeenCalled();
});
