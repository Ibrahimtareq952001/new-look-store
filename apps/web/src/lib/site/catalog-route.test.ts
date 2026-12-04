import { describe, expect, it } from 'vitest';
import { canonicalCatalog, decodeQuery, encodeQuery, QUERY_SEGMENT, toParams } from './catalog-route';

describe('catalog route', () => {
  const entries = (qs: string) => [...new URLSearchParams(qs)];

  it('round-trips a query string, Arabic and % included', () => {
    const qs = 'q=%D8%AC%D8%A7%D9%83%D8%AA%2050%25&size=XL';
    const segments = encodeQuery(qs);
    for (const seg of segments) expect(seg).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(entries(decodeQuery(segments))).toEqual(entries(qs));
  });

  it('keeps every path segment under the 255-byte file name limit, however long the query', () => {
    const search = canonicalCatalog(
      'ar',
      '/collection',
      new URLSearchParams({ q: 'جاكيت جوخ رمادي فحمي طويل '.repeat(4), size: 'XL' }),
    ).search;
    const segments = encodeQuery(search);
    for (const seg of segments) expect(seg.length).toBeLessThanOrEqual(200);
    expect(entries(decodeQuery(segments))).toEqual(entries(search));
    // Base64 of the decoded text, not of the %-escapes: an Arabic search stays short.
    expect(encodeQuery('q=' + encodeURIComponent('جاكيت جوخ')).join('').length).toBeLessThan(40);
  });

  it('reads repeated keys as lists', () => {
    expect(toParams(new URLSearchParams('type=blazer&type=shirt&size=XL'))).toEqual({
      type: ['blazer', 'shirt'],
      size: ['XL'],
    });
  });

  it('puts any query in canonical order and drops junk', () => {
    expect(canonicalCatalog('ar', '/collection', new URLSearchParams('page=-3&sort=hack&size=99'))).toEqual({
      href: '/collection?size=99',
      path: '/collection',
      search: 'size=99',
    });
    expect(
      canonicalCatalog('en', '/en/collection/winter', new URLSearchParams('type=overcoat&size=4XL')),
    ).toEqual({
      href: '/en/collection/winter?size=4XL&type=overcoat',
      path: '/en/collection/winter',
      search: 'size=4XL&type=overcoat',
    });
  });

  it('a canonical href survives the URL parser unchanged, so the proxy never redirects to itself', () => {
    for (const q of ["men's", 'a*b (x)!', 'ü 50%', '👔 <b> "x"', '#1 & 2', 'جاكت+بليزر']) {
      const { href, path, search } = canonicalCatalog('en', '/en/collection', new URLSearchParams({ q }));
      const url = new URL(href, 'http://x.test');
      expect(url.pathname + url.search, q).toBe(href);
      const again = canonicalCatalog('en', url.pathname, url.searchParams);
      expect(again, q).toEqual({ href, path, search });
    }
  });

  it('keeps the internal segment name out of public paths', () => {
    expect(QUERY_SEGMENT).toBe('__q');
  });
});
