import { describe, expect, it } from 'vitest';
import { canonicalCatalog, decodeQuery, encodeQuery, QUERY_SEGMENT, toParams } from './catalog-route';

describe('catalog route', () => {
  it('round-trips a query string, Arabic and % included', () => {
    const qs = 'q=%D8%AC%D8%A7%D9%83%D8%AA%2050%25&size=XL';
    const seg = encodeQuery(qs);
    expect(seg).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeQuery(seg)).toBe(qs);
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

  it('keeps the internal segment name out of public paths', () => {
    expect(QUERY_SEGMENT).toBe('__q');
  });
});
