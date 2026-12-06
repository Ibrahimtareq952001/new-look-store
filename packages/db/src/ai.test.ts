import { randomBytes } from 'node:crypto';
import { NUMBERS, validateProductForm, type ProductDraft } from '@newlook/core';
import { and, eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './test-utils';
import { seed } from './seed';
import { getListedProduct } from './catalog';
import { createProduct, type Actor } from './admin';
import { createJob, failJob, finishJob, getJob, setStyleResult, startJob } from './ai';
import { aiJobs, auditLogs, productImages, uploads, users } from './schema';

let t: TestDb;
let editor: Actor;

beforeAll(async () => {
  t = await createTestDb();
  await seed(t.db, {
    whatsappNumber: '201000000000',
    ownerUsername: 'owner',
    ownerPassword: 'not-a-real-password',
    hashPassword: async (p) => `hashed:${p}`,
  });
  const [u] = await t.db
    .insert(users)
    .values({ username: 'abdelrahman', name: 'عبدالرحمن', role: 'EDITOR', passwordHash: 'x' })
    .returning();
  editor = { id: u!.id, role: 'EDITOR' };
});
afterAll(async () => {
  await t.close();
});

async function upload(styled?: { status: 'PENDING' | 'READY'; key?: string }) {
  const k = randomBytes(6).toString('hex');
  const [u] = await t.db
    .insert(uploads)
    .values({
      userId: editor.id,
      originalKey: `o/${k}.jpg`,
      publicKey: `p/${k}.webp`,
      width: 800,
      height: 1000,
      ...(styled ? { styleStatus: styled.status, styledKey: styled.key ?? null } : {}),
    })
    .returning();
  return u!;
}

function draft(uploadIds: string[]): ProductDraft {
  const r = validateProductForm(
    {
      nameAr: 'قميص تجربة',
      descriptionAr: '',
      materialAr: '',
      nameEn: '',
      descriptionEn: '',
      materialEn: '',
      typeKey: 'shirt',
      occasions: ['WORK'],
      colour: { nameAr: 'أبيض', nameEn: '', hex: '#F4F2EC' },
      uploadIds,
      system: { key: NUMBERS.key, values: [...NUMBERS.values] },
      rangeFrom: '38',
      rangeTo: '46',
      available: ['40'],
      price: '',
      isNew: true,
    },
    'hidden',
  );
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
}

async function publish(up: { id: string }[]) {
  return createProduct(t.db, editor, draft(up.map((u) => u.id)), 'publish');
}

const imageOf = async (uploadId: string) =>
  (await t.db.select().from(productImages).where(eq(productImages.uploadId, uploadId)))[0]!;

describe('ai jobs', () => {
  const subject = { kind: 'SUGGEST' as const, keys: ['p/a.webp'] };

  it('a job runs once', async () => {
    const { id } = await createJob(t.db, editor.id, 'SUGGEST', subject);
    expect(await getJob(t.db, id)).toMatchObject({
      kind: 'SUGGEST',
      status: 'QUEUED',
      result: null,
      error: null,
      createdBy: editor.id, // the job route answers only the person who started it
    });
    expect(await startJob(t.db, id)).toBe(true);
    await finishJob(t.db, id, { ok: 1 });
    expect(await startJob(t.db, id)).toBe(false);
    await finishJob(t.db, id, { ok: 2 });
    await failJob(t.db, id, 'late');
    expect(await getJob(t.db, id)).toMatchObject({ status: 'DONE', result: { ok: 1 }, error: null });
  });

  it('a started job can start again (a retry) and counts its attempts', async () => {
    const { id } = await createJob(t.db, null, 'SUGGEST', subject);
    expect(await startJob(t.db, id)).toBe(true);
    expect(await startJob(t.db, id)).toBe(true);
    const [row] = await t.db.select().from(aiJobs).where(eq(aiJobs.id, id));
    expect(row!.attempts).toBe(2);
    expect(row!.createdBy).toBeNull();
  });

  it('a queued job can fail', async () => {
    const { id } = await createJob(t.db, editor.id, 'TRANSLATE', {
      kind: 'TRANSLATE',
      nameAr: 'قميص',
      descriptionAr: null,
      materialAr: null,
      colorNamesAr: ['أبيض'],
    });
    await failJob(t.db, id, 'no worker');
    expect(await getJob(t.db, id)).toMatchObject({ status: 'FAILED', error: 'no worker' });
    expect(await startJob(t.db, id)).toBe(false);
  });

  it('a queued job cannot finish before it starts', async () => {
    const { id } = await createJob(t.db, editor.id, 'SUGGEST', subject);
    await finishJob(t.db, id, { early: true });
    expect(await getJob(t.db, id)).toMatchObject({ status: 'QUEUED', result: null });
  });

  it('an unknown job is null', async () => {
    expect(await getJob(t.db, '00000000-0000-4000-8000-000000000000')).toBeNull();
  });
});

describe('style results', () => {
  it('a style result before the save lands on the upload, and the photo keeps it', async () => {
    const u = await upload({ status: 'PENDING' });
    expect(
      await setStyleResult(
        t.db,
        { uploadId: u.id },
        { status: 'READY', styledKey: 's/early.webp', colorDelta: 1.5 },
      ),
    ).toEqual({
      code: null,
    });
    const { code } = await publish([u]);
    const img = await imageOf(u.id);
    expect(img).toMatchObject({ styleStatus: 'READY', styledKey: 's/early.webp', colorDelta: 1.5 });
    expect((await getListedProduct(t.db, code))!.variants[0]!.imageKeys).toEqual(['s/early.webp']);
  });

  it('a late style result lands on the published photo', async () => {
    const u = await upload({ status: 'PENDING' });
    const { code } = await publish([u]);
    expect((await imageOf(u.id)).styleStatus).toBe('PENDING');
    const r = await setStyleResult(
      t.db,
      { uploadId: u.id },
      { status: 'READY', styledKey: 's/late.webp', colorDelta: 2 },
    );
    expect(r).toEqual({ code });
    expect(await imageOf(u.id)).toMatchObject({
      styleStatus: 'READY',
      styledKey: 's/late.webp',
      colorDelta: 2,
    });
    const [log] = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'image.styled'), eq(auditLogs.entityId, code)));
    expect(log).toMatchObject({ userId: null, entity: 'product' });
  });

  it('works by image id too, and an unlisted product returns no code', async () => {
    const u = await upload({ status: 'PENDING' });
    await createProduct(t.db, editor, draft([u.id]), 'hidden');
    const img = await imageOf(u.id);
    expect(await setStyleResult(t.db, { imageId: img.id }, { status: 'FAILED' })).toEqual({ code: null });
    expect((await imageOf(u.id)).styleStatus).toBe('FAILED');
  });

  it('a deleted photo stays deleted', async () => {
    const u = await upload({ status: 'PENDING' });
    await publish([u]);
    const img = await imageOf(u.id);
    await t.db.update(productImages).set({ deletedAt: new Date() }).where(eq(productImages.id, img.id));
    expect(
      await setStyleResult(t.db, { uploadId: u.id }, { status: 'READY', styledKey: 's/x.webp' }),
    ).toEqual({ code: null });
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'PENDING', styledKey: null });
  });

  it('a final result never overwrites a non-PENDING photo', async () => {
    const u = await upload({ status: 'PENDING' });
    const { code } = await publish([u]);
    const img = await imageOf(u.id);
    const set = (v: Partial<typeof productImages.$inferInsert>) =>
      t.db.update(productImages).set(v).where(eq(productImages.id, img.id));

    // The family picked the original and the photo went back to NONE: a late result is stale.
    await set({ styleStatus: 'NONE', styledKey: null, colorDelta: null });
    for (const status of ['READY', 'FAILED', 'COLOR_CHANGED'] as const) {
      expect(await setStyleResult(t.db, { uploadId: u.id }, { status, styledKey: 's/stale.webp' })).toEqual({
        code: null,
      });
      expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'NONE', styledKey: null });
    }
    // A finished photo is not overwritten by a second result either.
    await set({ styleStatus: 'READY', styledKey: 's/first.webp', colorDelta: 1 });
    await setStyleResult(t.db, { imageId: img.id }, { status: 'FAILED' });
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'READY', styledKey: 's/first.webp' });
    // The upload row too.
    const up = await upload({ status: 'READY', key: 's/up.webp' });
    await setStyleResult(t.db, { uploadId: up.id }, { status: 'FAILED' });
    expect((await t.db.select().from(uploads).where(eq(uploads.id, up.id)))[0]).toMatchObject({
      styleStatus: 'READY',
      styledKey: 's/up.webp',
    });
    // A PENDING write always applies (a new upload of the same photo starts again).
    await setStyleResult(t.db, { imageId: img.id }, { status: 'PENDING' });
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'PENDING', styledKey: null });
    expect(code).toBeTruthy();
  });

  it('the site shows the styled key only when READY', async () => {
    const u = await upload();
    const { code } = await publish([u]);
    const img = await imageOf(u.id);
    const keys = async () => (await getListedProduct(t.db, code))!.variants[0]!.imageKeys;
    const processed = img.processedKey!;
    const set = (v: Partial<typeof productImages.$inferInsert>) =>
      t.db.update(productImages).set(v).where(eq(productImages.id, img.id));

    await set({ styledKey: 's/k.webp', styleStatus: 'NONE' });
    expect(await keys()).toEqual([processed]);
    for (const styleStatus of ['PENDING', 'FAILED', 'COLOR_CHANGED'] as const) {
      await set({ styleStatus });
      expect(await keys()).toEqual([processed]);
    }
    await set({ styleStatus: 'READY' });
    expect(await keys()).toEqual(['s/k.webp']);
    await set({ useOriginal: true });
    expect(await keys()).toEqual([processed]);
  });
});
