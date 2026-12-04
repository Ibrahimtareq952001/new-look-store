import {
  OCCASIONS,
  catalogHref,
  codeFromSearch,
  nearestSize,
  normalizeArabic,
  occasionFromSlug,
  parseCatalogQuery,
  pageWithin,
  sizeSpan,
} from './catalog';
import { LETTERS, NUMBERS } from './sizes';

describe('parseCatalogQuery', () => {
  test('junk in the URL never throws (Review Focus 4)', () => {
    const q = parseCatalogQuery(
      { page: '-3', sort: 'hack', size: ['xxl', '٤٢', 'XXL'], type: Array(200).fill('blazer') },
      null,
    );
    expect(q).toMatchObject({ page: 1, sort: 'newest', sizes: ['2XL', '42'], types: ['blazer'] });
    expect(parseCatalogQuery({ page: 'abc', q: '   ' }, 'WORK')).toMatchObject({
      page: 1,
      q: null,
      occasion: 'WORK',
    });
  });

  test('lists keep at most 10 distinct values', () => {
    const many = Array.from({ length: 30 }, (_, i) => `t${i}`);
    expect(parseCatalogQuery({ type: many }, null).types).toEqual(many.slice(0, 10));
  });

  test('page is 1 to 100, sort is one of three, q is trimmed and capped', () => {
    expect(parseCatalogQuery({ page: '7' }, null).page).toBe(7);
    expect(parseCatalogQuery({ page: '101' }, null).page).toBe(1);
    expect(parseCatalogQuery({ page: '2.5' }, null).page).toBe(1);
    expect(parseCatalogQuery({ sort: 'price-desc' }, null).sort).toBe('price-desc');
    expect(parseCatalogQuery({ q: '  بليزر  ' }, null).q).toBe('بليزر');
    expect(parseCatalogQuery({ q: 'x'.repeat(200) }, null).q).toHaveLength(60);
    expect(parseCatalogQuery({ q: ['a', 'b'] }, null).q).toBe('a');
  });

  test('an unknown size stays as typed, so it simply finds nothing', () => {
    expect(parseCatalogQuery({ size: '99' }, null).sizes).toEqual(['99']);
  });
});

describe('catalogHref', () => {
  test('hrefs drop defaults and reset the page', () => {
    const q = parseCatalogQuery({ page: '3', size: 'XL' }, 'WEDDINGS');
    expect(catalogHref('ar', q, { types: ['blazer'] })).toBe('/collection/weddings?size=XL&type=blazer');
    expect(catalogHref('en', q, { page: 4 })).toBe('/en/collection/weddings?page=4&size=XL');
    expect(catalogHref('ar', parseCatalogQuery({}, null), {})).toBe('/collection');
  });

  test('changing the occasion keeps the size and resets the page', () => {
    const q = parseCatalogQuery({ page: '2', size: 'XL', type: 'blazer' }, 'WEDDINGS');
    expect(catalogHref('ar', q, { occasion: 'WORK' })).toBe('/collection/work?size=XL&type=blazer');
    expect(catalogHref('en', q, { occasion: null, types: [] })).toBe('/en/collection?size=XL');
  });

  test('search and sort round-trip', () => {
    const q = parseCatalogQuery({ q: 'جاكت جوخ', sort: 'price-asc' }, null);
    const href = catalogHref('ar', q, {});
    const [path, search = ''] = href.split('?');
    expect(path).toBe('/collection');
    const params = Object.fromEntries(
      search.split('&').map((pair) => pair.split('=').map(decodeURIComponent) as [string, string]),
    );
    expect(parseCatalogQuery(params, null)).toEqual(q);
  });
});

test('occasions are in the home page order and map from slugs', () => {
  expect(OCCASIONS.map((o) => o.slug)).toEqual(['weddings', 'work', 'casual', 'winter']);
  expect(occasionFromSlug('winter')).toBe('WINTER');
  expect(occasionFromSlug('fr')).toBeNull();
  expect(occasionFromSlug('WINTER')).toBeNull();
});

describe('codeFromSearch', () => {
  test.each(['NL-0142', 'nl0142', 'NL 142', 'NL-٠١٤٢', 'nl-٠١٤٢', '0142', '٠١٤٢', ' nl - 0142 '])(
    'code %s (Review Focus 2)',
    (input) => {
      expect(codeFromSearch(input)).toBe('NL-0142');
    },
  );

  test('short digits are a search, not a code', () => {
    expect(codeFromSearch('42')).toBeNull();
    expect(codeFromSearch('٤٢')).toBeNull();
    expect(codeFromSearch('بليزر')).toBeNull();
    expect(codeFromSearch('بليزر 0142')).toBeNull();
  });
});

describe('normalizeArabic', () => {
  test('Arabic spellings meet (Review Focus 3)', () => {
    expect(normalizeArabic('البليزر الكحلي')).toContain(normalizeArabic('بليزر'));
    expect(normalizeArabic('جاكيت جوخ')).toBe(normalizeArabic('جاكت جوخ'));
    expect(normalizeArabic('الجاكيت')).toBe(normalizeArabic('جاكت'));
    expect(normalizeArabic('إسْكَارف')).toBe(normalizeArabic('اسكارف'));
    expect(normalizeArabic('بدلة')).toBe(normalizeArabic('بدله'));
    expect(normalizeArabic('مستشفى')).toBe(normalizeArabic('مستشفي'));
    expect(normalizeArabic('قمـــيص')).toBe('قميص');
  });

  test('short words keep their ال, Latin is lowercased, spaces collapse', () => {
    expect(normalizeArabic('الف')).toBe('الف');
    expect(normalizeArabic('  Navy   BLAZER ')).toBe('navy blazer');
  });
});

describe('nearestSize', () => {
  const letters = LETTERS.values;

  test('closest size in stock, larger wins a tie', () => {
    expect(
      nearestSize(
        letters,
        '4XL',
        new Map([
          ['3XL', 2],
          ['M', 5],
        ]),
      ),
    ).toEqual({ size: '3XL', count: 2 });
    expect(
      nearestSize(
        letters,
        'L',
        new Map([
          ['M', 1],
          ['XL', 1],
        ]),
      ),
    ).toEqual({ size: 'XL', count: 1 });
    expect(nearestSize(letters, 'L', new Map())).toBeNull();
  });

  test('a size outside the system has no nearest', () => {
    expect(nearestSize(letters, '99', new Map([['M', 1]]))).toBeNull();
  });
});

test('size span covers the unique sizes in system order', () => {
  expect(sizeSpan(NUMBERS, ['46', '38', '40', '38'])).toBe('38 – 46');
  expect(sizeSpan(LETTERS, ['3XL', 'M', 'XL'])).toBe('M – 3XL');
  expect(sizeSpan(LETTERS, ['L'])).toBe('L');
  expect(sizeSpan(LETTERS, [])).toBe('');
});

describe('hostile and pasted input (final review)', () => {
  it('cuts a long search by characters, never through an emoji', () => {
    const q = parseCatalogQuery({ q: 'ا'.repeat(59) + '👔👔' }, null).q!;
    expect(Array.from(q)).toHaveLength(60);
    expect(() => encodeURIComponent(q)).not.toThrow();
  });

  it('drops filter values that cannot be a type, a colour or a size', () => {
    const q = parseCatalogQuery(
      {
        type: ['wool-jacket', 'x'.repeat(200), 'a b', '<script>'],
        color: ['#C8102E', 'zzz', '12345'],
        size: ['xxl', 'ABCDEFG', '99'],
      },
      null,
    );
    expect(q.types).toEqual(['wool-jacket']);
    expect(q.colors).toEqual(['c8102e']);
    expect(q.sizes).toEqual(['2XL', '99']);
  });

  it("encodes ' ( ) ! * so the URL parser leaves the canonical query as it is", () => {
    const href = catalogHref('en', parseCatalogQuery({}, null), { q: "men's (new)! *" });
    expect(href).toBe('/en/collection?q=men%27s%20%28new%29%21%20%2A');
  });

  it('ignores invisible direction marks and WhatsApp bold around a code or a search', () => {
    expect(codeFromSearch('\u200FNL-0142')).toBe('NL-0142');
    expect(codeFromSearch('NL-0142\u200F')).toBe('NL-0142');
    expect(codeFromSearch('*NL-0142*')).toBe('NL-0142');
    expect(codeFromSearch('\u2067NL\u2069-0142\uFEFF')).toBe('NL-0142');
    expect(parseCatalogQuery({ q: '\u200Fجاكت\u200E' }, null).q).toBe('جاكت');
  });
});

describe('pageWithin', () => {
  it('keeps a page that exists', () => {
    expect(pageWithin(2, 30, 24)).toBe(2);
  });
  it('moves a page past the end to the last page', () => {
    expect(pageWithin(5, 30, 24)).toBe(2);
    expect(pageWithin(2, 24, 24)).toBe(1);
  });
  it('is page 1 when nothing matches', () => {
    expect(pageWithin(3, 0, 24)).toBe(1);
  });
});
