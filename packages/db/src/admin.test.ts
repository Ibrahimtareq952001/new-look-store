import { randomBytes, randomUUID } from 'node:crypto';
import {
  imageKeyOf,
  isStale,
  parseCatalogQuery,
  validateProductForm,
  NUMBERS,
  AI_QUEUE_STALL_MS,
  type ProductDraft,
} from '@newlook/core';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { createTestDb, type TestDb } from './test-utils';
import { seed } from './seed';
import { arabicFingerprint } from './fingerprint';
import { setStyleResult } from './ai';
import { countCatalog, getListedProduct, isListedCode } from './catalog';
import {
  addImages,
  addVariant,
  closeUser,
  confirmTranslation,
  countListedProducts,
  countWalkIns,
  createProduct,
  createSizeSystem,
  createUser,
  deleteImage,
  deleteVariant,
  ForbiddenError,
  getAdminProduct,
  getSettings,
  LastColourError,
  listAdminProducts,
  listProductTypes,
  listSizeSystems,
  listUsers,
  logWalkIn,
  NotFoundError,
  NotSellableError,
  OwnerAccountError,
  PhotoLimitError,
  reorderImages,
  retryStyle,
  saveTranslation,
  setPassword,
  setProductFlags,
  setSizeAvailable,
  setUseOriginal,
  TranslationChangedError,
  undoWalkIn,
  updateProduct,
  updateSettings,
  UploadNotFoundError,
  type Actor,
  type ProductEdits,
} from './admin';
import { auditLogs, productImages, products, sessions, uploads, users, variants, walkInLogs } from './schema';

let t: TestDb;
let owner: Actor;
let editor: Actor;
let other: Actor;

beforeAll(async () => {
  t = await createTestDb();
  await seed(t.db, {
    whatsappNumber: '201000000000',
    ownerUsername: 'owner',
    ownerPassword: 'not-a-real-password',
    hashPassword: async (p) => `hashed:${p}`,
  });
  const [o] = await t.db.select().from(users).where(eq(users.username, 'owner'));
  owner = { id: o!.id, role: 'OWNER' };
  const added = await t.db
    .insert(users)
    .values([
      { username: 'abdelrahman', name: 'عبدالرحمن', role: 'EDITOR', passwordHash: 'hashed:editor' },
      { username: 'tarek', name: 'الحاج طارق', role: 'EDITOR', passwordHash: 'hashed:other' },
    ])
    .returning();
  editor = { id: added[0]!.id, role: 'EDITOR' };
  other = { id: added[1]!.id, role: 'EDITOR' };
});
afterAll(async () => {
  await t.close();
});

// ── helpers ──

async function fakeUploads(db: TestDb['db'], actor: Actor, n: number): Promise<string[]> {
  const rows = await db
    .insert(uploads)
    .values(
      Array.from({ length: n }, () => {
        const k = randomBytes(6).toString('hex');
        return {
          userId: actor.id,
          originalKey: `o/${k}.jpg`,
          publicKey: `p/${k}.webp`,
          width: 800,
          height: 1000,
        };
      }),
    )
    .returning({ id: uploads.id });
  return rows.map((r) => r.id);
}

/** A white shirt, through the same form rules the admin uses. */
function draft(
  o: { uploadIds?: string[]; available?: string[]; range?: [string, string]; nameAr?: string } = {},
): ProductDraft {
  const result = validateProductForm(
    {
      nameAr: o.nameAr ?? 'قميص تجربة',
      descriptionAr: '',
      materialAr: '',
      nameEn: '',
      descriptionEn: '',
      materialEn: '',
      typeKey: 'shirt',
      occasions: ['WORK'],
      colour: { nameAr: 'أبيض', nameEn: '', hex: '#F4F2EC' },
      uploadIds: o.uploadIds ?? [],
      system: { key: NUMBERS.key, values: [...NUMBERS.values] },
      rangeFrom: o.range?.[0] ?? '38',
      rangeTo: o.range?.[1] ?? '46',
      available: o.available ?? ['40'],
      price: '',
      isNew: true,
    },
    'hidden',
  );
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
}

async function publishedProduct(available: string[], range?: [string, string]) {
  const up = await fakeUploads(t.db, editor, 1);
  return createProduct(t.db, editor, draft({ uploadIds: up, available, range }), 'publish');
}

/** The product's current values, as updateProduct takes them. */
async function edits(code: string): Promise<ProductEdits> {
  const p = (await getAdminProduct(t.db, code))!;
  return {
    nameAr: p.nameAr,
    descriptionAr: p.descriptionAr,
    materialAr: p.materialAr,
    nameEn: p.nameEn,
    descriptionEn: p.descriptionEn,
    materialEn: p.materialEn,
    typeKey: p.typeKey,
    occasions: p.occasions,
    systemKey: p.systemKey,
    rangeFrom: p.rangeFrom,
    rangeTo: p.rangeTo,
    price: p.price,
    isNew: p.isNew,
    isVisible: p.isVisible,
  };
}

const auditRows = (entityId: string, action: string) =>
  t.db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, entityId), eq(auditLogs.action, action)))
    .orderBy(asc(auditLogs.createdAt));

/** The database's clock: created_at comes from it, and Node's clock can be a few ms apart. */
const dbNow = async () =>
  new Date((await t.db.execute<{ now: Date }>(sql`SELECT now() AS now`)).rows[0]!.now);

const auditCount = async () => (await t.db.select({ n: sql<number>`count(*)::int` }).from(auditLogs))[0]!.n;

// ── products ──

test('a published product with one colour shows on the site; a hidden one does not', async () => {
  const up = await fakeUploads(t.db, editor, 2);
  const { code } = await createProduct(
    t.db,
    editor,
    draft({ uploadIds: up, available: ['40', '42'] }),
    'publish',
  );
  expect(code).toMatch(/^NL-\d{4}$/);
  expect(await isListedCode(t.db, code)).toBe(true);
  const hidden = await createProduct(t.db, editor, draft({ uploadIds: [] }), 'hidden');
  expect(await isListedCode(t.db, hidden.code)).toBe(false);
  expect(await t.db.select().from(uploads).where(inArray(uploads.id, up))).toEqual([]);
  const p = (await getAdminProduct(t.db, code))!;
  expect(p.variants[0]!.images.map((i) => i.position)).toEqual([0, 1]);
  expect(p.variants[0]!.images.every((i) => i.publicKey?.startsWith('p/'))).toBe(true);
});

test('a save sent again with the same key (its answer was lost) gets the same answer and adds nothing', async () => {
  const up = await fakeUploads(t.db, editor, 1);
  const key = randomUUID();
  const first = await createProduct(t.db, editor, draft({ uploadIds: up }), 'publish', key);
  // The photos were used by the first save: without the key this retry would fail for good.
  expect(await createProduct(t.db, editor, draft({ uploadIds: up }), 'publish', key)).toEqual(first);

  const hidden = { nameAr: 'قميص تجربة بمفتاح' };
  const k2 = randomUUID();
  const a = await createProduct(t.db, editor, draft(hidden), 'hidden', k2);
  expect(await createProduct(t.db, editor, draft(hidden), 'hidden', k2)).toEqual(a);
  const named = await t.db.select().from(products).where(eq(products.nameAr, hidden.nameAr));
  expect(named).toHaveLength(1);

  const k3 = randomUUID();
  const colour = { nameAr: 'رمادي', nameEn: null, hex: '#808080' };
  const v = await addVariant(t.db, editor, first.code, colour, [], ['40'], k3);
  expect(await addVariant(t.db, editor, first.code, colour, [], ['40'], k3)).toEqual(v);
  expect((await getAdminProduct(t.db, first.code))!.variants).toHaveLength(2);

  const k4 = randomUUID();
  const more = await fakeUploads(t.db, editor, 1);
  await addImages(t.db, editor, v.variantId, more, k4);
  expect(await addImages(t.db, editor, v.variantId, more, k4)).toEqual({ code: first.code });

  // A key belongs to the person who sent it.
  await expect(createProduct(t.db, owner, draft(hidden), 'hidden', k2)).resolves.not.toEqual(a);
});

test("someone else's upload can't be attached", async () => {
  const theirs = await fakeUploads(t.db, owner, 1);
  await expect(createProduct(t.db, editor, draft({ uploadIds: theirs }), 'publish')).rejects.toThrow(
    UploadNotFoundError,
  );
  expect(await t.db.select().from(uploads).where(inArray(uploads.id, theirs))).toHaveLength(1);
});

test('closing the last size hides the product; setting the same state twice changes nothing', async () => {
  const { code } = await publishedProduct(['42']);
  const v = (await getAdminProduct(t.db, code))!.variants[0]!;
  // The product's code comes back, so the caller knows which site page to warm.
  expect(await setSizeAvailable(t.db, editor, v.id, '42', false)).toEqual({ code });
  expect(await setSizeAvailable(t.db, editor, v.id, '42', false)).toEqual({ code });
  expect(await isListedCode(t.db, code)).toBe(false);
  await setSizeAvailable(t.db, owner, v.id, '42', true);
  expect(await isListedCode(t.db, code)).toBe(true);
  const rows = await auditRows(code, 'size.set');
  expect(rows.map((r) => r.diff)).toEqual([
    { variantId: v.id, size: '42', available: [true, false] },
    { variantId: v.id, size: '42', available: [false, true] },
  ]);
});

test('a second colour gets its own sizes from the product range', async () => {
  const { code } = await publishedProduct(['40']);
  await addVariant(
    t.db,
    editor,
    code,
    { nameAr: 'بيج', nameEn: 'Beige', hex: '#D9C9A8' },
    await fakeUploads(t.db, editor, 1),
    ['39'],
  );
  const p = (await getAdminProduct(t.db, code))!;
  expect(p.variants.map((v) => v.nameAr)).toEqual(['أبيض', 'بيج']);
  expect(p.variants[1]!.sizes.filter((s) => s.available).map((s) => s.size)).toEqual(['39']);
  expect(p.variants[1]!.sizes.map((s) => s.size)).toEqual(p.variants[0]!.sizes.map((s) => s.size));
});

test('a range change keeps the sizes that stay; sizes it adds start closed', async () => {
  const { code } = await publishedProduct(['40', '42'], ['40', '42']); // 40 open, 41 closed, 42 open
  await updateProduct(t.db, editor, code, { ...(await edits(code)), rangeFrom: '41', rangeTo: '42' });
  await updateProduct(t.db, editor, code, { ...(await edits(code)), rangeFrom: '39', rangeTo: '43' });
  const sizes = (await getAdminProduct(t.db, code))!.variants[0]!.sizes;
  expect(sizes).toEqual([
    { size: '39', available: false },
    { size: '40', available: false },
    { size: '41', available: false },
    { size: '42', available: true },
    { size: '43', available: false },
  ]);
});

test('a range change reaches every colour, and an update recomputes the translation status', async () => {
  const { code } = await publishedProduct(['40']);
  await addVariant(t.db, editor, code, { nameAr: 'كحلي', nameEn: 'Navy', hex: '#1F2A44' }, [], ['44']);
  await updateProduct(t.db, editor, code, { ...(await edits(code)), rangeFrom: '40', rangeTo: '42' });
  const p = (await getAdminProduct(t.db, code))!;
  expect(p.variants.map((v) => v.sizes.map((s) => s.size))).toEqual([
    ['40', '41', '42'],
    ['40', '41', '42'],
  ]);
  expect(p.translationStatus).toBe('MISSING'); // no English name, white has no English name
  await updateProduct(t.db, editor, code, { ...(await edits(code)), nameEn: 'Test shirt' });
  expect((await getAdminProduct(t.db, code))!.translationStatus).toBe('MISSING'); // white still
});

test("the main save also keeps the colours' English names, and completes the status", async () => {
  const { code } = await publishedProduct(['40']);
  const white = (await getAdminProduct(t.db, code))!.variants[0]!;
  await updateProduct(t.db, editor, code, {
    ...(await edits(code)),
    nameEn: 'Test shirt',
    colours: [{ variantId: white.id, nameEn: 'White' }],
  });
  const [v] = await t.db.select().from(variants).where(eq(variants.id, white.id));
  expect(v!.colorNameEn).toBe('White');
  expect((await getAdminProduct(t.db, code))!.translationStatus).toBe('COMPLETE');
  // Only the names changed: one audit row holds both.
  const [row] = (await auditRows(code, 'product.update')).slice(-1);
  expect(row!.diff).toMatchObject({ nameEn: [null, 'Test shirt'], 'colour:أبيض': [null, 'White'] });
});

test('turning "ظاهر" on needs what publishing needs: a photo, then an available size', async () => {
  const bare = await createProduct(t.db, editor, draft({ uploadIds: [] }), 'hidden');
  const show = async (code: string) =>
    updateProduct(t.db, editor, code, { ...(await edits(code)), isVisible: true });
  await expect(show(bare.code)).rejects.toMatchObject({ name: 'NotSellableError', reason: 'photo' });
  expect((await getAdminProduct(t.db, bare.code))!.isVisible).toBe(false);
  await expect(setProductFlags(t.db, editor, bare.code, { isVisible: true })).rejects.toMatchObject({
    reason: 'photo',
  });
  expect((await getAdminProduct(t.db, bare.code))!.isVisible).toBe(false);

  const closed = await createProduct(
    t.db,
    editor,
    draft({ uploadIds: await fakeUploads(t.db, editor, 1), available: [] }),
    'hidden',
  );
  await expect(show(closed.code)).rejects.toThrow(NotSellableError);
  await expect(show(closed.code)).rejects.toMatchObject({ reason: 'size' });
  expect((await getAdminProduct(t.db, closed.code))!.isVisible).toBe(false);

  const ready = await createProduct(
    t.db,
    editor,
    draft({ uploadIds: await fakeUploads(t.db, editor, 1), available: ['40'] }),
    'hidden',
  );
  await show(ready.code);
  expect(await isListedCode(t.db, ready.code)).toBe(true);
});

test('an unknown product is null', async () => {
  expect(await getAdminProduct(t.db, 'NL-9999')).toBeNull();
});

// ── colours ──

test("the last colour can't be deleted", async () => {
  const { code } = await publishedProduct(['40']);
  const v = (await getAdminProduct(t.db, code))!.variants[0]!;
  await expect(deleteVariant(t.db, editor, v.id)).rejects.toThrow(LastColourError);
  expect((await getAdminProduct(t.db, code))!.variants).toHaveLength(1);
});

test('deleting a colour hides it from the admin and the site but keeps its photos', async () => {
  const { code } = await publishedProduct(['40']);
  const oliveUploads = await fakeUploads(t.db, editor, 2);
  const { variantId } = await addVariant(
    t.db,
    editor,
    code,
    { nameAr: 'زيتي', nameEn: 'Olive', hex: '#556B2F' },
    oliveUploads,
    ['42'],
  );
  const before = await t.db.select().from(productImages).where(eq(productImages.variantId, variantId));
  expect(before).toHaveLength(2);
  expect(await countCatalog(t.db, parseCatalogQuery({ color: '556b2f' }, null))).toBe(1);

  await deleteVariant(t.db, editor, variantId);

  expect((await getAdminProduct(t.db, code))!.variants.map((v) => v.nameAr)).toEqual(['أبيض']);
  expect((await getListedProduct(t.db, code))!.variants.map((v) => v.nameAr)).toEqual(['أبيض']);
  expect(await countCatalog(t.db, parseCatalogQuery({ color: '556b2f' }, null))).toBe(0);
  const after = await t.db.select().from(productImages).where(eq(productImages.variantId, variantId));
  expect(after.map((i) => i.originalKey).sort()).toEqual(before.map((i) => i.originalKey).sort());
  const [row] = await t.db.select().from(variants).where(eq(variants.id, variantId));
  expect(row!.deletedAt).toBeInstanceOf(Date);

  // The only colour left has every size closed: the product is no longer sellable.
  const white = (await getAdminProduct(t.db, code))!.variants[0]!;
  await setSizeAvailable(t.db, editor, white.id, '40', false);
  expect(await isListedCode(t.db, code)).toBe(false);
  expect(
    (await listAdminProducts(t.db, code)).find((r) => r.code === code)!.variants.map((v) => v.nameAr),
  ).toEqual(['أبيض']);
});

// ── photos ──

test('a ninth photo is refused', async () => {
  const up = await fakeUploads(t.db, editor, 8);
  const { code } = await createProduct(t.db, editor, draft({ uploadIds: up }), 'publish');
  const v = (await getAdminProduct(t.db, code))!.variants[0]!;
  const ninth = await fakeUploads(t.db, editor, 1);
  await expect(addImages(t.db, editor, v.id, ninth)).rejects.toThrow(PhotoLimitError);
  await expect(
    createProduct(t.db, editor, draft({ uploadIds: await fakeUploads(t.db, editor, 9) }), 'publish'),
  ).rejects.toThrow(PhotoLimitError);
});

test('reordering photos changes the cover; deleting one keeps the rest', async () => {
  const up = await fakeUploads(t.db, editor, 3);
  const { code } = await createProduct(t.db, editor, draft({ uploadIds: up }), 'publish');
  const imgs = (await getAdminProduct(t.db, code))!.variants[0]!.images;
  const vId = (await getAdminProduct(t.db, code))!.variants[0]!.id;
  await reorderImages(t.db, editor, vId, [imgs[2]!.id, imgs[0]!.id, imgs[1]!.id]);
  const row = (await listAdminProducts(t.db, code)).find((r) => r.code === code)!;
  expect(row.coverKey).toBe(imgs[2]!.publicKey);
  await expect(reorderImages(t.db, editor, vId, [imgs[0]!.id])).rejects.toThrow();
  await deleteImage(t.db, editor, imgs[0]!.id);
  expect((await getAdminProduct(t.db, code))!.variants[0]!.images.map((i) => i.id)).toEqual([
    imgs[2]!.id,
    imgs[1]!.id,
  ]);
});

test('deleting a photo is soft, like a colour: gone from the admin and the site, its row and original kept', async () => {
  const { code } = await createProduct(
    t.db,
    editor,
    draft({ uploadIds: await fakeUploads(t.db, editor, 2) }),
    'publish',
  );
  const v = (await getAdminProduct(t.db, code))!.variants[0]!;
  const [first, second] = v.images;
  const [before] = await t.db.select().from(productImages).where(eq(productImages.id, first!.id));

  await deleteImage(t.db, editor, first!.id);

  const [after] = await t.db.select().from(productImages).where(eq(productImages.id, first!.id));
  expect(after).toMatchObject({ originalKey: before!.originalKey, processedKey: before!.processedKey });
  expect(after!.deletedAt).toBeInstanceOf(Date);
  expect((await getAdminProduct(t.db, code))!.variants[0]!.images.map((i) => i.id)).toEqual([second!.id]);
  expect((await getListedProduct(t.db, code))!.variants[0]!.imageKeys).toEqual([second!.publicKey]);
  expect((await listAdminProducts(t.db, code)).find((r) => r.code === code)!.coverKey).toBe(
    second!.publicKey,
  );
  // Only live photos count: the limit, the order, and a second delete of the same photo.
  await addImages(t.db, editor, v.id, await fakeUploads(t.db, editor, 7));
  const live = (await getAdminProduct(t.db, code))!.variants[0]!.images.map((i) => i.id);
  expect(live).toHaveLength(8);
  await reorderImages(t.db, editor, v.id, [...live].reverse());
  await expect(deleteImage(t.db, editor, first!.id)).rejects.toThrow(NotFoundError);
});

test("photo and colour writes answer with the product's code, the site page to warm", async () => {
  const { code } = await publishedProduct(['40']);
  const v = (await getAdminProduct(t.db, code))!.variants[0]!;
  expect(await addImages(t.db, editor, v.id, await fakeUploads(t.db, editor, 2))).toEqual({ code });
  const imgs = (await getAdminProduct(t.db, code))!.variants[0]!.images;
  expect(
    await reorderImages(
      t.db,
      editor,
      v.id,
      [...imgs].reverse().map((i) => i.id),
    ),
  ).toEqual({ code });
  expect(await deleteImage(t.db, editor, imgs[0]!.id)).toEqual({ code });
  const { variantId } = await addVariant(
    t.db,
    editor,
    code,
    { nameAr: 'أسود', nameEn: null, hex: '#1C1C1C' },
    [],
    [],
  );
  expect(await deleteVariant(t.db, editor, variantId)).toEqual({ code });
});

// ── translation ──

test('saving the translation writes only the English fields and completes the status', async () => {
  const { code } = await publishedProduct(['40']);
  const p = (await getAdminProduct(t.db, code))!;
  expect(p.translationStatus).toBe('MISSING');
  const english = { nameEn: ' Classic shirt ', descriptionEn: '', materialEn: '' };
  await saveTranslation(t.db, editor, code, {
    ...english,
    colours: [{ variantId: p.variants[0]!.id, nameEn: 'White' }],
  });
  const after = (await getAdminProduct(t.db, code))!;
  expect(after).toMatchObject({
    nameEn: 'Classic shirt',
    descriptionEn: null,
    materialEn: null,
    nameAr: p.nameAr,
    price: p.price,
    isVisible: true,
    translationStatus: 'COMPLETE',
  });
  expect(after.variants[0]!.nameEn).toBe('White');

  // A colour of another product is not this product's to translate.
  const other = await publishedProduct(['40']);
  const foreign = (await getAdminProduct(t.db, other.code))!.variants[0]!.id;
  await expect(
    saveTranslation(t.db, editor, code, { ...english, colours: [{ variantId: foreign, nameEn: 'X' }] }),
  ).rejects.toThrow(NotFoundError);
  expect((await getAdminProduct(t.db, other.code))!.variants[0]!.nameEn).toBeNull();
});

// ── where the English came from ──

const translateAll = async (code: string) => {
  const p = (await getAdminProduct(t.db, code))!;
  await saveTranslation(t.db, editor, code, {
    nameEn: 'Test shirt',
    descriptionEn: '',
    materialEn: '',
    colours: [{ variantId: p.variants[0]!.id, nameEn: 'White' }],
  });
};
const sourceOf = async (code: string) =>
  (await t.db.select().from(products).where(eq(products.code, code)))[0]!;

test('saving a translation records what it was translated from', async () => {
  const { code } = await publishedProduct(['40']);
  await translateAll(code);
  const row = await sourceOf(code);
  expect(row.nameEnFrom).toBe(arabicFingerprint(row.nameAr));
  expect(row.descriptionEnFrom).toBeNull();
  const [v] = await t.db.select().from(variants).where(eq(variants.productId, row.id));
  expect(v!.colorNameEnFrom).toBe(arabicFingerprint(v!.colorNameAr));
});

test('changing only the Arabic afterwards keeps the record', async () => {
  const { code } = await publishedProduct(['40']);
  await translateAll(code);
  const before = await sourceOf(code);
  await updateProduct(t.db, editor, code, { ...(await edits(code)), nameAr: 'قميص جديد' });
  const after = await sourceOf(code);
  expect(after.nameEnFrom).toBe(before.nameEnFrom);
  expect(isStale(after.nameEn, after.nameEnFrom, arabicFingerprint(after.nameAr))).toBe(true);
});

test('editing Arabic and English together records the new Arabic', async () => {
  const { code } = await publishedProduct(['40']);
  await translateAll(code);
  await updateProduct(t.db, editor, code, {
    ...(await edits(code)),
    nameAr: 'قميص تاني',
    nameEn: 'Another shirt',
  });
  const row = await sourceOf(code);
  expect(row.nameEnFrom).toBe(arabicFingerprint('قميص تاني'));
});

test("a colour's English name records its Arabic name", async () => {
  const { code } = await publishedProduct(['40']);
  const { variantId } = await addVariant(
    t.db,
    editor,
    code,
    { nameAr: 'كحلي', nameEn: 'Navy', hex: '#1B2A41' },
    [],
    [],
  );
  const [v] = await t.db.select().from(variants).where(eq(variants.id, variantId));
  expect(v!.colorNameEnFrom).toBe(arabicFingerprint('كحلي'));
});

test('creating a product records the Arabic behind its English description and material', async () => {
  const base = draft();
  const { code } = await createProduct(
    t.db,
    editor,
    {
      ...base,
      nameEn: 'Test shirt',
      descriptionAr: 'قماش ناعم',
      descriptionEn: 'Soft fabric',
      materialAr: 'قطن',
      materialEn: 'Cotton',
    },
    'hidden',
  );
  const row = await sourceOf(code);
  expect(row.nameEnFrom).toBe(arabicFingerprint(row.nameAr));
  expect(row.descriptionEnFrom).toBe(arabicFingerprint('قماش ناعم'));
  expect(row.materialEnFrom).toBe(arabicFingerprint('قطن'));

  // English left empty: nothing was translated, so no record.
  const bare = await createProduct(
    t.db,
    editor,
    { ...base, descriptionAr: 'قماش ناعم', materialAr: 'قطن' },
    'hidden',
  );
  const none = await sourceOf(bare.code);
  expect(none.descriptionEnFrom).toBeNull();
  expect(none.materialEnFrom).toBeNull();
});

test("creating a product records the Arabic behind its first colour's English name", async () => {
  const base = draft();
  const { code } = await createProduct(
    t.db,
    editor,
    { ...base, colour: { ...base.colour, nameEn: 'White' } },
    'hidden',
  );
  const row = await sourceOf(code);
  const [v] = await t.db.select().from(variants).where(eq(variants.productId, row.id));
  expect(v!.colorNameEn).toBe('White');
  expect(v!.colorNameEnFrom).toBe(arabicFingerprint('أبيض'));

  const bare = await sourceOf((await createProduct(t.db, editor, base, 'hidden')).code);
  const [bv] = await t.db.select().from(variants).where(eq(variants.productId, bare.id));
  expect(bv!.colorNameEnFrom).toBeNull();
});

test("the edit form's colours record the Arabic name, and keep the record when only the Arabic changes", async () => {
  const { code } = await publishedProduct(['40']);
  const colourRow = async () => {
    const row = await sourceOf(code);
    return (await t.db.select().from(variants).where(eq(variants.productId, row.id)))[0]!;
  };
  const id = (await colourRow()).id;
  await updateProduct(t.db, editor, code, {
    ...(await edits(code)),
    colours: [{ variantId: id, nameEn: 'White' }],
  });
  const first = await colourRow();
  expect(first.colorNameEnFrom).toBe(arabicFingerprint(first.colorNameAr));

  // Only the Arabic changes (straight in the database; updateProduct edits no colour's Arabic): the record stays.
  await t.db.update(variants).set({ colorNameAr: 'أبيض ناصع' }).where(eq(variants.id, id));
  await updateProduct(t.db, editor, code, {
    ...(await edits(code)),
    colours: [{ variantId: id, nameEn: 'White' }],
  });
  const after = await colourRow();
  expect(after.colorNameEnFrom).toBe(first.colorNameEnFrom);
  expect(isStale(after.colorNameEn, after.colorNameEnFrom, arabicFingerprint(after.colorNameAr))).toBe(true);

  // Changing the English now records the current Arabic.
  await updateProduct(t.db, editor, code, {
    ...(await edits(code)),
    colours: [{ variantId: id, nameEn: 'Snow white' }],
  });
  const renewed = await colourRow();
  expect(renewed.colorNameEnFrom).toBe(arabicFingerprint('أبيض ناصع'));
});

// ── the translation is older than its Arabic (STALE, NLK-101 part 2) ──

/** Translated in full: the name, the description, the material and the colour. */
const translateEverything = async (code: string) => {
  const p = (await getAdminProduct(t.db, code))!;
  await updateProduct(t.db, editor, code, {
    ...(await edits(code)),
    descriptionAr: 'قماش ناعم',
    materialAr: 'قطن',
  });
  await saveTranslation(t.db, editor, code, {
    nameEn: 'Test shirt',
    descriptionEn: 'Soft fabric',
    materialEn: 'Cotton',
    colours: [{ variantId: p.variants[0]!.id, nameEn: 'White' }],
  });
  return p.variants[0]!.id;
};
const statusOf = async (code: string) => ({
  read: (await getAdminProduct(t.db, code))!.translationStatus,
  list: (await listAdminProducts(t.db, code))[0]!.translationStatus,
  stored: (await sourceOf(code)).translationStatus,
});

test('after changing only the Arabic name, the product is STALE and only its name is', async () => {
  const { code } = await publishedProduct(['40']);
  await translateEverything(code);
  expect(await statusOf(code)).toEqual({ read: 'COMPLETE', list: 'COMPLETE', stored: 'COMPLETE' });
  await updateProduct(t.db, editor, code, { ...(await edits(code)), nameAr: 'قميص جديد' });
  const p = (await getAdminProduct(t.db, code))!;
  expect(p.staleFields).toEqual(['nameEn']);
  expect(p.variants.map((v) => v.stale)).toEqual([false]);
  expect(await statusOf(code)).toEqual({ read: 'STALE', list: 'STALE', stored: 'STALE' });
});

test('a colour whose Arabic name changed is flagged, even with no write since', async () => {
  const { code } = await publishedProduct(['40']);
  const id = await translateEverything(code);
  // No screen edits a colour's Arabic name yet: straight in the database, so nothing refreshed the stored status.
  await t.db.update(variants).set({ colorNameAr: 'أبيض ناصع' }).where(eq(variants.id, id));
  const p = (await getAdminProduct(t.db, code))!;
  expect(p.variants.map((v) => v.stale)).toEqual([true]);
  expect(p.staleFields).toEqual([]);
  expect((await statusOf(code)).read).toBe('STALE');
  expect((await statusOf(code)).list).toBe('STALE');
});

test('MISSING wins over STALE', async () => {
  const { code } = await publishedProduct(['40']);
  await translateEverything(code);
  await updateProduct(t.db, editor, code, {
    ...(await edits(code)),
    nameAr: 'قميص جديد',
    materialEn: null,
  });
  const p = (await getAdminProduct(t.db, code))!;
  expect(p.staleFields).toEqual(['nameEn']);
  expect(await statusOf(code)).toEqual({ read: 'MISSING', list: 'MISSING', stored: 'MISSING' });
});

test('saving with no change keeps it STALE', async () => {
  const { code } = await publishedProduct(['40']);
  const id = await translateEverything(code);
  await updateProduct(t.db, editor, code, { ...(await edits(code)), nameAr: 'قميص جديد' });
  const audits = await auditCount();
  await saveTranslation(t.db, editor, code, {
    nameEn: 'Test shirt',
    descriptionEn: 'Soft fabric',
    materialEn: 'Cotton',
    colours: [{ variantId: id, nameEn: 'White' }],
  });
  await updateProduct(t.db, editor, code, await edits(code));
  expect(await auditCount()).toBe(audits);
  expect((await getAdminProduct(t.db, code))!.staleFields).toEqual(['nameEn']);
  expect(await statusOf(code)).toEqual({ read: 'STALE', list: 'STALE', stored: 'STALE' });
});

test('a new English text clears its own field; the same English leaves it stale', async () => {
  const { code } = await publishedProduct(['40']);
  const id = await translateEverything(code);
  await updateProduct(t.db, editor, code, {
    ...(await edits(code)),
    nameAr: 'قميص جديد',
    descriptionAr: 'قماش ناعم جدًا',
  });
  expect((await getAdminProduct(t.db, code))!.staleFields).toEqual(['nameEn', 'descriptionEn']);
  await saveTranslation(t.db, editor, code, {
    nameEn: 'New shirt',
    descriptionEn: 'Soft fabric',
    materialEn: 'Cotton',
    colours: [{ variantId: id, nameEn: 'White' }],
  });
  expect((await getAdminProduct(t.db, code))!.staleFields).toEqual(['descriptionEn']);
  expect((await statusOf(code)).stored).toBe('STALE');
  await saveTranslation(t.db, editor, code, {
    nameEn: 'New shirt',
    descriptionEn: 'Very soft fabric',
    materialEn: 'Cotton',
    colours: [{ variantId: id, nameEn: 'White' }],
  });
  expect((await getAdminProduct(t.db, code))!.staleFields).toEqual([]);
  expect(await statusOf(code)).toEqual({ read: 'COMPLETE', list: 'COMPLETE', stored: 'COMPLETE' });
});

test('"الترجمة لسه صح" records the Arabic now for every stale field, and changes no text', async () => {
  const { code } = await publishedProduct(['40']);
  const id = await translateEverything(code);
  await updateProduct(t.db, editor, code, {
    ...(await edits(code)),
    nameAr: 'قميص جديد',
    descriptionAr: 'قماش ناعم جدًا',
  });
  await t.db.update(variants).set({ colorNameAr: 'أبيض ناصع' }).where(eq(variants.id, id));
  const before = await sourceOf(code);
  const [vBefore] = await t.db.select().from(variants).where(eq(variants.id, id));
  const key = randomUUID();
  const seen = await screenOf(code);
  expect(seen).toEqual({
    fields: [
      { field: 'nameEn', en: 'Test shirt', ar: 'قميص جديد' },
      { field: 'descriptionEn', en: 'Soft fabric', ar: 'قماش ناعم جدًا' },
    ],
    colours: [{ variantId: id, en: 'White', ar: 'أبيض ناصع' }],
  });

  await confirmTranslation(t.db, editor, code, seen, key);

  const after = await sourceOf(code);
  const [v] = await t.db.select().from(variants).where(eq(variants.id, id));
  expect(after.nameEnFrom).toBe(arabicFingerprint('قميص جديد'));
  expect(after.descriptionEnFrom).toBe(arabicFingerprint('قماش ناعم جدًا'));
  expect(after.materialEnFrom).toBe(before.materialEnFrom); // it was not stale
  expect(v!.colorNameEnFrom).toBe(arabicFingerprint('أبيض ناصع'));
  // The texts, Arabic and English, are as they were.
  const text = (r: typeof before) => [
    r.nameAr,
    r.nameEn,
    r.descriptionAr,
    r.descriptionEn,
    r.materialAr,
    r.materialEn,
  ];
  expect(text(after)).toEqual(text(before));
  expect([v!.colorNameAr, v!.colorNameEn]).toEqual([vBefore!.colorNameAr, vBefore!.colorNameEn]);

  const p = (await getAdminProduct(t.db, code))!;
  expect(p.staleFields).toEqual([]);
  expect(p.variants.map((c) => c.stale)).toEqual([false]);
  expect(await statusOf(code)).toEqual({ read: 'COMPLETE', list: 'COMPLETE', stored: 'COMPLETE' });

  const rows = await auditRows(code, 'translation.confirm');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    userId: editor.id,
    entity: 'product',
    diff: { confirmed: ['nameEn', 'descriptionEn', 'colour:أبيض ناصع'] },
  });

  // The same press again (a lost answer): the first answer, nothing new.
  const audits = await auditCount();
  await confirmTranslation(t.db, editor, code, seen, key);
  // Nothing stale any more, and the screen shows nothing stale: a new press writes nothing.
  await confirmTranslation(t.db, editor, code, { fields: [], colours: [] }, randomUUID());
  expect(await auditCount()).toBe(audits);
  expect(await sourceOf(code)).toEqual(after);
});

test('"الترجمة لسه صح" on an unknown product is NotFound', async () => {
  await expect(
    confirmTranslation(t.db, editor, 'NL-0000', { fields: [], colours: [] }, randomUUID()),
  ).rejects.toThrow(NotFoundError);
});

/** What a stale edit screen shows of a product: each stale field's English and the Arabic beside it. */
async function screenOf(code: string) {
  const p = (await getAdminProduct(t.db, code))!;
  const arabic = { nameEn: p.nameAr, descriptionEn: p.descriptionAr, materialEn: p.materialAr };
  return {
    fields: p.staleFields.map((field) => ({ field, en: p[field] ?? '', ar: arabic[field] ?? '' })),
    colours: p.variants
      .filter((v) => v.stale)
      .map((v) => ({ variantId: v.id, en: v.nameEn ?? '', ar: v.nameAr })),
  };
}

describe('"الترجمة لسه صح" vouches only for what the screen showed', () => {
  /** A product whose name and colour are stale, and the screen built from it. */
  async function staleScreen() {
    const { code } = await publishedProduct(['40']);
    const id = await translateEverything(code);
    await updateProduct(t.db, editor, code, { ...(await edits(code)), nameAr: 'قميص جديد' });
    await t.db.update(variants).set({ colorNameAr: 'أبيض ناصع' }).where(eq(variants.id, id));
    return { code, id, seen: await screenOf(code) };
  }
  /** Everything the refusal must leave alone. */
  const state = async (code: string) => ({
    product: await sourceOf(code),
    colours: await t.db
      .select()
      .from(variants)
      .where(eq(variants.productId, (await sourceOf(code)).id)),
    audits: await auditCount(),
  });

  test('English on screen that is not the saved English: refused, nothing written', async () => {
    const { code, seen } = await staleScreen();
    const before = await state(code);
    const shown = { ...seen, fields: [{ ...seen.fields[0]!, en: 'Translated test shirt' }] };
    await expect(confirmTranslation(t.db, editor, code, shown, randomUUID())).rejects.toThrow(
      TranslationChangedError,
    );
    const colour = { ...seen, colours: [{ ...seen.colours[0]!, en: 'Snow white' }] };
    await expect(confirmTranslation(t.db, editor, code, colour, randomUUID())).rejects.toThrow(
      TranslationChangedError,
    );
    expect(await state(code)).toEqual(before);
    expect((await statusOf(code)).read).toBe('STALE');
  });

  test('Arabic changed since the screen was built: refused, nothing written', async () => {
    const { code, seen } = await staleScreen();
    // Another tab saves a newer Arabic name; this screen still shows the one before.
    await updateProduct(t.db, editor, code, { ...(await edits(code)), nameAr: 'قميص أحدث' });
    const before = await state(code);
    await expect(confirmTranslation(t.db, editor, code, seen, randomUUID())).rejects.toThrow(
      TranslationChangedError,
    );
    expect(await state(code)).toEqual(before);
    expect((await auditRows(code, 'translation.confirm')).length).toBe(0);
  });

  test('a field that became stale after the screen was built, or one that no longer is: refused', async () => {
    const { code, seen } = await staleScreen();
    await updateProduct(t.db, editor, code, {
      ...(await edits(code)),
      descriptionAr: 'قماش ناعم جدًا',
    });
    const before = await state(code);
    await expect(confirmTranslation(t.db, editor, code, seen, randomUUID())).rejects.toThrow(
      TranslationChangedError,
    );
    // The screen claims a stale material that isn't.
    const extra = {
      ...seen,
      fields: [...(await screenOf(code)).fields, { field: 'materialEn' as const, en: 'Cotton', ar: 'قطن' }],
    };
    await expect(confirmTranslation(t.db, editor, code, extra, randomUUID())).rejects.toThrow(
      TranslationChangedError,
    );
    expect(await state(code)).toEqual(before);
  });
});

// ── the list ──

test('the list is newest first and searches names and codes', async () => {
  const a = await publishedProduct(['40']);
  const b = await createProduct(t.db, editor, draft({ nameAr: 'بنطلون جبردين' }), 'hidden');
  const all = await listAdminProducts(t.db);
  expect(all.findIndex((r) => r.code === b.code)).toBeLessThan(all.findIndex((r) => r.code === a.code));
  expect((await listAdminProducts(t.db, 'البنطلون')).map((r) => r.code)).toEqual([b.code]);
  const n = Number(a.code.slice(3));
  expect((await listAdminProducts(t.db, `nl${n}`)).map((r) => r.code)).toEqual([a.code]);
  const row = all.find((r) => r.code === b.code)!;
  expect(row).toMatchObject({
    isVisible: false,
    typeNameAr: 'قميص',
    translationStatus: 'MISSING',
    coverKey: null,
  });
});

test('flags hide and show a product', async () => {
  const { code } = await publishedProduct(['40']);
  await setProductFlags(t.db, editor, code, { isVisible: false });
  expect(await isListedCode(t.db, code)).toBe(false);
  await setProductFlags(t.db, editor, code, { isVisible: true, isNew: false });
  expect(await isListedCode(t.db, code)).toBe(true);
  expect((await getAdminProduct(t.db, code))!.isNew).toBe(false);
});

// ── settings and accounts ──

test("an editor can't change the WhatsApp number or manage accounts", async () => {
  await expect(updateSettings(t.db, editor, { whatsappNumber: '201111111111' })).rejects.toThrow(
    ForbiddenError,
  );
  await updateSettings(t.db, editor, { addressAr: 'هانوفيل، العجمي' });
  expect((await getSettings(t.db)).addressAr).toBe('هانوفيل، العجمي');
  expect((await getSettings(t.db)).whatsappNumber).toBe('201000000000');
  await updateSettings(t.db, owner, { whatsappNumber: '201111111111' });
  expect((await getSettings(t.db)).whatsappNumber).toBe('201111111111');

  const newUser = { name: 'محمد', username: 'mohamed', passwordHash: 'hashed:x' };
  await expect(createUser(t.db, editor, newUser)).rejects.toThrow(ForbiddenError);
  await expect(setPassword(t.db, editor, other.id, 'hashed:y')).rejects.toThrow(ForbiddenError);
  await expect(closeUser(t.db, editor, other.id)).rejects.toThrow(ForbiddenError);
});

test('accounts: the owner adds, resets and closes; the owner account cannot be closed', async () => {
  const { id } = await createUser(t.db, owner, {
    name: 'مساعد',
    username: 'helper',
    passwordHash: 'hashed:1',
  });
  const names = (await listUsers(t.db)).map((u) => u.username);
  expect(names[0]).toBe('owner');
  expect(names).toContain('helper');

  await t.db.insert(sessions).values([
    { id: `s1-${id}`, userId: id, expiresAt: new Date(Date.now() + 86_400_000) },
    { id: `s2-${id}`, userId: id, expiresAt: new Date(Date.now() + 86_400_000) },
  ]);
  await setPassword(t.db, owner, id, 'hashed:2', `s2-${id}`);
  expect((await t.db.select().from(sessions).where(eq(sessions.userId, id))).map((s) => s.id)).toEqual([
    `s2-${id}`,
  ]);
  expect((await t.db.select().from(users).where(eq(users.id, id)))[0]!.passwordHash).toBe('hashed:2');

  await closeUser(t.db, owner, id);
  expect(await t.db.select().from(sessions).where(eq(sessions.userId, id))).toEqual([]);
  expect((await listUsers(t.db)).map((u) => u.username)).not.toContain('helper');
  await expect(closeUser(t.db, owner, owner.id)).rejects.toThrow(OwnerAccountError);
});

// ── walk-ins ──

test('walk-ins: undo only your own, within 10 minutes; counts since a date', async () => {
  const start = await dbNow();
  const a = await logWalkIn(t.db, editor);
  const b = await logWalkIn(t.db, editor);
  await logWalkIn(t.db, other);
  expect(await countWalkIns(t.db, start)).toBe(3);
  expect(await undoWalkIn(t.db, other, a.id)).toBe(false);
  expect(await undoWalkIn(t.db, editor, a.id)).toBe(true);
  await t.db
    .update(walkInLogs)
    .set({ createdAt: new Date(Date.now() - 11 * 60_000) })
    .where(eq(walkInLogs.id, b.id));
  expect(await undoWalkIn(t.db, editor, b.id)).toBe(false);
  expect(await countWalkIns(t.db, start)).toBe(1);
  expect(await countWalkIns(t.db, null)).toBe(2);
});

// ── size systems ──

test('product types carry the system and range the add form fills in', async () => {
  const types = await listProductTypes(t.db);
  expect(types.find((x) => x.key === 'shirt')).toEqual({
    key: 'shirt',
    nameAr: 'قميص',
    systemKey: 'numbers',
    defaultFrom: '36',
    defaultTo: '54',
  });
  expect(types.find((x) => x.key === 'tshirt')).toMatchObject({ systemKey: 'letters', defaultFrom: 'S' });
  expect(types.map((x) => x.nameAr)).toEqual(
    [...types.map((x) => x.nameAr)].sort((a, b) => a.localeCompare(b, 'ar')),
  );
});

test('a size system in use reports inUse; a new one with digit values is kind numbers', async () => {
  await publishedProduct(['40']);
  const systems = await listSizeSystems(t.db);
  expect(systems.find((s) => s.key === 'numbers')!.inUse).toBe(true);
  expect(systems.find((s) => s.key === 'letters')!.inUse).toBe(false);
  const kids = await createSizeSystem(t.db, editor, { nameAr: 'أطفال', values: ['2', '4', '6'] });
  const shoes = await createSizeSystem(t.db, editor, { nameAr: 'أطفال', values: ['S', 'M'] });
  expect(kids.key).not.toBe(shoes.key);
  const after = await listSizeSystems(t.db);
  expect(after.find((s) => s.key === kids.key)).toMatchObject({
    values: ['2', '4', '6'],
    inUse: false,
    kind: 'numbers',
  });
  expect(after.find((s) => s.key === shoes.key)!.kind).toBe('letters');
});

// ── numbers ──

test('listed products are counted with the site rule', async () => {
  const before = await countListedProducts(t.db, null);
  const since = await dbNow();
  await publishedProduct(['40']);
  await createProduct(t.db, editor, draft(), 'hidden');
  expect(await countListedProducts(t.db, null)).toBe(before + 1);
  expect(await countListedProducts(t.db, since)).toBe(1);
});

// ── audit ──

test('every write that changes something leaves exactly one audit row, and none holds a password hash', async () => {
  const once = async (label: string, write: () => Promise<unknown>) => {
    const n = await auditCount();
    await write();
    expect(await auditCount(), label).toBe(n + 1);
  };
  let code = '';
  await once('product.create', async () => {
    code = (
      await createProduct(t.db, editor, draft({ uploadIds: await fakeUploads(t.db, editor, 2) }), 'publish')
    ).code;
  });
  const p = (await getAdminProduct(t.db, code))!;
  const v = p.variants[0]!;
  await once('product.update', async () =>
    updateProduct(t.db, editor, code, { ...(await edits(code)), price: 950 }),
  );
  await once('size.set', () => setSizeAvailable(t.db, editor, v.id, '44', true));
  let second = '';
  await once('variant.add', async () => {
    second = (
      await addVariant(t.db, editor, code, { nameAr: 'أسود', nameEn: null, hex: '#1C1C1C' }, [], ['40'])
    ).variantId;
  });
  await once('variant.delete', () => deleteVariant(t.db, editor, second));
  await once('image.add', async () => addImages(t.db, editor, v.id, await fakeUploads(t.db, editor, 1)));
  await once('image.reorder', async () => {
    const now = (await getAdminProduct(t.db, code))!.variants[0]!.images;
    await reorderImages(
      t.db,
      editor,
      v.id,
      [...now].reverse().map((i) => i.id),
    );
  });
  await once('image.delete', () => deleteImage(t.db, editor, v.images[0]!.id));
  await once('product.translation', () =>
    saveTranslation(t.db, editor, code, { nameEn: 'Shirt', descriptionEn: '', materialEn: '', colours: [] }),
  );
  await once('product.flags', () => setProductFlags(t.db, editor, code, { isNew: false }));
  let walkIn = '';
  await once('walkin.log', async () => {
    walkIn = (await logWalkIn(t.db, editor)).id;
  });
  await once('walkin.undo', () => undoWalkIn(t.db, editor, walkIn));
  await once('settings.update', () => updateSettings(t.db, owner, { mapsUrl: 'https://maps.example/x' }));
  let uid = '';
  await once('user.create', async () => {
    uid = (
      await createUser(t.db, owner, { name: 'سجل', username: 'audit-me', passwordHash: 'hashed:secret-1' })
    ).id;
  });
  await once('user.password', () => setPassword(t.db, owner, uid, 'hashed:secret-2'));
  await once('user.close', () => closeUser(t.db, owner, uid));
  await once('sizesystem.create', () =>
    createSizeSystem(t.db, editor, { nameAr: 'تجربة', values: ['1', '2'] }),
  );

  // Nothing written when nothing changes.
  const n = await auditCount();
  await setSizeAvailable(t.db, editor, v.id, '44', true);
  await setProductFlags(t.db, editor, code, { isNew: false });
  await updateSettings(t.db, owner, { mapsUrl: 'https://maps.example/x' });
  expect(await auditCount()).toBe(n);

  const all = JSON.stringify(await t.db.select().from(auditLogs));
  expect(all).not.toContain('hashed:');
});

// ── cleaned photos (P6) ──

/** A published product whose colour has `n` photos, and the photos' rows. */
async function productWithPhotos(n: number) {
  const { code } = await createProduct(
    t.db,
    editor,
    draft({ uploadIds: await fakeUploads(t.db, editor, n) }),
    'publish',
  );
  const v = (await getAdminProduct(t.db, code))!.variants[0]!;
  const rows = await Promise.all(v.images.map((i) => imageRow(i.id)));
  return { code, variantId: v.id, rows };
}
const imageRow = async (id: string) =>
  (await t.db.select().from(productImages).where(eq(productImages.id, id)))[0]!;
const styleAs = (id: string, set: Partial<typeof productImages.$inferInsert>) =>
  t.db.update(productImages).set(set).where(eq(productImages.id, id));
const auditsOf = (code: string, action: string) =>
  t.db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, code), eq(auditLogs.action, action)));

test("the edit screen reads each photo's styling, a stale PENDING as FAILED, and shows the site's photo", async () => {
  const { code, rows } = await productWithPhotos(5);
  const [ready, moved, waiting, stale, kept] = rows;
  await styleAs(ready!.id, { styleStatus: 'READY', styledKey: 'styled/ready.webp', colorDelta: 2.5 });
  await styleAs(moved!.id, {
    styleStatus: 'COLOR_CHANGED',
    colorDelta: 14.5,
    rejectedKey: `rejected/${moved!.id}.webp`,
  });
  await styleAs(waiting!.id, { styleStatus: 'PENDING', stylePendingAt: new Date() });
  await styleAs(stale!.id, {
    styleStatus: 'PENDING',
    stylePendingAt: new Date(Date.now() - AI_QUEUE_STALL_MS - 60_000),
  });
  await styleAs(kept!.id, { styleStatus: 'READY', styledKey: 'styled/kept.webp', useOriginal: true });

  const imgs = (await getAdminProduct(t.db, code))!.variants[0]!.images;
  expect(imgs.map((i) => [i.styleStatus, i.useOriginal])).toEqual([
    ['READY', false],
    ['COLOR_CHANGED', false],
    ['PENDING', false],
    ['FAILED', false],
    ['READY', true],
  ]);
  // publicKey is the photo the site shows (imageKeyOf): styled only when READY and not kept original.
  expect(imgs.map((i) => i.publicKey)).toEqual([
    'styled/ready.webp',
    moved!.processedKey,
    waiting!.processedKey,
    stale!.processedKey,
    kept!.processedKey,
  ]);
  expect(imgs[1]!.colorDelta).toBeCloseTo(14.5);
  // StateBadImage's "بعد المعالجة" photo, private; null on every other photo.
  expect(imgs.map((i) => i.rejectedKey)).toEqual([null, `rejected/${moved!.id}.webp`, null, null, null]);
  expect((await listAdminProducts(t.db, code)).find((r) => r.code === code)!.coverKey).toBe(
    'styled/ready.webp',
  );
});

test('setUseOriginal keeps the clean copy on the site, audited, and touches only that photo', async () => {
  const { code, rows } = await productWithPhotos(2);
  const [a, b] = rows;
  for (const r of rows)
    await styleAs(r!.id, {
      styleStatus: 'COLOR_CHANGED',
      colorDelta: 12,
      rejectedKey: `rejected/${r!.id}.webp`,
    });
  const before = await imageRow(b!.id);

  expect(await setUseOriginal(t.db, editor, a!.id, true)).toEqual({ code });

  // The bad-image screen is done with: its rejected copy is let go (the object stays in storage).
  expect(await imageRow(a!.id)).toMatchObject({
    useOriginal: true,
    styleStatus: 'COLOR_CHANGED',
    rejectedKey: null,
  });
  expect(await imageRow(b!.id)).toEqual(before);
  const audits = await auditsOf(code, 'image.original');
  expect(audits).toHaveLength(1);
  expect(audits[0]).toMatchObject({ userId: editor.id, diff: { imageId: a!.id, useOriginal: true } });

  // "For good": a styled result that lands later does not replace the clean copy on the site.
  await styleAs(a!.id, { styleStatus: 'PENDING', stylePendingAt: new Date() });
  await setStyleResult(t.db, { imageId: a!.id }, { status: 'READY', styledKey: 'styled/late.webp' });
  expect((await getListedProduct(t.db, code))!.variants[0]!.imageKeys[0]).toBe(a!.processedKey);
  expect((await getAdminProduct(t.db, code))!.variants[0]!.images[0]!.publicKey).toBe(a!.processedKey);

  // The same value again changes nothing and writes no second row; false undoes it.
  await setUseOriginal(t.db, editor, a!.id, true);
  expect(await auditsOf(code, 'image.original')).toHaveLength(1);
  await setUseOriginal(t.db, editor, a!.id, false);
  expect(await imageRow(a!.id)).toMatchObject({ useOriginal: false });
  expect(await auditsOf(code, 'image.original')).toHaveLength(2);
});

test('setUseOriginal and retryStyle refuse a deleted, unknown or malformed photo', async () => {
  const { rows } = await productWithPhotos(2);
  await deleteImage(t.db, editor, rows[0]!.id);
  for (const id of [rows[0]!.id, randomUUID(), 'not-a-uuid']) {
    await expect(setUseOriginal(t.db, editor, id, true)).rejects.toThrow(NotFoundError);
    await expect(retryStyle(t.db, editor, id)).rejects.toThrow(NotFoundError);
  }
  expect(await imageRow(rows[0]!.id)).toMatchObject({ useOriginal: false, styleStatus: 'NONE' });
});

test('retryStyle marks the photo PENDING with its clock started, audited, and touches only that photo', async () => {
  const { code, rows } = await productWithPhotos(2);
  const [a, b] = rows;
  await styleAs(a!.id, {
    styleStatus: 'COLOR_CHANGED',
    colorDelta: 12,
    useOriginal: true,
    rejectedKey: `rejected/${a!.id}.webp`,
  });
  await styleAs(b!.id, {
    styleStatus: 'COLOR_CHANGED',
    colorDelta: 9,
    rejectedKey: `rejected/${b!.id}.webp`,
  });
  const before = await imageRow(b!.id);
  const [{ now }] = (await t.db.execute<{ now: string }>(sql`SELECT now()::text AS now`)).rows as [
    { now: string },
  ];

  expect(await retryStyle(t.db, editor, a!.id)).toEqual({ code, restyled: true });

  const after = await imageRow(a!.id);
  // "جرّب المعالجة تاني" asks for the cleaned photo again, so the kept original is let go.
  expect(after).toMatchObject({
    styleStatus: 'PENDING',
    styledKey: null,
    colorDelta: null,
    useOriginal: false,
    rejectedKey: null,
  });
  expect(after.stylePendingAt).toBeInstanceOf(Date);
  expect(Math.abs(after.stylePendingAt!.getTime() - new Date(now).getTime())).toBeLessThan(5_000);
  expect(await imageRow(b!.id)).toEqual(before);
  const audits = await auditsOf(code, 'image.restyle');
  expect(audits).toHaveLength(1);
  expect(audits[0]).toMatchObject({ userId: editor.id, diff: { imageId: a!.id, from: 'COLOR_CHANGED' } });

  // The edit screen shows it cleaning, and the worker's result lands on it.
  expect((await getAdminProduct(t.db, code))!.variants[0]!.images[0]!.styleStatus).toBe('PENDING');
  await setStyleResult(t.db, { imageId: a!.id }, { status: 'READY', styledKey: 'styled/again.webp' });
  expect((await getListedProduct(t.db, code))!.variants[0]!.imageKeys[0]).toBe('styled/again.webp');
});

test('the edit screen reads a photo the site shows styled as READY, whatever its stored status (NLK-114)', async () => {
  const { code, rows } = await productWithPhotos(5);
  const [failed, moved, pending, keptOriginal, noCopy] = rows;
  const styled = 'styled/earlier.webp';
  await styleAs(failed!.id, { styleStatus: 'FAILED', styledKey: styled });
  await styleAs(moved!.id, {
    styleStatus: 'COLOR_CHANGED',
    styledKey: styled,
    colorDelta: 14,
    rejectedKey: `rejected/${moved!.id}.webp`,
  });
  await styleAs(pending!.id, { styleStatus: 'PENDING', styledKey: styled, stylePendingAt: new Date() });
  await styleAs(keptOriginal!.id, { styleStatus: 'FAILED', styledKey: styled, useOriginal: true });
  await styleAs(noCopy!.id, { styleStatus: 'FAILED' });
  const images = (await getAdminProduct(t.db, code, { alive: true }))!.variants[0]!.images;
  const read = (id: string) => images.find((i) => i.id === id)!;
  for (const r of [failed, moved, pending]) {
    expect(read(r!.id)).toMatchObject({ styleStatus: 'READY', publicKey: styled, rejectedKey: null });
  }
  // A kept original, or no styled copy at all: the stored status stands.
  expect(read(keptOriginal!.id)).toMatchObject({ styleStatus: 'FAILED', publicKey: keptOriginal!.processedKey });
  expect(read(noCopy!.id).styleStatus).toBe('FAILED');
});

test('retryStyle does nothing for a photo the site shows styled: no write, no audit (NLK-114)', async () => {
  const { code, rows } = await productWithPhotos(1);
  const [a] = rows;
  await styleAs(a!.id, { styleStatus: 'READY', styledKey: 'styled/a.webp' });
  for (const styleStatus of ['READY', 'FAILED', 'COLOR_CHANGED', 'PENDING'] as const) {
    await styleAs(a!.id, { styleStatus, styledKey: 'styled/a.webp' });
    const before = await imageRow(a!.id);
    expect(await retryStyle(t.db, editor, a!.id)).toEqual({ code, restyled: false });
    expect(await imageRow(a!.id)).toEqual(before);
  }
  expect(await auditsOf(code, 'image.restyle')).toHaveLength(0);
});

test('the SQL displayKey agrees with imageKeyOf on every status x styled copy x kept original (NLK-114)', async () => {
  const combos = (['NONE', 'PENDING', 'READY', 'FAILED', 'COLOR_CHANGED'] as const).flatMap((styleStatus) =>
    [null, 'styled/c.webp'].flatMap((styledKey) =>
      [false, true].map((useOriginal) => ({ styleStatus, styledKey, useOriginal })),
    ),
  );
  const { code, rows } = await productWithPhotos(8);
  // Eight photos at a time (the limit): 20 combinations in three rounds.
  for (let from = 0; from < combos.length; from += rows.length) {
    const round = combos.slice(from, from + rows.length);
    await Promise.all(
      round.map((c, n) =>
        styleAs(rows[n]!.id, {
          ...c,
          // READY always has its styled copy (a table check).
          styledKey: c.styleStatus === 'READY' ? 'styled/c.webp' : c.styledKey,
          stylePendingAt: new Date(),
        }),
      ),
    );
    const listed = (await getListedProduct(t.db, code))!.variants[0]!.imageKeys;
    const byPosition = await Promise.all(rows.map((r) => imageRow(r.id)));
    round.forEach((_, n) => {
      expect(listed[n], JSON.stringify(round[n])).toBe(imageKeyOf(byPosition[n]!));
    });
  }
});
