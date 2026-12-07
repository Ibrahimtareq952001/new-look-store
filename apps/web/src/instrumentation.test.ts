import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { register } from './instrumentation';

// The checks themselves are in lib/server/public-urls.test.ts and lib/admin/limit.test.ts; this
// pins what register() does with them: a production server on Node stops, nothing else does.
const GOOD = { SITE_URL: 'https://newlook.example', S3_PUBLIC_URL: 'https://newlook.example/media' };

function serverEnv(env: Record<string, string | undefined>) {
  // .env is loaded for the unit tests: clear what it may set, so only `env` decides.
  for (const name of ['NEXT_PHASE', 'ALLOW_LOCAL_URLS', 'IMAGE_CONCURRENCY', 'SITE_URL', 'S3_PUBLIC_URL'])
    vi.stubEnv(name, undefined);
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

let exit: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('register (instrumentation.ts)', () => {
  test('production on Node with a local SITE_URL stops with exit code 1 and the reason', async () => {
    serverEnv({ NODE_ENV: 'production', NEXT_RUNTIME: 'nodejs', ...GOOD, SITE_URL: 'http://127.0.0.1' });
    await register();
    expect(exit).toHaveBeenCalledWith(1);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/SITE_URL points to a local address/));
  });

  test('production on Node with a bad IMAGE_CONCURRENCY stops too', async () => {
    serverEnv({ NODE_ENV: 'production', NEXT_RUNTIME: 'nodejs', ...GOOD, IMAGE_CONCURRENCY: '0' });
    await register();
    expect(exit).toHaveBeenCalledWith(1);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/IMAGE_CONCURRENCY/));
  });

  test('production on Node with real URLs starts', async () => {
    serverEnv({ NODE_ENV: 'production', NEXT_RUNTIME: 'nodejs', ...GOOD });
    await register();
    expect(exit).not.toHaveBeenCalled();
  });

  test('the Edge runtime and the build never run the check', async () => {
    serverEnv({ NODE_ENV: 'production', NEXT_RUNTIME: 'edge', SITE_URL: 'http://127.0.0.1' });
    await register();
    serverEnv({
      NODE_ENV: 'production',
      NEXT_RUNTIME: 'nodejs',
      NEXT_PHASE: 'phase-production-build',
      SITE_URL: 'http://127.0.0.1',
    });
    await register();
    expect(exit).not.toHaveBeenCalled();
  });
});
