import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './test-utils';
import { products, variants, variantSizes, productTypes, sizeSystems } from './schema';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

async function makeType() {
  const [sys] = await t.db
    .insert(sizeSystems)
    .values({ key: 'letters', nameAr: 'حروف', nameEn: 'Letters', kind: 'letters', values: ['M', 'L', 'XL'] })
    .returning();
  const [type] = await t.db
    .insert(productTypes)
    .values({
      key: 'blazer',
      nameAr: 'بليزر',
      nameEn: 'Blazer',
      sizeSystemId: sys!.id,
      defaultFrom: 'M',
      defaultTo: 'XL',
    })
    .returning();
  return { sys: sys!, type: type! };
}

test('a product with 2 colours and 3 sizes each reads back whole; price can be null', async () => {
  const { sys, type } = await makeType();
  const [p] = await t.db
    .insert(products)
    .values({
      nameAr: 'بليزر كحلي',
      typeId: type.id,
      sizeSystemId: sys.id,
      rangeFrom: 'M',
      rangeTo: 'XL',
      price: null,
    })
    .returning();
  for (const [i, colour] of ['كحلي', 'أسود'].entries()) {
    const [v] = await t.db
      .insert(variants)
      .values({ productId: p!.id, colorNameAr: colour, colorHex: '#26324A', position: i })
      .returning();
    await t.db
      .insert(variantSizes)
      .values(['M', 'L', 'XL'].map((size) => ({ variantId: v!.id, size, available: true })));
  }
  const read = await t.db.query.products.findFirst({
    where: eq(products.id, p!.id),
    with: { variants: { with: { sizes: true } } },
  });
  expect(read?.price).toBeNull();
  expect(read?.variants).toHaveLength(2);
  expect(read?.variants.flatMap((v) => v.sizes)).toHaveLength(6);
  expect(read?.code).toMatch(/^NL-\d{4,}$/);
});

test('product codes come from a sequence and never repeat', async () => {
  const { sys, type } = await makeType().catch(async () => {
    const sys = (await t.db.query.sizeSystems.findFirst())!;
    const type = (await t.db.query.productTypes.findFirst())!;
    return { sys, type };
  });
  const rows = await t.db
    .insert(products)
    .values(
      [1, 2, 3].map((n) => ({
        nameAr: `قطعة ${n}`,
        typeId: type.id,
        sizeSystemId: sys.id,
        rangeFrom: 'M',
        rangeTo: 'L',
      })),
    )
    .returning({ code: products.code });
  expect(new Set(rows.map((r) => r.code)).size).toBe(3);
});

test('the same size twice on one colour is refused', async () => {
  const v = (await t.db.query.variants.findFirst())!;
  await expect(
    t.db.insert(variantSizes).values({ variantId: v.id, size: 'M', available: false }),
  ).rejects.toThrow();
});
