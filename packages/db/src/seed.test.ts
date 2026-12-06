import { eq, count } from 'drizzle-orm';
import { createTestDb, type TestDb } from './test-utils';
import { seed, SHOP_MAPS_URL, type SeedEnv } from './seed';
import { productTypes, sizeSystems, shopSettings, users } from './schema';

const env: SeedEnv = {
  whatsappNumber: '201234567890',
  ownerUsername: 'ibrahim',
  ownerPassword: 'not-a-real-password',
  hashPassword: async (p) => `hashed:${p}`,
};

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

const counts = async () => ({
  systems: (await t.db.select({ n: count() }).from(sizeSystems))[0]!.n,
  types: (await t.db.select({ n: count() }).from(productTypes))[0]!.n,
  settings: (await t.db.select({ n: count() }).from(shopSettings))[0]!.n,
  users: (await t.db.select({ n: count() }).from(users))[0]!.n,
});

test('seeds the real size systems, types, hidden settings and one owner', async () => {
  await seed(t.db, env);
  expect(await counts()).toEqual({ systems: 2, types: 10, settings: 1, users: 1 });

  const shirt = await t.db.query.productTypes.findFirst({
    where: eq(productTypes.key, 'shirt'),
    with: { sizeSystem: true },
  });
  expect([shirt?.sizeSystem.key, shirt?.defaultFrom, shirt?.defaultTo]).toEqual(['numbers', '36', '54']);
  const blazer = await t.db.query.productTypes.findFirst({
    where: eq(productTypes.key, 'blazer'),
    with: { sizeSystem: true },
  });
  expect([blazer?.sizeSystem.key, blazer?.defaultFrom, blazer?.defaultTo]).toEqual(['letters', 'S', '4XL']);
  const jeans = await t.db.query.productTypes.findFirst({ where: eq(productTypes.key, 'jeans') });
  expect([jeans?.defaultFrom, jeans?.defaultTo]).toEqual(['30', '50']);

  const s = await t.db.query.shopSettings.findFirst();
  expect(s?.sitePublic).toBe(false);
  expect(s?.timezone).toBe('Africa/Cairo');
  expect(s?.whatsappNumber).toBe('201234567890');

  const owner = await t.db.query.users.findFirst();
  expect(owner?.role).toBe('OWNER');
  expect(owner?.passwordHash).toBe('hashed:not-a-real-password');
});

test('running it again duplicates nothing and keeps admin edits (Review Focus 3)', async () => {
  await t.db.update(shopSettings).set({ whatsappNumber: '201000000000' });
  await t.db.update(users).set({ passwordHash: 'changed-in-admin' });
  await seed(t.db, env);
  expect(await counts()).toEqual({ systems: 2, types: 10, settings: 1, users: 1 });
  expect((await t.db.query.shopSettings.findFirst())?.whatsappNumber).toBe('201000000000');
  expect((await t.db.query.users.findFirst())?.passwordHash).toBe('changed-in-admin');
});

test("seeds the shop's maps link (NLK-21)", async () => {
  expect(SHOP_MAPS_URL).toBe('https://maps.app.goo.gl/X6q1bvmFgfoCME1Q6');
  await t.db.update(shopSettings).set({ mapsUrl: null });
  await seed(t.db, env);
  expect((await t.db.query.shopSettings.findFirst())?.mapsUrl).toBe(SHOP_MAPS_URL);
});

test('running it again keeps a maps link set in the admin', async () => {
  await t.db.update(shopSettings).set({ mapsUrl: 'https://maps.app.goo.gl/SetInTheAdmin' });
  await seed(t.db, env);
  expect((await t.db.query.shopSettings.findFirst())?.mapsUrl).toBe('https://maps.app.goo.gl/SetInTheAdmin');
});
