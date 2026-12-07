/** The health route with its three clients mocked. */
vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ connection: async () => {} }));

const h = vi.hoisted(() => ({
  db: vi.fn(async (): Promise<unknown> => [{ '?column?': 1 }]),
  ping: vi.fn(async () => 'PONG'),
  send: vi.fn(async (): Promise<unknown> => ({})),
}));

vi.mock('@/lib/server/clients', () => ({
  getDb: () => ({ execute: h.db }),
  getRedis: () => ({ ping: h.ping }),
  getS3: () => ({ s3: { send: h.send }, cfg: { publicBucket: 'pub-bucket' } }),
}));

import { GET } from './route';

beforeEach(() => {
  h.db.mockImplementation(async () => [{ '?column?': 1 }]);
  h.ping.mockImplementation(async () => 'PONG');
  h.send.mockImplementation(async () => ({}));
});

describe('GET /api/health', () => {
  it('is 200 with every check ok, and never cached', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, checks: { db: 'ok', redis: 'ok', s3: 'ok' } });
  });

  it('is 503 when Redis rejects, with no error text in the body', async () => {
    h.ping.mockRejectedValueOnce(new Error('ECONNREFUSED 10.0.0.5'));
    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    expect(text).not.toContain('ECONNREFUSED');
    expect(JSON.parse(text)).toEqual({ ok: false, checks: { db: 'ok', redis: 'down', s3: 'ok' } });
  });

  it('answers 503 in under 2.5 s when a check never resolves', async () => {
    h.send.mockImplementationOnce(() => new Promise(() => {}));
    const t0 = Date.now();
    const res = await GET();
    expect(Date.now() - t0).toBeLessThan(2_500);
    expect(res.status).toBe(503);
    expect((await res.json()).checks.s3).toBe('down');
  });
});
