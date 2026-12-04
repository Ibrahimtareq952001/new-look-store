/**
 * Catalog rules shared by the site and the database reads: the query in the URL, the hrefs
 * the filters build, product codes typed into search, and Arabic search normalization.
 */
import { formatProductCode } from './product-code';
import { stripInvisible } from './text';
import { asciiDigits, cleanSize, compareSizes, formatRange, type SizeSystemDef } from './sizes';

export type Occasion = 'WEDDINGS' | 'WORK' | 'CASUAL' | 'WINTER';
export type OccasionSlug = 'weddings' | 'work' | 'casual' | 'winter';

/** In the home page order. */
export const OCCASIONS: readonly { key: Occasion; slug: OccasionSlug }[] = [
  { key: 'WEDDINGS', slug: 'weddings' },
  { key: 'WORK', slug: 'work' },
  { key: 'CASUAL', slug: 'casual' },
  { key: 'WINTER', slug: 'winter' },
];

export function occasionFromSlug(slug: string): Occasion | null {
  return OCCASIONS.find((o) => o.slug === slug)?.key ?? null;
}

function slugOf(occasion: Occasion): OccasionSlug {
  return OCCASIONS.find((o) => o.key === occasion)!.slug;
}

export type CatalogSort = 'newest' | 'price-asc' | 'price-desc';
const SORTS: readonly CatalogSort[] = ['newest', 'price-asc', 'price-desc'];

export type CatalogQuery = {
  occasion: Occasion | null;
  types: string[];
  sizes: string[];
  colors: string[];
  q: string | null;
  sort: CatalogSort;
  page: number;
};

type Params = Record<string, string | string[] | undefined>;

const MAX_VALUES = 10;
const MAX_Q = 60;
const MAX_PAGE = 100;

function all(v: string | string[] | undefined): string[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function list(v: string | string[] | undefined, clean: (s: string) => string): string[] {
  const out: string[] = [];
  for (const raw of all(v)) {
    const value = clean(raw);
    if (value && !out.includes(value)) out.push(value);
    if (out.length === MAX_VALUES) break;
  }
  return out;
}

const shaped = (pattern: RegExp, value: string) => (pattern.test(value) ? value : '');

export function parseCatalogQuery(params: Params, occasion: Occasion | null): CatalogQuery {
  const pageText = asciiDigits(first(params.page) ?? '').trim();
  const page = /^\d{1,3}$/.test(pageText) ? Number(pageText) : 1;
  const sort = first(params.sort) as CatalogSort;
  // Cut by characters (code points), so an emoji at the limit is never split in half.
  const q = Array.from(stripInvisible(first(params.q) ?? '').trim())
    .slice(0, MAX_Q)
    .join('')
    .trim();
  return {
    occasion,
    // Only values shaped like a type key, a hex colour or a size: anything else can match nothing,
    // and keeping it would make every random value its own cached page.
    types: list(params.type, (s) => shaped(/^[a-z0-9-]{1,32}$/, s.trim().toLowerCase())),
    sizes: list(params.size, (s) => shaped(/^[0-9A-Z]{1,4}$/, cleanSize(s))),
    colors: list(params.color, (s) => shaped(/^[0-9a-f]{6}$/, s.trim().toLowerCase().replace(/^#/, ''))),
    q: q || null,
    sort: SORTS.includes(sort) ? sort : 'newest',
    page: page >= 1 && page <= MAX_PAGE ? page : 1,
  };
}

/** The page to show: a page past the end is the last page, and page 1 when nothing matches. */
export function pageWithin(page: number, total: number, pageSize: number): number {
  return Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
}

/** The catalog path plus a sorted query string. Changing anything but `page` goes back to page 1. */
export function catalogHref(
  locale: 'ar' | 'en',
  current: CatalogQuery,
  change: Partial<CatalogQuery>,
): string {
  const next: CatalogQuery = { ...current, ...change };
  const filtersChanged = Object.keys(change).some((k) => k !== 'page');
  if (filtersChanged && change.page === undefined) next.page = 1;

  const pairs: [string, string][] = [];
  for (const color of next.colors) pairs.push(['color', color]);
  if (next.page > 1) pairs.push(['page', String(next.page)]);
  if (next.q) pairs.push(['q', next.q]);
  for (const size of next.sizes) pairs.push(['size', size]);
  if (next.sort !== 'newest') pairs.push(['sort', next.sort]);
  for (const type of next.types) pairs.push(['type', type]);

  const path = `${locale === 'en' ? '/en' : ''}/collection${next.occasion ? `/${slugOf(next.occasion)}` : ''}`;
  // Core has no DOM or Node types, so no URLSearchParams: encode by hand.
  // encodeURIComponent leaves ' ( ) ! * alone, but the URL parser escapes ' in a query: encode all five,
  // so the canonical query is exactly what the browser sends back (no redirect loop).
  const encode = (v: string) =>
    encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const search = pairs.map(([k, v]) => `${k}=${encode(v)}`).join('&');
  return search ? `${path}?${search}` : path;
}

/**
 * A product code typed into search, in any form: "NL-0142", "nl0142", "NL 142", Arabic digits,
 * or four or more digits alone. One to three digits alone are a search, because "42" is a size.
 */
export function codeFromSearch(q: string): string | null {
  // WhatsApp bold (*NL-0142*) and invisible direction marks come along when a code is copied.
  const s = asciiDigits(stripInvisible(q))
    .replace(/^\*+|\*+$/g, '')
    .trim();
  const prefixed = /^nl[\s-]*(\d{1,6})$/i.exec(s);
  if (prefixed) return formatProductCode(Number(prefixed[1]));
  if (/^\d{4,6}$/.test(s)) return formatProductCode(Number(s));
  return null;
}

/** Same words, same spelling. Keep in step with nl_normalize() in packages/db/migrations. */
export const WORD_SYNONYMS: Readonly<Record<string, string>> = { جاكيت: 'جاكت' };

export function normalizeArabic(s: string): string {
  const letters = s
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
  return letters
    .split(' ')
    .map((word) => (word.length > 3 && word.startsWith('ال') ? word.slice(2) : word))
    .map((word) => WORD_SYNONYMS[word] ?? word)
    .join(' ');
}

/** The closest size in `values` order that has pieces. On a tie, the larger size wins. */
export function nearestSize(
  values: readonly string[],
  wanted: string,
  counts: ReadonlyMap<string, number>,
): { size: string; count: number } | null {
  const at = values.indexOf(wanted);
  if (at < 0) return null;
  const pick = (i: number) => {
    const size = values[i];
    const count = size === undefined ? 0 : (counts.get(size) ?? 0);
    return count > 0 ? { size: size as string, count } : null;
  };
  for (let d = 0; d < values.length; d++) {
    const found = pick(at + d) ?? pick(at - d);
    if (found) return found;
  }
  return null;
}

/** "38 – 46": the span of the given sizes, in system order. */
export function sizeSpan(system: SizeSystemDef, sizes: readonly string[]): string {
  const unique = [...new Set(sizes)].sort((a, b) => compareSizes(system, a, b));
  return formatRange(unique);
}
