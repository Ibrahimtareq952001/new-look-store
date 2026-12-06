import { normalizeArabic, parseCatalogQuery, type Occasion } from '@newlook/core';
import { sql } from 'drizzle-orm';
import { createTestDb, type TestDb } from './test-utils';
import { seed, SHOP_MAPS_URL } from './seed';
import { DEMO, seedDemo, type DemoProduct } from './demo';
import {
  completeTheLook,
  countCatalog,
  getListedProduct,
  getShopInfo,
  isListedCode,
  listCatalog,
  listedCodes,
  newArrivals,
  productTypes,
} from './catalog';
import { products } from './schema';

let t: TestDb;
let codeOf: Map<string, string>;

const listedVariants = (d: DemoProduct) => d.variants.filter((v) => v.ready !== false && v.images > 0);
const available = (v: DemoProduct['variants'][number]) =>
  v.sizes.filter((s) => !(v.soldOut ?? []).includes(s));
const isListed = (d: DemoProduct) =>
  d.visible !== false && listedVariants(d).some((v) => available(v).length > 0);

function expectedFromDemo(f: { occasion?: Occasion; type?: string; size?: string }): string[] {
  return DEMO.filter(
    (d) =>
      isListed(d) &&
      (!f.occasion || d.occasions.includes(f.occasion)) &&
      (!f.type || d.type === f.type) &&
      (!f.size || listedVariants(d).some((v) => available(v).includes(f.size!))),
  )
    .map((d) => d.nameAr)
    .sort();
}

const byName = (nameAr: string) => {
  const code = codeOf.get(nameAr);
  if (!code) throw new Error(`no demo product ${nameAr}`);
  return code;
};
const hiddenCode = () => byName(DEMO.find((d) => d.visible === false)!.nameAr);
const noPhotoCode = () => byName(DEMO.find((d) => d.variants.every((v) => v.ready === false))!.nameAr);
const soldOutColourCode = () =>
  byName(DEMO.find((d) => d.variants.some((v) => v.soldOut?.length === v.sizes.length))!.nameAr);

beforeAll(async () => {
  t = await createTestDb();
  await seed(t.db, {
    whatsappNumber: '201000000000',
    ownerUsername: 'owner',
    ownerPassword: 'not-a-real-password',
    hashPassword: async (p) => `hashed:${p}`,
  });
  await seedDemo(t.db);
  const rows = await t.db.select({ code: products.code, nameAr: products.nameAr }).from(products);
  codeOf = new Map(rows.map((r) => [r.nameAr, r.code]));
});
afterAll(async () => {
  await t.close();
});

test('only listed products show: visible, in stock, with a ready photo', async () => {
  const { items, total } = await listCatalog(t.db, parseCatalogQuery({}, null));
  const codes = items.map((i) => i.code);
  expect(codes).not.toContain(hiddenCode());
  expect(codes).not.toContain(noPhotoCode());
  expect(total).toBe(8);
  expect(total).toBe(DEMO.filter(isListed).length);
});

test('cards carry the span of sizes in stock, the colours with photos, and a cover', async () => {
  const { items } = await listCatalog(t.db, parseCatalogQuery({}, null));
  const shirt = items.find((i) => i.nameAr === 'قميص كلاسيك قطن')!;
  expect(shirt.sizeSpan).toBe('38 – 46');
  expect(shirt.colors.map((c) => c.nameAr)).toEqual(['أبيض', 'سماوي', 'بيج']);
  expect(shirt.coverKey).toMatch(/^demo\/NL-\d{4}-1\.svg$/);
  expect(shirt.price).toBe(950);
  const sweater = items.find((i) => i.nameAr === 'بلوفر تريكو نبيتي')!;
  expect(sweater.price).toBeNull();
});

test('a sold-out colour keeps the product; its span covers the colours in stock', async () => {
  const p = await getListedProduct(t.db, soldOutColourCode());
  expect(p).not.toBeNull();
  expect(p!.variants.some((v) => v.sizes.every((s) => !s.available))).toBe(true);
  expect(p!.variants.map((v) => v.nameAr)).toEqual(['نبيتي', 'كحلي']);
  const { items } = await listCatalog(t.db, parseCatalogQuery({}, null));
  expect(items.find((i) => i.code === soldOutColourCode())!.sizeSpan).toBe('M – 3XL');
});

test('filters and facets', async () => {
  const r = await listCatalog(t.db, parseCatalogQuery({ size: 'XL', type: 'blazer' }, 'WEDDINGS'));
  expect(r.items.map((i) => i.nameAr).sort()).toEqual(
    expectedFromDemo({ occasion: 'WEDDINGS', type: 'blazer', size: 'XL' }),
  );
  expect(r.total).toBe(3);
  // Each facet ignores its own filter: other sizes and other types still count.
  const letters = r.facets.sizes.find((s) => s.systemKey === 'letters')!;
  expect(letters.values.find((v) => v.size === '2XL')!.count).toBeGreaterThan(0);
  expect(letters.values.map((v) => v.size)).toEqual(['S', 'M', 'L', 'XL', '2XL', '3XL']);
  // No shirt or trousers come in XL, so only blazers are left as a type.
  expect(r.facets.types.map((x) => x.key)).toEqual(['blazer']);
  expect(r.facets.colors.map((c) => c.nameAr).sort()).toEqual(['رمادي فحمي', 'كحلي'].sort());
});

test('the count alone matches the listed total, with every filter', async () => {
  for (const query of [{}, { size: ['XL'] }, { type: ['shirt'] }, { q: ['قميص'] }, { size: ['99'] }]) {
    const q = parseCatalogQuery(query, null);
    expect(await countCatalog(t.db, q), JSON.stringify(query)).toBe((await listCatalog(t.db, q)).total);
  }
  expect(await countCatalog(t.db, parseCatalogQuery({ size: ['99'] }, null))).toBe(0);
});

test('a colour filter only matches that colour while it is in stock', async () => {
  const burgundy = await listCatalog(t.db, parseCatalogQuery({ color: '6b1e2e' }, null));
  expect(burgundy.items.map((i) => i.nameAr)).toEqual(['بلوفر تريكو نبيتي']);
});

test('the size facet gives the nearest size for an empty result', async () => {
  const r = await listCatalog(t.db, parseCatalogQuery({ type: 'overcoat', size: '4XL' }, 'WINTER'));
  expect(r.total).toBe(0);
  const letters = r.facets.sizes.find((s) => s.systemKey === 'letters')!;
  expect(letters.values.find((v) => v.size === '3XL')!.count).toBe(1);
  expect(letters.values.find((v) => v.size === '4XL')).toBeUndefined();
});

test.each([['بليزر'], ['البليزر'], ['جاكت'], ['NAVY'], ['nl-0001'], ['قميص']])(
  'search %s finds something (Review Focus 3)',
  async (q) => {
    expect((await listCatalog(t.db, parseCatalogQuery({ q }, null))).total).toBeGreaterThan(0);
  },
);

test('search does not treat % and _ as wildcards', async () => {
  expect((await listCatalog(t.db, parseCatalogQuery({ q: '%' }, null))).total).toBe(0);
  expect((await listCatalog(t.db, parseCatalogQuery({ q: '_' }, null))).total).toBe(0);
});

test('search finds the jacket however it is spelled', async () => {
  for (const q of ['جاكت', 'جاكيت', 'الجاكيت', 'جاكيت جوخ']) {
    const r = await listCatalog(t.db, parseCatalogQuery({ q }, null));
    expect(r.items.map((i) => i.nameAr)).toContain('جاكيت جوخ');
  }
});

test('nl_normalize and normalizeArabic agree', async () => {
  for (const s of [
    'إسْكَارف',
    'جاكيت جوخ',
    'بدلة',
    'مُوَظَّف',
    'البليزر الكحلي',
    'الف',
    '  Navy   BLAZER ',
    'قمـــيص',
    'مستشفى',
  ]) {
    const { rows } = await t.db.execute<{ n: string }>(sql`select nl_normalize(${s}) as n`);
    expect(rows[0]!.n).toBe(normalizeArabic(s));
  }
});

test('price sort puts no-price last; paging is stable', async () => {
  const r = await listCatalog(t.db, parseCatalogQuery({ sort: 'price-asc' }, null), 3);
  expect(r.items).toHaveLength(3);
  expect(r.items.at(-1)!.price).not.toBeNull();
  expect(r.items.map((i) => i.price)).toEqual([...r.items.map((i) => i.price)].sort((a, b) => a! - b!));
  const all = await listCatalog(t.db, parseCatalogQuery({ sort: 'price-asc' }, null), 50);
  expect(all.items.at(-1)!.price).toBeNull();
  const desc = await listCatalog(t.db, parseCatalogQuery({ sort: 'price-desc' }, null), 50);
  expect(desc.items.at(-1)!.price).toBeNull();
  expect(desc.items[0]!.price).toBe(4500);
  const page2 = await listCatalog(t.db, parseCatalogQuery({ sort: 'price-asc', page: '2' }, null), 3);
  expect(page2.items.map((i) => i.code)).toEqual(all.items.slice(3, 6).map((i) => i.code));
});

test('hidden and unknown codes are null', async () => {
  expect(await getListedProduct(t.db, hiddenCode())).toBeNull();
  expect(await getListedProduct(t.db, noPhotoCode())).toBeNull();
  expect(await getListedProduct(t.db, 'NL-9999')).toBeNull();
});

test('the product detail has variants, sizes and photos in order', async () => {
  const p = await getListedProduct(t.db, byName('قميص كلاسيك قطن'));
  expect(p).toMatchObject({
    nameAr: 'قميص كلاسيك قطن',
    materialAr: 'قطن ١٠٠٪',
    price: 950,
    occasions: ['WORK', 'WEDDINGS'],
    type: { key: 'shirt', nameAr: 'قميص' },
  });
  const white = p!.variants[0]!;
  expect(white.nameAr).toBe('أبيض');
  expect(white.sizes.map((s) => s.size)).toEqual(['38', '39', '40', '41', '42', '43', '44', '45', '46']);
  expect(white.sizes.filter((s) => !s.available).map((s) => s.size)).toEqual(['39', '43']);
  expect(white.imageKeys).toHaveLength(4);
  expect(white.imageKeys[0]).toMatch(/-1\.svg$/);
  expect(p!.systemValues[0]).toBe('30');
});

test('new arrivals are the newest listed products', async () => {
  const items = await newArrivals(t.db);
  expect(items.map((i) => i.nameAr)).toEqual([
    'قميص كلاسيك قطن',
    'بلوفر تريكو نبيتي',
    'بليزر كحلي',
    'بليزر رمادي فحمي',
  ]);
});

test('complete the look shares an occasion and skips the same type', async () => {
  const shirt = (await getListedProduct(t.db, byName('قميص كلاسيك قطن')))!;
  const look = await completeTheLook(t.db, shirt);
  expect(look.length).toBeGreaterThan(0);
  expect(look.length).toBeLessThanOrEqual(4);
  expect(look.map((c) => c.code)).not.toContain(shirt.code);
  for (const c of look) expect(expectedFromDemo({ type: 'shirt' })).not.toContain(c.nameAr);
});

test('shop info and listed codes', async () => {
  const shop = await getShopInfo(t.db);
  expect(shop).toMatchObject({
    whatsappNumber: '201000000000',
    addressAr: 'العجمي – الهانوفيل، شارع رضوان',
    mapsUrl: SHOP_MAPS_URL,
    openingHours: { daily: { open: '12:00', close: '24:00' } },
    timezone: 'Africa/Cairo',
  });
  const codes = await listedCodes(t.db);
  expect(codes).toHaveLength(8);
  expect(codes.map((c) => c.code)).not.toContain(hiddenCode());
  expect(codes[0]!.updatedAt).toBeInstanceOf(Date);
});

test('size facets carry the whole system order, for the nearest-size link', async () => {
  const { total, facets } = await listCatalog(
    t.db,
    parseCatalogQuery({ type: 'overcoat', size: '4XL' }, 'WINTER'),
  );
  expect(total).toBe(0);
  const letters = facets.sizes.find((s) => s.systemKey === 'letters')!;
  expect(letters.allValues).toEqual(['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL']);
  expect(letters.values.find((v) => v.size === '3XL')?.count).toBeGreaterThan(0);
  expect(letters.values.map((v) => v.size)).not.toContain('4XL');
});

test('product types, for chip labels even when a type has nothing in stock', async () => {
  const types = await productTypes(t.db);
  expect(types).toContainEqual({ key: 'overcoat', nameAr: 'بالطو', nameEn: 'Overcoat' });
});

test('a code typed into search is listed only when the product page would show', async () => {
  expect(await isListedCode(t.db, byName('قميص كلاسيك قطن'))).toBe(true);
  expect(await isListedCode(t.db, hiddenCode())).toBe(false);
  expect(await isListedCode(t.db, noPhotoCode())).toBe(false);
  expect(await isListedCode(t.db, 'NL-9999')).toBe(false);
});

test('seeding the demo twice adds nothing; extra products are for paging', async () => {
  await seedDemo(t.db);
  expect((await listCatalog(t.db, parseCatalogQuery({}, null))).total).toBe(8);
  await seedDemo(t.db, 3);
  expect((await listCatalog(t.db, parseCatalogQuery({}, null))).total).toBe(11);
});
