/** POST /api/internal/site-changed: the worker tells the site a listed product's photo changed. */
import { NextRequest } from 'next/server';
import { TAGS } from '@/lib/site/cache-tags';

vi.mock('server-only', () => ({}));

const h = vi.hoisted(() => ({
  revalidateTag: vi.fn(),
  after: vi.fn(),
  warmSiteFor: vi.fn(async () => undefined),
}));
vi.mock('next/cache', () => ({ revalidateTag: h.revalidateTag }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: h.after,
}));
vi.mock('@/lib/site/warm-site', () => ({ warmSiteFor: h.warmSiteFor }));

const TOKEN = 'a-long-internal-token-for-tests';

const call = async (body: unknown, authorization?: string) => {
  const { POST } = await import('./route');
  return POST(
    new NextRequest('http://localhost:3000/api/internal/site-changed', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(authorization === undefined ? {} : { authorization }),
      },
      body: JSON.stringify(body),
    }),
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('INTERNAL_TOKEN', TOKEN);
});
afterAll(() => vi.unstubAllEnvs());

test('the right token expires the products tag at once, then warms the product and the lists', async () => {
  const res = await call({ code: 'NL-0007' }, `Bearer ${TOKEN}`);
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  // { expire: 0 }: no stale page is served after this (route handlers can't use updateTag).
  expect(h.revalidateTag).toHaveBeenCalledExactlyOnceWith(TAGS.products, { expire: 0 });
  expect(h.after).toHaveBeenCalledOnce();
  expect(h.warmSiteFor).not.toHaveBeenCalled(); // only after the answer
  await h.after.mock.calls[0]![0]();
  expect(h.warmSiteFor).toHaveBeenCalledWith('NL-0007');
});

test('a wrong, missing or differently sized token is 401 and changes nothing', async () => {
  for (const auth of [undefined, '', 'Bearer', `Bearer ${TOKEN}x`, `Bearer ${TOKEN.slice(1)}`, TOKEN, 'Bearer nope']) {
    const res = await call({ code: 'NL-0007' }, auth);
    expect(res.status, String(auth)).toBe(401);
  }
  expect(h.revalidateTag).not.toHaveBeenCalled();
  expect(h.after).not.toHaveBeenCalled();
});

test('with no INTERNAL_TOKEN set, nothing is accepted', async () => {
  vi.stubEnv('INTERNAL_TOKEN', '');
  expect((await call({ code: 'NL-0007' }, 'Bearer ')).status).toBe(401);
  expect(h.revalidateTag).not.toHaveBeenCalled();
});

test('in production a missing or change-me INTERNAL_TOKEN is 503 and never accepts', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('INTERNAL_TOKEN', 'change-me-internal');
  expect((await call({ code: 'NL-0007' }, 'Bearer change-me-internal')).status).toBe(503);
  vi.stubEnv('INTERNAL_TOKEN', '');
  expect((await call({ code: 'NL-0007' }, 'Bearer ')).status).toBe(503);
  expect(h.revalidateTag).not.toHaveBeenCalled();
  vi.stubEnv('INTERNAL_TOKEN', TOKEN);
  expect((await call({ code: 'NL-0007' }, `Bearer ${TOKEN}`)).status).toBe(200);
});

test('a body without a product code is 400', async () => {
  for (const body of [{}, { code: 7 }, { code: 'shirt' }, null]) {
    expect((await call(body, `Bearer ${TOKEN}`)).status, JSON.stringify(body)).toBe(400);
  }
  expect(h.revalidateTag).not.toHaveBeenCalled();
});
