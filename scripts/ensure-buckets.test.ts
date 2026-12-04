import {
  S3NotReadyError,
  isRetryableS3Error,
  publicReadPolicy,
  retryUntilReady,
  s3ConfigFromEnv,
} from './ensure-buckets';

const named = (name: string, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(`${name} happened`), { name }, extra);

describe('isRetryableS3Error: SeaweedFS still starting vs. a real misconfiguration', () => {
  test.each([
    ['a timeout', named('TimeoutError')],
    ['an aborted request', named('AbortError')],
    ['a refused connection', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })],
    ['a reset connection', Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })],
    ['a hung-up socket', new Error('socket hang up')],
    ['a 500', named('InternalError', { $metadata: { httpStatusCode: 500 } })],
    ['a 503', named('ServiceUnavailable', { $metadata: { httpStatusCode: 503 } })],
  ])('retries on %s', (_, err) => {
    expect(isRetryableS3Error(err)).toBe(true);
  });

  test.each([
    ['wrong keys', named('InvalidAccessKeyId', { $metadata: { httpStatusCode: 403 } })],
    ['access denied', named('AccessDenied', { $metadata: { httpStatusCode: 403 } })],
    ['a bad request', named('InvalidBucketName', { $metadata: { httpStatusCode: 400 } })],
    ['a plain bug', new TypeError('x is not a function')],
  ])('fails at once on %s', (_, err) => {
    expect(isRetryableS3Error(err)).toBe(false);
  });
});

describe('retryUntilReady', () => {
  // A fake clock: sleep() moves time forward instead of waiting.
  function fakeClock() {
    let t = 0;
    return { now: () => t, sleep: async (ms: number) => void (t += ms) };
  }

  test('keeps trying while S3 is warming up, then returns the result', async () => {
    const clock = fakeClock();
    let calls = 0;
    const result = await retryUntilReady(
      async () => {
        calls += 1;
        if (calls < 3) throw named('TimeoutError');
        return 'ready';
      },
      { endpoint: 'http://s3:8333', timeoutMs: 60_000, delayMs: 1000, ...clock },
    );
    expect(result).toBe('ready');
    expect(calls).toBe(3);
  });

  test('does not retry a misconfiguration', async () => {
    const clock = fakeClock();
    let calls = 0;
    const denied = named('InvalidAccessKeyId', { $metadata: { httpStatusCode: 403 } });
    await expect(
      retryUntilReady(
        async () => {
          calls += 1;
          throw denied;
        },
        { endpoint: 'http://s3:8333', timeoutMs: 60_000, delayMs: 1000, ...clock },
      ),
    ).rejects.toBe(denied);
    expect(calls).toBe(1);
  });

  test('gives up after the deadline with an error that names the endpoint and the last cause', async () => {
    const clock = fakeClock();
    const err = await retryUntilReady(
      async () => {
        throw new Error('socket hang up');
      },
      { endpoint: 'http://s3:8333', timeoutMs: 5000, delayMs: 1000, ...clock },
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(S3NotReadyError);
    expect((err as Error).message).toBe(
      'S3 at http://s3:8333 did not accept writes within 5s (last error: socket hang up)',
    );
    expect(clock.now()).toBeGreaterThanOrEqual(5000);
  });
});

test('public bucket policy allows anonymous object reads only', () => {
  const policy = JSON.parse(publicReadPolicy('public'));
  expect(policy.Statement).toEqual([
    {
      Effect: 'Allow',
      Principal: '*',
      Action: 's3:GetObject',
      Resource: 'arn:aws:s3:::public/*',
    },
  ]);
});

test('reads S3 settings from env, with local defaults', () => {
  expect(s3ConfigFromEnv({})).toEqual({
    endpoint: 'http://localhost:8333',
    region: 'us-east-1',
    accessKey: 'newlook',
    secretKey: 'newlook-secret',
    originalsBucket: 'originals',
    publicBucket: 'public',
  });
  expect(s3ConfigFromEnv({ S3_ENDPOINT: 'http://s3:8333', S3_BUCKET_PUBLIC: 'pub' })).toMatchObject({
    endpoint: 'http://s3:8333',
    publicBucket: 'pub',
  });
});
