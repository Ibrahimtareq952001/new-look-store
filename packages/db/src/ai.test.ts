import { randomBytes } from 'node:crypto';
import { AI_QUEUE_STALL_MS, NUMBERS, validateProductForm, type ProductDraft } from '@newlook/core';
import { and, eq, sql } from 'drizzle-orm';
import { createTestDb, type TestDb } from './test-utils';
import { seed } from './seed';
import { getListedProduct, newArrivals } from './catalog';
import { createProduct, getAdminProduct, retryStyle, type Actor } from './admin';
import {
  checkJob,
  clearStyleStarted,
  createJob,
  expireStaleJobs,
  expireStaleStyling,
  failJob,
  finishJob,
  getJob,
  isRejectedKey,
  markQueueMoved,
  markStyleStarted,
  queueMovedAt,
  setStyleResult,
  startJob,
  uploadStyles,
} from './ai';
import { aiJobs, auditLogs, productImages, uploads, users, variants } from './schema';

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

describe('job limits and the queue (decision 2026-12-07)', () => {
  const translate = {
    kind: 'TRANSLATE' as const,
    nameAr: 'قميص',
    descriptionAr: null,
    materialAr: null,
    colorNamesAr: ['أبيض'],
  };
  const suggest = { kind: 'SUGGEST' as const, keys: ['p/a.webp'] };
  const now = new Date();
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const age = (id: string, v: Partial<typeof aiJobs.$inferInsert>) =>
    q.db.update(aiJobs).set(v).where(eq(aiJobs.id, id));
  const up = { alive: true };
  // Its own database: the queue's last move is one value per database, and it would hide the
  // NLK-94 tests' stalled photos below.
  let q: TestDb;
  beforeAll(async () => {
    q = await createTestDb();
  });
  afterAll(async () => {
    await q.close();
  });

  it('startJob records when the worker started the job; getJob reads it', async () => {
    const { id } = await createJob(q.db, null, 'TRANSLATE', translate);
    expect(await getJob(q.db, id)).toMatchObject({ status: 'QUEUED', startedAt: null });
    const at = ago(5_000);
    expect(await startJob(q.db, id, at)).toBe(true);
    expect(await getJob(q.db, id)).toMatchObject({ status: 'RUNNING', startedAt: at });
  });

  it('a RUNNING job past its running limit is answered and stored as FAILED timeout', async () => {
    const { id } = await createJob(q.db, null, 'TRANSLATE', translate);
    await startJob(q.db, id, ago(61_000));
    expect(await checkJob(q.db, id, up, now)).toMatchObject({ status: 'FAILED', error: 'timeout' });
    expect(await getJob(q.db, id)).toMatchObject({ status: 'FAILED', error: 'timeout' });
  });

  it('a RUNNING job under its limit is untouched, and says how long it has run', async () => {
    const { id } = await createJob(q.db, null, 'SUGGEST', suggest);
    await startJob(q.db, id, ago(100_000)); // suggestions have 150 s
    expect(await checkJob(q.db, id, up, now)).toMatchObject({ status: 'RUNNING', runningMs: 100_000 });
    expect(await getJob(q.db, id)).toMatchObject({ status: 'RUNNING', error: null });
  });

  it('a QUEUED job behind a moving queue is untouched, however long it waits', async () => {
    const { id } = await createJob(q.db, null, 'TRANSLATE', translate);
    await age(id, { createdAt: ago(15 * 60_000) });
    await markQueueMoved(q.db, ago(60_000));
    expect(await checkJob(q.db, id, up, now)).toMatchObject({ status: 'QUEUED', runningMs: null });
  });

  it('a QUEUED job fails as stalled when the queue has not moved for 10 minutes', async () => {
    const { id } = await createJob(q.db, null, 'TRANSLATE', translate);
    await age(id, { createdAt: ago(AI_QUEUE_STALL_MS + 60_000) });
    // The queue moved a minute ago (the test above): 10 minutes from that move count.
    expect(await checkJob(q.db, id, up, new Date(now.getTime()))).toMatchObject({ status: 'QUEUED' });
    expect(await checkJob(q.db, id, up, new Date(now.getTime() + 10 * 60_000))).toMatchObject({
      status: 'FAILED',
      error: 'stalled',
    });
  });

  it('with no worker heartbeat a QUEUED or RUNNING job fails as unavailable at once', async () => {
    const queued = await createJob(q.db, null, 'TRANSLATE', translate);
    expect(await checkJob(q.db, queued.id, { alive: false }, now)).toMatchObject({
      status: 'FAILED',
      error: 'unavailable',
    });
    const r = await createJob(q.db, null, 'SUGGEST', suggest);
    await startJob(q.db, r.id, now);
    expect(await checkJob(q.db, r.id, { alive: false }, now)).toMatchObject({
      status: 'FAILED',
      error: 'unavailable',
    });
  });

  it('a finished job is answered as stored, whatever the heartbeat', async () => {
    const { id } = await createJob(q.db, null, 'TRANSLATE', translate);
    await startJob(q.db, id, ago(120_000));
    await finishJob(q.db, id, { nameEn: 'x' });
    expect(await checkJob(q.db, id, { alive: false }, now)).toMatchObject({
      status: 'DONE',
      result: { nameEn: 'x' },
    });
    expect(await checkJob(q.db, '00000000-0000-4000-8000-000000000000', up, now)).toBeNull();
  });

  it('a late finishJob after the timeout changes nothing', async () => {
    const { id } = await createJob(q.db, null, 'TRANSLATE', translate);
    await startJob(q.db, id, ago(61_000));
    await checkJob(q.db, id, up, now);
    await finishJob(q.db, id, { nameEn: 'late' });
    expect(await getJob(q.db, id)).toMatchObject({ status: 'FAILED', error: 'timeout', result: null });
  });

  it('a fail decided on QUEUED does not land on a job the worker started meanwhile', async () => {
    const { id } = await createJob(q.db, null, 'TRANSLATE', translate);
    await startJob(q.db, id, now);
    await failJob(q.db, id, 'stalled', { onlyIf: 'QUEUED' });
    expect(await getJob(q.db, id)).toMatchObject({ status: 'RUNNING', error: null });
  });

  it('the queue moves forward only: an older finish does not take it back', async () => {
    const own = await createTestDb();
    try {
      expect(await queueMovedAt(own.db)).toBeNull();
      await markQueueMoved(own.db, ago(1_000));
      await markQueueMoved(own.db, ago(60_000));
      expect(await queueMovedAt(own.db)).toEqual(ago(1_000));
      await markQueueMoved(own.db, now);
      expect(await queueMovedAt(own.db)).toEqual(now);
    } finally {
      await own.close();
    }
  });

  it("the worker's sweep fails the jobs the same rule fails, and leaves the rest", async () => {
    const own = await createTestDb();
    try {
      const stalled = await createJob(own.db, null, 'SUGGEST', suggest);
      await own.db
        .update(aiJobs)
        .set({ createdAt: ago(AI_QUEUE_STALL_MS + 1_000) })
        .where(eq(aiJobs.id, stalled.id));
      const slow = await createJob(own.db, null, 'TRANSLATE', translate);
      await startJob(own.db, slow.id, ago(61_000));
      const fine = await createJob(own.db, null, 'TRANSLATE', translate);
      await startJob(own.db, fine.id, ago(30_000));
      const waiting = await createJob(own.db, null, 'TRANSLATE', translate);
      expect(await expireStaleJobs(own.db, now)).toBe(2);
      expect(await getJob(own.db, stalled.id)).toMatchObject({ status: 'FAILED', error: 'stalled' });
      expect(await getJob(own.db, slow.id)).toMatchObject({ status: 'FAILED', error: 'timeout' });
      expect(await getJob(own.db, fine.id)).toMatchObject({ status: 'RUNNING' });
      expect(await getJob(own.db, waiting.id)).toMatchObject({ status: 'QUEUED' });
    } finally {
      await own.close();
    }
  });
});

describe('photo styling under the 2026-12-07 rule', () => {
  const now = new Date();
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const upOf = async (id: string) => (await t.db.select().from(uploads).where(eq(uploads.id, id)))[0]!;
  const setUp = (id: string, v: Partial<typeof uploads.$inferInsert>) =>
    t.db.update(uploads).set(v).where(eq(uploads.id, id));

  it('markStyleStarted marks a PENDING upload and its photo as started; a result or a new PENDING clears it', async () => {
    const u = await upload();
    await setStyleResult(t.db, { uploadId: u.id }, { status: 'PENDING' });
    const at = ago(1_000);
    await markStyleStarted(t.db, { uploadId: u.id }, at);
    expect((await upOf(u.id)).styleStartedAt).toEqual(at);
    await setStyleResult(t.db, { uploadId: u.id }, { status: 'PENDING' });
    expect((await upOf(u.id)).styleStartedAt).toBeNull();
    await markStyleStarted(t.db, { uploadId: u.id }, at);
    await setStyleResult(t.db, { uploadId: u.id }, { status: 'READY', styledKey: 's/r.webp' });
    expect(await upOf(u.id)).toMatchObject({ styleStatus: 'READY', styleStartedAt: null });
    // Never on a photo that is not PENDING.
    await markStyleStarted(t.db, { uploadId: u.id }, at);
    expect((await upOf(u.id)).styleStartedAt).toBeNull();
  });

  it('works on a published photo by upload id and by image id; clearStyleStarted puts it back to waiting', async () => {
    const u = await upload({ status: 'PENDING' });
    await publish([u]);
    const img = await imageOf(u.id);
    const at = ago(2_000);
    await markStyleStarted(t.db, { uploadId: u.id }, at);
    expect((await imageOf(u.id)).styleStartedAt).toEqual(at);
    await clearStyleStarted(t.db, { imageId: img.id });
    expect((await imageOf(u.id)).styleStartedAt).toBeNull();
    await markStyleStarted(t.db, { imageId: img.id }, at);
    expect((await imageOf(u.id)).styleStartedAt).toEqual(at);
  });

  it('a save carries style_started_at from the upload to the photo', async () => {
    const u = await upload({ status: 'PENDING' });
    const at = ago(30_000);
    await setUp(u.id, { stylePendingAt: ago(60_000), styleStartedAt: at });
    await publish([u]);
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'PENDING', styleStartedAt: at });
  });

  it('"جرّب المعالجة تاني" clears the start: the photo waits again', async () => {
    const u = await upload({ status: 'PENDING' });
    await publish([u]);
    const img = await imageOf(u.id);
    await markStyleStarted(t.db, { imageId: img.id }, ago(10_000));
    await setStyleResult(t.db, { imageId: img.id }, { status: 'FAILED' });
    await retryStyle(t.db, editor, img.id);
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'PENDING', styleStartedAt: null });
  });

  it('the sweep fails a photo running past 3 minutes, and leaves one waiting behind a moving queue', async () => {
    const own = await createTestDb();
    try {
      const [me] = await own.db
        .insert(users)
        .values({ username: 'x', name: 'x', role: 'EDITOR', passwordHash: 'x' })
        .returning();
      const add = async (v: Partial<typeof uploads.$inferInsert>) => {
        const k = randomBytes(6).toString('hex');
        const [row] = await own.db
          .insert(uploads)
          .values({
            userId: me!.id,
            originalKey: `o/${k}.jpg`,
            publicKey: `p/${k}.webp`,
            width: 1,
            height: 1,
            styleStatus: 'PENDING',
            ...v,
          })
          .returning();
        return row!.id;
      };
      const slow = await add({ stylePendingAt: ago(200_000), styleStartedAt: ago(181_000) });
      const running = await add({ stylePendingAt: ago(30 * 60_000), styleStartedAt: ago(120_000) });
      const waiting = await add({ stylePendingAt: ago(17 * 60_000) });
      await markQueueMoved(own.db, ago(60_000));
      expect(await expireStaleStyling(own.db, now)).toEqual({ uploads: 1, images: 0 });
      const status = async (id: string) =>
        (await own.db.select().from(uploads).where(eq(uploads.id, id)))[0]!.styleStatus;
      expect([await status(slow), await status(running), await status(waiting)]).toEqual([
        'FAILED',
        'PENDING',
        'PENDING',
      ]);
      // The web's read path says the same, and with no heartbeat fails every one still PENDING.
      const ids = [slow, running, waiting];
      const read = async (alive: boolean) =>
        Object.fromEntries(
          (await uploadStyles(own.db, me!.id, ids, now, { alive })).map((r) => [r.id, r.styleStatus]),
        );
      expect(await read(true)).toEqual({ [slow]: 'FAILED', [running]: 'PENDING', [waiting]: 'PENDING' });
      expect(await read(false)).toEqual({ [slow]: 'FAILED', [running]: 'FAILED', [waiting]: 'FAILED' });
      // The queue stops moving: the waiting one fails 10 minutes after the last move.
      const later = new Date(now.getTime() + 9 * 60_000 + 1_000);
      expect(await expireStaleStyling(own.db, later)).toEqual({ uploads: 2, images: 0 });
      expect([await status(running), await status(waiting)]).toEqual(['FAILED', 'FAILED']); // timeout, stalled
    } finally {
      await own.close();
    }
  });

  it('the add form tags an upload that still has a styled copy as READY, whatever its status (NLK-114)', async () => {
    const u = await upload({ status: 'PENDING' });
    await setUp(u.id, { stylePendingAt: now, styledKey: 's/earlier.webp' });
    const f = await upload({ status: 'PENDING' });
    await setUp(f.id, { styleStatus: 'FAILED', styledKey: 's/earlier.webp' });
    const bare = await upload({ status: 'PENDING' });
    await setUp(bare.id, { styleStatus: 'FAILED' });
    const got = await uploadStyles(t.db, editor.id, [u.id, f.id, bare.id], now, { alive: false });
    expect(Object.fromEntries(got.map((r) => [r.id, r.styleStatus]))).toEqual({
      [u.id]: 'READY',
      [f.id]: 'READY',
      [bare.id]: 'FAILED',
    });
  });

  it('the edit screen shows a PENDING photo as FAILED when the worker is down', async () => {
    const u = await upload({ status: 'PENDING' });
    await setUp(u.id, { stylePendingAt: now });
    const { code } = await publish([u]);
    const styleOn = async (alive: boolean) =>
      (await getAdminProduct(t.db, code, { alive }))!.variants[0]!.images[0]!.styleStatus;
    expect(await styleOn(true)).toBe('PENDING');
    expect(await styleOn(false)).toBe('FAILED');
    // Read lazily: asked only while a photo is PENDING, so the edit screen never waits on Redis otherwise.
    const ask = vi.fn(async () => ({ alive: false }));
    expect((await getAdminProduct(t.db, code, ask))!.variants[0]!.images[0]!.styleStatus).toBe('FAILED');
    expect(ask).toHaveBeenCalledOnce();
    await setStyleResult(t.db, { uploadId: u.id }, { status: 'READY', styledKey: 's/lazy.webp' });
    ask.mockClear();
    expect((await getAdminProduct(t.db, code, ask))!.variants[0]!.images[0]!.styleStatus).toBe('READY');
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("styling on the database's own clock (review C1), and a restyle keeping the site's photo (C2)", () => {
  /** A database of its own: its sweeps run 11 minutes ahead and must not touch the other tests' rows. */
  let own: TestDb;
  let actor: Actor;
  beforeAll(async () => {
    own = await createTestDb();
    await seed(own.db, {
      whatsappNumber: '201000000000',
      ownerUsername: 'owner',
      ownerPassword: 'not-a-real-password',
      hashPassword: async (p) => `hashed:${p}`,
    });
    const [u] = await own.db
      .insert(users)
      .values({ username: 'c1', name: 'c1', role: 'EDITOR', passwordHash: 'x' })
      .returning();
    actor = { id: u!.id, role: 'EDITOR' };
  });
  afterAll(async () => {
    await own.close();
  });

  const anUpload = async () => {
    const k = randomBytes(6).toString('hex');
    const [u] = await own.db
      .insert(uploads)
      .values({ userId: actor.id, originalKey: `o/${k}.jpg`, publicKey: `p/${k}.webp`, width: 1, height: 1 })
      .returning();
    return u!.id;
  };
  const upload = async (id: string) => (await own.db.select().from(uploads).where(eq(uploads.id, id)))[0]!;
  const image = async (id: string) =>
    (await own.db.select().from(productImages).where(eq(productImages.id, id)))[0]!;

  it('the sweep fails an upload and a restyled photo whose clocks Postgres started, and a late result does not land', async () => {
    // An upload queued as queueStyling queues it: style_pending_at is the database's now(), in microseconds.
    const up = await anUpload();
    await setStyleResult(own.db, { uploadId: up }, { status: 'PENDING' });
    // A published photo, "جرّب المعالجة تاني" (retryStyle: now() too), then started by the worker's clock.
    const { code } = await createProduct(own.db, actor, draft([await anUpload()]), 'publish');
    const imageId = (await getAdminProduct(own.db, code))!.variants[0]!.images[0]!.id;
    await retryStyle(own.db, actor, imageId);
    await markStyleStarted(own.db, { imageId }, new Date());

    // 11 minutes on, with the queue never moved: the upload waited too long, the photo ran too long.
    const later = new Date(Date.now() + 11 * 60_000);
    expect(await expireStaleStyling(own.db, later)).toEqual({ uploads: 1, images: 1 });
    expect((await upload(up)).styleStatus).toBe('FAILED');
    expect((await image(imageId)).styleStatus).toBe('FAILED');

    // The worker's late results find them FAILED and change nothing.
    await setStyleResult(own.db, { uploadId: up }, { status: 'READY', styledKey: 's/late-up.webp' });
    await setStyleResult(own.db, { imageId }, { status: 'READY', styledKey: 's/late-img.webp' });
    expect(await upload(up)).toMatchObject({ styleStatus: 'FAILED', styledKey: null });
    expect((await image(imageId)).styleStatus).toBe('FAILED');
    expect((await image(imageId)).styledKey).not.toBe('s/late-img.webp');
  });

  it('"جرّب المعالجة تاني" with the worker up: the site keeps the old styled copy until the new one is READY (decision 2026-12-07, 35110ee)', async () => {
    const { code } = await createProduct(own.db, actor, draft([await anUpload()]), 'publish');
    const imageId = (await getAdminProduct(own.db, code))!.variants[0]!.images[0]!.id;
    const ready = (styledKey: string) =>
      own.db
        .update(productImages)
        .set({ styleStatus: 'READY', styledKey })
        .where(eq(productImages.id, imageId));
    /** What the site shows (the catalog's query), and the edit screen's own copy of the rule. */
    const shown = async () => {
      const site = (await getListedProduct(own.db, code))!.variants[0]!.imageKeys[0];
      const admin = (await getAdminProduct(own.db, code))!.variants[0]!.images[0]!.publicKey;
      expect(admin).toBe(site);
      return site;
    };
    await ready('s/old.webp');
    expect(await shown()).toBe('s/old.webp');

    // PENDING, then each way a new attempt can end without a READY copy: the old one stays.
    // retryStyle leaves such a photo alone (NLK-114), so the PENDING is put by hand: an out-of-date
    // screen or the heartbeat-then-add race.
    const pending = () =>
      own.db
        .update(productImages)
        .set({ styleStatus: 'PENDING', stylePendingAt: new Date(), styleStartedAt: null })
        .where(eq(productImages.id, imageId));
    for (const end of ['FAILED', 'COLOR_CHANGED', 'timeout'] as const) {
      await pending();
      expect((await image(imageId)).styleStatus).toBe('PENDING');
      expect(await shown()).toBe('s/old.webp');
      if (end === 'timeout') {
        await markStyleStarted(own.db, { imageId }, new Date());
        await expireStaleStyling(own.db, new Date(Date.now() + 4 * 60_000));
        expect((await image(imageId)).styleStatus).toBe('FAILED');
      } else
        await setStyleResult(
          own.db,
          { imageId },
          {
            status: end,
            ...(end === 'COLOR_CHANGED' ? { colorDelta: 9, rejectedKey: `rejected/${imageId}.webp` } : {}),
          },
        );
      expect(await shown()).toBe('s/old.webp');
    }
    // StateBadImage's "الأصلية" is the clean copy, even while the site shows the earlier styled one.
    const img = (await getAdminProduct(own.db, code))!.variants[0]!.images[0]!;
    // The admin says what the site shows: the styled copy, so READY, though the stored status is FAILED.
    expect((await image(imageId)).styleStatus).toBe('FAILED');
    expect(img).toMatchObject({ styleStatus: 'READY', publicKey: 's/old.webp' });
    expect(img.cleanKey).toBe((await image(imageId)).processedKey);
    // The new copy replaces it only once READY.
    await pending();
    await setStyleResult(own.db, { imageId }, { status: 'READY', styledKey: 's/new.webp' });
    expect(await shown()).toBe('s/new.webp');
  });

  it('a kept original stays on the site while it is cleaned again and if that fails; a new READY copy replaces it', async () => {
    const { code } = await createProduct(own.db, actor, draft([await anUpload()]), 'publish');
    const imageId = (await getAdminProduct(own.db, code))!.variants[0]!.images[0]!.id;
    const clean = (await image(imageId)).processedKey;
    await own.db
      .update(productImages)
      .set({ styleStatus: 'READY', styledKey: 's/rejected-by-family.webp', useOriginal: true })
      .where(eq(productImages.id, imageId));
    const site = async () => (await getListedProduct(own.db, code))!.variants[0]!.imageKeys[0];
    expect(await site()).toBe(clean);
    await retryStyle(own.db, actor, imageId);
    // The copy the family turned down goes with the kept original, so the clean copy stays shown.
    expect(await image(imageId)).toMatchObject({
      styleStatus: 'PENDING',
      useOriginal: false,
      styledKey: null,
    });
    expect(await site()).toBe(clean);
    await setStyleResult(own.db, { imageId }, { status: 'FAILED' });
    expect(await site()).toBe(clean);
    await retryStyle(own.db, actor, imageId);
    await setStyleResult(own.db, { imageId }, { status: 'READY', styledKey: 's/wanted.webp' });
    expect(await site()).toBe('s/wanted.webp');
    expect(await image(imageId)).toMatchObject({ useOriginal: false, styledKey: 's/wanted.webp' });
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
    // A PENDING write always applies (a new upload of the same photo starts again); the READY copy
    // stays until a new READY replaces it (decision 2026-12-07, 35110ee).
    await setStyleResult(t.db, { imageId: img.id }, { status: 'PENDING' });
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'PENDING', styledKey: 's/first.webp' });
    expect(code).toBeTruthy();
  });

  it('the site shows the styled key whenever there is one, unless the family kept the original', async () => {
    const u = await upload();
    const { code } = await publish([u]);
    const img = await imageOf(u.id);
    const keys = async () => (await getListedProduct(t.db, code))!.variants[0]!.imageKeys;
    const processed = img.processedKey!;
    const set = (v: Partial<typeof productImages.$inferInsert>) =>
      t.db.update(productImages).set(v).where(eq(productImages.id, img.id));

    for (const styleStatus of ['NONE', 'PENDING', 'FAILED', 'COLOR_CHANGED'] as const) {
      await set({ styledKey: null, styleStatus });
      expect(await keys()).toEqual([processed]);
    }
    // styled_key only ever holds a READY result: a new styling, or one that failed, keeps showing it.
    for (const styleStatus of ['PENDING', 'FAILED', 'COLOR_CHANGED'] as const) {
      await set({ styledKey: 's/k.webp', styleStatus });
      expect(await keys()).toEqual(['s/k.webp']);
    }
    await set({ styleStatus: 'READY' });
    expect(await keys()).toEqual(['s/k.webp']);
    await set({ useOriginal: true });
    expect(await keys()).toEqual([processed]);
  });
});

describe('photos stuck on PENDING', () => {
  // The real clock: other tests leave photos PENDING since "now", which must not count as stale.
  const now = new Date();
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const upOf = async (id: string) => (await t.db.select().from(uploads).where(eq(uploads.id, id)))[0]!;
  const setUp = (id: string, v: Partial<typeof uploads.$inferInsert>) =>
    t.db.update(uploads).set(v).where(eq(uploads.id, id));
  const setImg = (id: string, v: Partial<typeof productImages.$inferInsert>) =>
    t.db.update(productImages).set(v).where(eq(productImages.uploadId, id));
  const staleAudits = async (code: string) =>
    (
      await t.db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.action, 'image.styled'), eq(auditLogs.entityId, code)))
    ).filter((l) => (l.diff as { reason?: string }).reason === 'stale');

  it('a PENDING write records when it started, and a result clears it', async () => {
    const u = await upload();
    const before = Date.now();
    await setStyleResult(t.db, { uploadId: u.id }, { status: 'PENDING' });
    const started = (await upOf(u.id)).stylePendingAt;
    expect(started!.getTime()).toBeGreaterThanOrEqual(before - 2_000);
    await setStyleResult(t.db, { uploadId: u.id }, { status: 'READY', styledKey: 's/ok.webp' });
    expect(await upOf(u.id)).toMatchObject({ styleStatus: 'READY', stylePendingAt: null });
    // The same on a published photo.
    const w = await upload();
    await publish([w]);
    await setStyleResult(t.db, { uploadId: w.id }, { status: 'PENDING' });
    expect((await imageOf(w.id)).stylePendingAt).toBeInstanceOf(Date);
    await setStyleResult(t.db, { uploadId: w.id }, { status: 'FAILED' });
    expect((await imageOf(w.id)).stylePendingAt).toBeNull();
    // NONE (the queue was down) clears it too.
    const v = await upload();
    await setStyleResult(t.db, { uploadId: v.id }, { status: 'PENDING' });
    await setStyleResult(t.db, { uploadId: v.id }, { status: 'NONE' });
    expect(await upOf(v.id)).toMatchObject({ styleStatus: 'NONE', stylePendingAt: null });
  });

  it('a photo PENDING for more than 10 minutes becomes FAILED', async () => {
    const u = await upload({ status: 'PENDING' });
    await setUp(u.id, { stylePendingAt: ago(AI_QUEUE_STALL_MS + 1_000) });
    const w = await upload({ status: 'PENDING' });
    const { code } = await publish([w]);
    await setImg(w.id, { stylePendingAt: ago(AI_QUEUE_STALL_MS + 1_000) });

    const r = await expireStaleStyling(t.db, now);
    expect(r.uploads).toBeGreaterThanOrEqual(1);
    expect(r.images).toBe(1);
    expect(await upOf(u.id)).toMatchObject({ styleStatus: 'FAILED', stylePendingAt: null });
    expect(await imageOf(w.id)).toMatchObject({ styleStatus: 'FAILED', stylePendingAt: null });
    const audits = await staleAudits(code);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      userId: null,
      entity: 'product',
      diff: { status: 'FAILED', reason: 'stale' },
    });
    // A second sweep finds nothing more to do.
    expect(await expireStaleStyling(t.db, now)).toEqual({ uploads: 0, images: 0 });
    expect(await staleAudits(code)).toHaveLength(1);
  });

  it('a photo PENDING for less than 10 minutes is left alone', async () => {
    const u = await upload({ status: 'PENDING' });
    const w = await upload({ status: 'PENDING' });
    const { code } = await publish([w]);
    const recent = ago(AI_QUEUE_STALL_MS - 1_000);
    await setUp(u.id, { stylePendingAt: recent });
    await setImg(w.id, { stylePendingAt: recent });
    await expireStaleStyling(t.db, now);
    expect(await upOf(u.id)).toMatchObject({ styleStatus: 'PENDING', stylePendingAt: recent });
    expect(await imageOf(w.id)).toMatchObject({ styleStatus: 'PENDING', stylePendingAt: recent });
    expect(await staleAudits(code)).toHaveLength(0);
  });

  it('a deleted photo is not touched', async () => {
    const u = await upload({ status: 'PENDING' });
    const { code } = await publish([u]);
    await setImg(u.id, { stylePendingAt: ago(AI_QUEUE_STALL_MS * 2), deletedAt: new Date() });
    await expireStaleStyling(t.db, now);
    expect((await imageOf(u.id)).styleStatus).toBe('PENDING');
    expect(await staleAudits(code)).toHaveLength(0);
  });

  it('READY, COLOR_CHANGED and NONE photos are not touched', async () => {
    const old = ago(AI_QUEUE_STALL_MS * 2);
    for (const status of ['READY', 'COLOR_CHANGED', 'NONE'] as const) {
      const styledKey = status === 'READY' ? 's/done.webp' : null; // READY needs its key (0010)
      const u = await upload();
      await setUp(u.id, { styleStatus: status, styledKey, stylePendingAt: old });
      const w = await upload();
      await publish([w]);
      await setImg(w.id, { styleStatus: status, styledKey, stylePendingAt: old });
      await expireStaleStyling(t.db, now);
      expect((await upOf(u.id)).styleStatus).toBe(status);
      expect((await imageOf(w.id)).styleStatus).toBe(status);
    }
  });

  it('a late result after expiry does not overwrite FAILED', async () => {
    const u = await upload({ status: 'PENDING' });
    await publish([u]);
    const old = ago(AI_QUEUE_STALL_MS + 1_000);
    await setImg(u.id, { stylePendingAt: old });
    await expireStaleStyling(t.db, now);
    // An upload that is still unsaved gets the same.
    const v = await upload({ status: 'PENDING' });
    await setUp(v.id, { stylePendingAt: old });
    await expireStaleStyling(t.db, now);
    await setStyleResult(t.db, { uploadId: v.id }, { status: 'READY', styledKey: 's/late.webp' });
    expect(await upOf(v.id)).toMatchObject({ styleStatus: 'FAILED', styledKey: null });
    await setStyleResult(t.db, { uploadId: u.id }, { status: 'READY', styledKey: 's/late.webp' });
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'FAILED', styledKey: null });
  });

  it('insertImages carries style_pending_at from the upload', async () => {
    const u = await upload({ status: 'PENDING' });
    const at = ago(120_000);
    await setUp(u.id, { stylePendingAt: at });
    await publish([u]);
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'PENDING', stylePendingAt: at });
  });
});

describe('the rejected styled copy (Task 9b)', () => {
  const upRow = async (id: string) => (await t.db.select().from(uploads).where(eq(uploads.id, id)))[0]!;

  it('COLOR_CHANGED stores rejected_key on the upload, the save copies it, and the site never shows it', async () => {
    const u = await upload({ status: 'PENDING' });
    await setStyleResult(
      t.db,
      { uploadId: u.id },
      { status: 'COLOR_CHANGED', colorDelta: 14, rejectedKey: `rejected/${u.id}.webp` },
    );
    expect(await upRow(u.id)).toMatchObject({
      styleStatus: 'COLOR_CHANGED',
      styledKey: null,
      rejectedKey: `rejected/${u.id}.webp`,
    });

    const { code } = await publish([u]);
    const img = await imageOf(u.id);
    expect(img).toMatchObject({ styleStatus: 'COLOR_CHANGED', rejectedKey: `rejected/${u.id}.webp` });
    // The site: the product page and the card both show the clean copy.
    expect((await getListedProduct(t.db, code))!.variants[0]!.imageKeys).toEqual([img.processedKey]);
    const card = (await newArrivals(t.db, 100)).find((c) => c.code === code)!;
    expect(card.coverKey).toBe(img.processedKey);
    // The admin carries it for StateBadImage, and still shows the clean copy as the photo.
    const [shown] = (await getAdminProduct(t.db, code))!.variants[0]!.images;
    expect(shown).toMatchObject({
      publicKey: img.processedKey,
      styleStatus: 'COLOR_CHANGED',
      rejectedKey: `rejected/${u.id}.webp`,
    });
  });

  it('a late COLOR_CHANGED lands on the published photo; a retry and a later READY clear it', async () => {
    const u = await upload({ status: 'PENDING' });
    const { code } = await publish([u]);
    const img = await imageOf(u.id);
    await setStyleResult(
      t.db,
      { imageId: img.id },
      { status: 'COLOR_CHANGED', colorDelta: 9, rejectedKey: `rejected/${img.id}.webp` },
    );
    expect(await imageOf(u.id)).toMatchObject({ rejectedKey: `rejected/${img.id}.webp` });
    expect((await getListedProduct(t.db, code))!.variants[0]!.imageKeys).toEqual([img.processedKey]);

    await setStyleResult(t.db, { imageId: img.id }, { status: 'PENDING' });
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'PENDING', rejectedKey: null });

    await setStyleResult(
      t.db,
      { imageId: img.id },
      { status: 'COLOR_CHANGED', rejectedKey: `rejected/${img.id}.webp` },
    );
    await t.db.update(productImages).set({ styleStatus: 'PENDING' }).where(eq(productImages.id, img.id));
    await setStyleResult(t.db, { imageId: img.id }, { status: 'READY', styledKey: 's/good.webp' });
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'READY', rejectedKey: null });
  });

  it('only COLOR_CHANGED may carry a rejected key, and FAILED clears it', async () => {
    const u = await upload({ status: 'PENDING' });
    await expect(
      setStyleResult(
        t.db,
        { uploadId: u.id },
        { status: 'READY', styledKey: 's/a.webp', rejectedKey: 'rejected/a.webp' },
      ),
    ).rejects.toThrow(/COLOR_CHANGED/);
    await t.db.update(uploads).set({ rejectedKey: 'rejected/old.webp' }).where(eq(uploads.id, u.id));
    await setStyleResult(t.db, { uploadId: u.id }, { status: 'FAILED' });
    expect(await upRow(u.id)).toMatchObject({ styleStatus: 'FAILED', rejectedKey: null });
  });

  it('isRejectedKey: only the rejected key of a live photo', async () => {
    const u = await upload({ status: 'PENDING' });
    await setStyleResult(
      t.db,
      { uploadId: u.id },
      { status: 'COLOR_CHANGED', rejectedKey: `rejected/${u.id}.webp` },
    );
    // Still an upload, on no product: not a photo the admin shows.
    expect(await isRejectedKey(t.db, `rejected/${u.id}.webp`)).toBe(false);
    await publish([u]);
    const img = await imageOf(u.id);
    expect(await isRejectedKey(t.db, `rejected/${u.id}.webp`)).toBe(true);
    // Unknown, and the photo's other keys (they are not served by this).
    for (const key of ['rejected/nothing.webp', img.originalKey, img.processedKey!, ''])
      expect(await isRejectedKey(t.db, key), key).toBe(false);
    // A deleted photo, or a deleted colour.
    await t.db.update(variants).set({ deletedAt: new Date() }).where(eq(variants.id, img.variantId));
    expect(await isRejectedKey(t.db, `rejected/${u.id}.webp`)).toBe(false);
    await t.db.update(variants).set({ deletedAt: null }).where(eq(variants.id, img.variantId));
    await t.db.update(productImages).set({ deletedAt: new Date() }).where(eq(productImages.id, img.id));
    expect(await isRejectedKey(t.db, `rejected/${u.id}.webp`)).toBe(false);
  });
});

describe('READY needs a styled key (0010)', () => {
  /** The Postgres error under drizzle's wrapper. */
  const pgError = async (p: Promise<unknown>) => {
    const e = (await p.then(
      () => null,
      (err: unknown) => err,
    )) as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } } | null;
    const pg = e?.cause ?? e;
    return pg ? { code: pg.code, constraint: pg.constraint } : null;
  };

  it('a raw update to READY with a null styled_key is rejected, on uploads and product_images', async () => {
    const u = await upload();
    expect(
      await pgError(
        t.db.execute(sql`UPDATE uploads SET style_status = 'READY', styled_key = NULL WHERE id = ${u.id}`),
      ),
    ).toEqual({ code: '23514', constraint: 'uploads_ready_needs_styled_key' });

    const v = await upload();
    await publish([v]);
    const img = await imageOf(v.id);
    expect(
      await pgError(
        t.db.execute(
          sql`UPDATE product_images SET style_status = 'READY', styled_key = NULL WHERE id = ${img.id}`,
        ),
      ),
    ).toEqual({ code: '23514', constraint: 'product_images_ready_needs_styled_key' });
    // Clearing the key of a READY photo is the same mistake.
    await t.db.execute(
      sql`UPDATE product_images SET style_status = 'READY', styled_key = 's/r.webp' WHERE id = ${img.id}`,
    );
    expect(
      await pgError(t.db.execute(sql`UPDATE product_images SET styled_key = NULL WHERE id = ${img.id}`)),
    ).toEqual({ code: '23514', constraint: 'product_images_ready_needs_styled_key' });
  });

  it('READY with a key, and every other status without one, are allowed', async () => {
    const u = await upload();
    for (const status of ['NONE', 'PENDING', 'FAILED', 'COLOR_CHANGED'] as const)
      await t.db.execute(
        sql`UPDATE uploads SET style_status = ${status}, styled_key = NULL WHERE id = ${u.id}`,
      );
    await t.db.execute(
      sql`UPDATE uploads SET style_status = 'READY', styled_key = 's/ok.webp' WHERE id = ${u.id}`,
    );
    expect((await t.db.select().from(uploads).where(eq(uploads.id, u.id)))[0]).toMatchObject({
      styleStatus: 'READY',
      styledKey: 's/ok.webp',
    });
  });
});
