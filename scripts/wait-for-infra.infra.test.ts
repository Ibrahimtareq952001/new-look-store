import { waitForInfra, InfraNotReadyError } from './wait-for-infra';

// Needs the compose stack (or equivalent local services) running.
test('postgres, redis and minio are all reachable', async () => {
  await expect(waitForInfra()).resolves.toEqual({ postgres: true, redis: true, minio: true });
});

test('names the service that is down', async () => {
  const err = await waitForInfra({ postgresUrl: 'postgresql://x:x@127.0.0.1:1/x', timeoutMs: 1500 }).catch(
    (e) => e,
  );
  expect(err).toBeInstanceOf(InfraNotReadyError);
  expect(err.service).toBe('postgres');
});
