/**
 * The proxy's status decisions (proxy.ts): language redirects, product-code and catalog
 * redirects, the canonical catalog query in the path, and real 404s. The database is mocked:
 * NL-0001 is listed, nothing else is, and the catalog holds 30 pieces (two pages of 24).
 */
import { NextRequest } from 'next/server';
import { vi } from 'vitest';
import { decodeQuery, QUERY_SEGMENT } from './lib/site/catalog-route';

vi.mock('@newlook/db', () => ({ getDb: () => ({}) }));
vi.mock('@newlook/db/catalog', () => ({
  CATALOG_PAGE_SIZE: 24,
  isListedCode: vi.fn(async (_db: unknown, code: string) => code === 'NL-0001'),
  countCatalog: vi.fn(async (_db: unknown, q: { sizes: string[] }) => (q.sizes.includes('99') ? 0 : 30)),
}));

const { proxy } = await import('./proxy');

const SITE = 'http://shop.test';
async function visit(path: string, cookies: Record<string, string> = {}) {
  const headers = new Headers();
  const jar = Object.entries(cookies).map(([k, v]) => `${k}=${v}`);
  if (jar.length) headers.set('cookie', jar.join('; '));
  return proxy(new NextRequest(new URL(path, SITE), { headers }));
}
const location = (res: Response) => {
  const to = res.headers.get('location');
  if (!to) return null;
  const url = new URL(to);
  return url.pathname + url.search;
};
const rewrite = (res: Response) => {
  const to = res.headers.get('x-middleware-rewrite');
  if (!to) return null;
  const url = new URL(to);
  return url.pathname + url.search;
};

describe('language', () => {
  test('/EN and /En/... go to /en for good (308)', async () => {
    for (const [from, to] of [
      ['/EN', '/en'],
      ['/En/collection', '/en/collection'],
      ['/eN/p/NL-0001', '/en/p/NL-0001'],
    ]) {
      const res = await visit(from!);
      expect(res.status, from).toBe(308);
      expect(location(res), from).toBe(to);
    }
  });

  test('only / redirects by the remembered language', async () => {
    const home = await visit('/', { nl_lang: 'en' });
    expect(home.status).toBe(307);
    expect(location(home)).toBe('/en');
    // A shared link opens in its own language.
    const product = await visit('/p/NL-0001', { nl_lang: 'en' });
    expect(location(product)).toBeNull();
    expect(rewrite(product)).toBe('/ar/p/NL-0001');
  });

  test('/ with no cookie is Arabic, served from /ar without a redirect', async () => {
    const res = await visit('/');
    expect(location(res)).toBeNull();
    expect(rewrite(res)).toBe('/ar');
  });

  test('?lang=ar remembers Arabic and drops the parameter', async () => {
    const res = await visit('/collection?lang=ar&size=XL', { nl_lang: 'en' });
    expect(res.status).toBe(307);
    expect(location(res)).toBe('/collection?size=XL');
    expect(res.headers.get('set-cookie')).toMatch(/nl_lang=ar/);
  });

  test('any /en page remembers English', async () => {
    expect((await visit('/en/collection')).headers.get('set-cookie')).toMatch(/nl_lang=en/);
    expect((await visit('/en', { nl_lang: 'en' })).headers.get('set-cookie') ?? '').not.toMatch(/nl_lang=/);
  });
});

describe('product codes', () => {
  test('every spelling of a code goes to the one address (308)', async () => {
    for (const [from, to] of [
      ['/p/nl-0001', '/p/NL-0001'],
      ['/p/NL0001', '/p/NL-0001'],
      ['/p/nl0001', '/p/NL-0001'],
      ['/p/NL-1', '/p/NL-0001'],
      ['/p/NL-%D9%A0%D9%A0%D9%A0%D9%A1', '/p/NL-0001'], // NL-٠٠٠١
      ['/en/p/nl0001', '/en/p/NL-0001'],
    ]) {
      const res = await visit(from!);
      expect(res.status, from).toBe(308);
      expect(location(res), from).toBe(to);
    }
  });

  test('a listed code is served; anything else is the 404 page, in its language', async () => {
    expect(rewrite(await visit('/p/NL-0001'))).toBe('/ar/p/NL-0001');
    // /en/... is already the path next-intl serves: it passes through, no rewrite.
    const en = await visit('/en/p/NL-0001');
    expect(location(en)).toBeNull();
    expect(rewrite(en)).toBeNull();
    for (const path of ['/p/NL-0009', '/p/0001', '/p/shirt', '/p/%E0%A4%A']) {
      expect(rewrite(await visit(path)), path).toBe('/ar/p-not-found');
    }
    expect(rewrite(await visit('/en/p/NL-9999?color=fff'))).toBe('/en/p-not-found');
  });
});

describe('catalog', () => {
  test('an unknown occasion or extra segments are the 404 page', async () => {
    expect(rewrite(await visit('/collection/fr'))).toBe('/ar/collection-not-found');
    expect(rewrite(await visit('/collection/winter/extra'))).toBe('/ar/collection-not-found');
    expect(rewrite(await visit('/en/collection/fr'))).toBe('/en/collection-not-found');
  });

  test('a listed code typed into search opens the product (307); an unlisted one searches', async () => {
    const res = await visit('/en/collection?q=nl0001');
    expect(res.status).toBe(307);
    expect(location(res)).toBe('/en/p/NL-0001');
    expect(location(await visit('/collection?q=NL-0009'))).toBeNull();
  });

  test('no query is the plain page', async () => {
    expect(rewrite(await visit('/collection'))).toBe('/ar/collection');
    expect(rewrite(await visit('/en/collection/winter'))).toBe('/en/collection/winter');
  });

  test('a query in any order goes to its canonical form (307)', async () => {
    const res = await visit('/en/collection/winter?type=overcoat&size=4XL&junk=1');
    expect(res.status).toBe(307);
    expect(location(res)).toBe('/en/collection/winter?size=4XL&type=overcoat');
  });

  test('the canonical query is served from the path (__q), and decodes back to itself', async () => {
    const to = rewrite(await visit('/collection/winter?size=4XL&type=overcoat'))!;
    const [path, encoded] = to.split(`/${QUERY_SEGMENT}/`);
    expect(path).toBe('/ar/collection/winter');
    expect(decodeQuery(encoded!.split('/'))).toBe('size=4XL&type=overcoat');
  });

  test('a page past the end goes to the last page, or page 1 when nothing matches', async () => {
    const past = await visit('/collection?page=5');
    expect(past.status).toBe(307);
    expect(location(past)).toBe('/collection?page=2');
    expect(location(await visit('/collection?page=2'))).toBeNull();
    expect(location(await visit('/collection?page=3&size=99'))).toBe('/collection?size=99');
  });
});

describe('admin', () => {
  test('no session cookie goes to the login page; the login page itself is open', async () => {
    const res = await visit('/admin/products');
    expect(res.status).toBe(307);
    expect(location(res)).toBe('/admin/login');
    expect(location(await visit('/admin/login'))).toBeNull();
    expect(location(await visit('/admin', { nl_session: 'token' }))).toBeNull();
  });

  test('the proxy never sees /admin/api/ route handlers: they answer 401 themselves, and a proxied body is cut at 10 MB', async () => {
    const { config } = await import('./proxy');
    const runs = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);
    expect(runs('/admin/api/uploads')).toBe(false);
    expect(runs('/api/open-status')).toBe(false);
    expect(runs('/admin/products')).toBe(true);
    expect(runs('/admin')).toBe(true);
    expect(runs('/p/NL-0001')).toBe(true);
  });
});
