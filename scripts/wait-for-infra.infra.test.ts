import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { waitForInfra, InfraNotReadyError } from './wait-for-infra';
import { createS3Client, ensureBuckets, s3ConfigFromEnv } from './ensure-buckets';

// Needs the compose stack (or equivalent local services) running.
test('postgres, redis and s3 are all reachable', async () => {
  await expect(waitForInfra()).resolves.toEqual({ postgres: true, redis: true, s3: true });
});

test('names the service that is down', async () => {
  const err = await waitForInfra({ postgresUrl: 'postgresql://x:x@127.0.0.1:1/x', timeoutMs: 1500 }).catch(
    (e) => e,
  );
  expect(err).toBeInstanceOf(InfraNotReadyError);
  expect(err.service).toBe('postgres');
});

describe('s3 buckets', () => {
  const cfg = s3ConfigFromEnv();
  const s3 = createS3Client(cfg);
  const key = `infra-test-${Date.now()}.txt`;
  const url = (bucket: string) => `${cfg.endpoint}/${bucket}/${key}`;

  // ensureBuckets waits up to 60s for a store that is still starting, so the hook gets longer.
  beforeAll(async () => {
    await ensureBuckets(cfg);
    await ensureBuckets(cfg); // a second run must not fail
    for (const Bucket of [cfg.originalsBucket, cfg.publicBucket]) {
      await s3.send(new PutObjectCommand({ Bucket, Key: key, Body: 'نيو لوك', ContentType: 'text/plain' }));
    }
  }, 75_000);

  afterAll(async () => {
    for (const Bucket of [cfg.originalsBucket, cfg.publicBucket]) {
      await s3.send(new DeleteObjectCommand({ Bucket, Key: key })).catch(() => undefined);
    }
    s3.destroy();
  });

  test('the app can write and read back an object', async () => {
    const res = await s3.send(new GetObjectCommand({ Bucket: cfg.originalsBucket, Key: key }));
    expect(await res.Body?.transformToString()).toBe('نيو لوك');
  });

  test('anyone can read from the public bucket', async () => {
    const res = await fetch(url(cfg.publicBucket));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('نيو لوك');
  });

  test('originals stay private', async () => {
    const res = await fetch(url(cfg.originalsBucket));
    expect(res.status).toBe(403);
  });
});
