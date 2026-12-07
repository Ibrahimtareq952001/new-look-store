import { randomUUID } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import { Queue } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { NUMBERS, validateProductForm } from '@newlook/core';
import { AI_QUEUE, workerAliveKey, type AiQueueData } from '@newlook/core/ai';
import { aiJobs, auditLogs, productImages, uploads, users } from '@newlook/db';
import { addVariant, createProduct, getAdminProduct } from '@newlook/db/admin';
import { getJob, setStyleResult } from '@newlook/db/ai';
import { seed } from '@newlook/db/seed';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';
import { createEnqueue, queueStyling, restyle, startSuggestions, startTranslation, workerAlive } from './ai';

vi.mock('server-only', () => ({}));

/** REDIS_URL's server, database 1 (the e2e's): the tests write keys, never in the shop's database 0. */
const REDIS_URL = (() => {
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:16379');
  url.pathname = '/1';
  return url.toString();
})();
/** The same options as the app's shared connection (lib/server/clients.ts). */
const redisAt = (url: string) => new Redis(url, { maxRetriesPerRequest: 2 });

let t: TestDb;
let me: string;
let someoneElse: string;

beforeAll(async () => {
  t = await createTestDb();
  const rows = await t.db
    .insert(users)
    .values([
      { username: 'abdelrahman', name: 'عبدالرحمن', role: 'EDITOR', passwordHash: 'x' },
      { username: 'other', name: 'تاني', role: 'EDITOR', passwordHash: 'x' },
    ])
    .returning({ id: users.id });
  me = rows[0]!.id;
  someoneElse = rows[1]!.id;
});
afterAll(async () => {
  await t.close();
});

async function anUpload(userId = me): Promise<{ id: string; publicKey: string }> {
  const id = randomUUID();
  const publicKey = `products/${id}.webp`;
  await t.db
    .insert(uploads)
    .values({ id, userId, originalKey: `2026/12/${id}.jpg`, publicKey, width: 300, height: 400 });
  return { id, publicKey };
}
const pendingAtOf = async (id: string) =>
  (await t.db.select({ s: uploads.stylePendingAt }).from(uploads).where(eq(uploads.id, id)))[0]!.s;
const styleOf = async (id: string) =>
  (await t.db.select({ s: uploads.styleStatus }).from(uploads).where(eq(uploads.id, id)))[0]!.s;

describe('enqueue', () => {
  it('answers false, without throwing, within 3 s when its Redis is unreachable', async () => {
    const down = redisAt('redis://127.0.0.1:1'); // nothing listens on port 1
    const q = createEnqueue(down);
    const started = Date.now();
    await expect(q.enqueue({ kind: 'STYLE', target: { uploadId: randomUUID() } })).resolves.toBe(false);
    expect(Date.now() - started).toBeLessThan(3_000);
    await q.close();
    down.disconnect();
  });

  it('answers false within 3 s when Redis accepts the connection but never answers', async () => {
    // The case an offline queue would wait on forever: connected, but no reply ever comes.
    const sockets: Socket[] = [];
    const mute: Server = createServer((s) => void sockets.push(s));
    await new Promise<void>((r) => mute.listen(0, '127.0.0.1', r));
    const port = (mute.address() as { port: number }).port;
    const stuck = redisAt(`redis://127.0.0.1:${port}`);
    const q = createEnqueue(stuck);
    const started = Date.now();
    await expect(q.enqueue({ kind: 'SUGGEST', jobId: randomUUID() })).resolves.toBe(false);
    expect(Date.now() - started).toBeLessThan(3_000);
    await q.close();
    stuck.disconnect();
    for (const s of sockets) s.destroy();
    await new Promise((r) => mute.close(r));
  });

  it('adds the job with the shared options, once per id, under its own prefix', async () => {
    const prefix = `test-${randomUUID().slice(0, 8)}`;
    const conn = redisAt(REDIS_URL);
    await conn.set(workerAliveKey(prefix), 'x', 'PX', 60_000); // a worker is running
    const q = createEnqueue(conn, { prefix });
    const uploadId = randomUUID();
    const data: AiQueueData = { kind: 'STYLE', target: { uploadId } };
    expect(await q.enqueue(data)).toBe(true);
    expect(await q.enqueue(data)).toBe(true); // a double tap: the same id, still one job
    const look = new Queue(AI_QUEUE, { connection: conn, prefix });
    expect(await look.getJobCounts('prioritized', 'waiting')).toEqual({ prioritized: 1, waiting: 0 });
    const job = await look.getJob(`style-${uploadId}`);
    expect(job?.data).toEqual(data);
    expect(job?.opts).toMatchObject({ priority: 3, attempts: 2 });
    // Nothing went to the default prefix a dev worker reads.
    expect(await new Queue(AI_QUEUE, { connection: conn }).getJob(`style-${uploadId}`)).toBeUndefined();
    await look.obliterate({ force: true });
    await look.close();
    await q.close();
    await conn.del(workerAliveKey(prefix));
    conn.disconnect();
  });

  it('with no worker heartbeat, answers false at once and queues nothing (decision 2026-12-07)', async () => {
    const prefix = `test-${randomUUID().slice(0, 8)}`;
    const conn = redisAt(REDIS_URL);
    const q = createEnqueue(conn, { prefix });
    const started = Date.now();
    expect(await q.enqueue({ kind: 'TRANSLATE', jobId: randomUUID() })).toBe(false);
    expect(Date.now() - started).toBeLessThan(1_000);
    const look = new Queue(AI_QUEUE, { connection: conn, prefix });
    expect(await look.getJobCounts('prioritized', 'waiting')).toEqual({ prioritized: 0, waiting: 0 });
    await look.obliterate({ force: true });
    await look.close();
    await q.close();
    conn.disconnect();
  });
});

describe('workerAlive: the heartbeat the worker keeps in Redis (decision 2026-12-07)', () => {
  it('true while `<prefix>:worker-alive` is there, false once it is gone', async () => {
    const prefix = `test-${randomUUID().slice(0, 8)}`;
    const conn = redisAt(REDIS_URL);
    expect(await workerAlive(conn, prefix)).toBe(false);
    await conn.set(workerAliveKey(prefix), 'x', 'PX', 60_000);
    expect(await workerAlive(conn, prefix)).toBe(true);
    expect(await workerAlive(conn, `${prefix}-other`)).toBe(false); // a prefix no worker serves
    await conn.del(workerAliveKey(prefix));
    expect(await workerAlive(conn, prefix)).toBe(false);
    conn.disconnect();
  });

  it('a Redis that is unreachable, or never answers, counts as down within the bound', async () => {
    const down = redisAt('redis://127.0.0.1:1');
    let started = Date.now();
    expect(await workerAlive(down, 'x')).toBe(false);
    expect(Date.now() - started).toBeLessThan(3_000);
    down.disconnect();

    const sockets: Socket[] = [];
    const mute: Server = createServer((sk) => void sockets.push(sk));
    await new Promise<void>((r) => mute.listen(0, '127.0.0.1', r));
    const stuck = redisAt(`redis://127.0.0.1:${(mute.address() as { port: number }).port}`);
    started = Date.now();
    expect(await workerAlive(stuck, 'x', 300)).toBe(false);
    expect(Date.now() - started).toBeLessThan(1_000);
    stuck.disconnect();
    for (const sk of sockets) sk.destroy();
    await new Promise((r) => mute.close(r));
  });
});

describe('with no worker heartbeat, every AI button fails at once (decision 2026-12-07)', () => {
  // A real enqueue on a prefix no worker serves: the path the admin takes when the worker is down.
  let conn: Redis;
  let q: ReturnType<typeof createEnqueue>;
  beforeAll(() => {
    conn = redisAt(REDIS_URL);
    q = createEnqueue(conn, { prefix: `test-${randomUUID().slice(0, 8)}` });
  });
  afterAll(async () => {
    await q.close();
    conn.disconnect();
  });

  it('"ترجم تاني من العربي": the job is FAILED unavailable on the start\'s own answer', async () => {
    const draft = { nameAr: 'قميص', descriptionAr: '', materialAr: '', colorNamesAr: [] };
    const started = Date.now();
    const r = await startTranslation(t.db, me, { draft }, q.enqueue);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(r).toMatchObject({ queued: false });
    expect(await getJob(t.db, r!.jobId)).toMatchObject({ status: 'FAILED', error: 'unavailable' });
  });

  it('suggestions: the same', async () => {
    const u = await anUpload();
    const r = await startSuggestions(t.db, me, [u.id], q.enqueue);
    expect(r).toMatchObject({ queued: false });
    expect(await getJob(t.db, r!.jobId)).toMatchObject({ status: 'FAILED', error: 'unavailable' });
  });

  it('"جرّب المعالجة تاني" touches nothing: the photo, its copies and its clocks stay, and nothing is audited (decision 2026-12-07, 35110ee)', async () => {
    const photos = [
      await aPhoto({ styleStatus: 'FAILED' }),
      await aPhoto({
        styleStatus: 'COLOR_CHANGED',
        colorDelta: 12,
        rejectedKey: 'rejected/r.webp',
      }),
      await aPhoto({ styleStatus: 'FAILED' }),
      await aPhoto({ styleStatus: 'READY', styledKey: 'styled/turned-down.webp', useOriginal: true }),
    ];
    const row = async (id: string) =>
      (await t.db.select().from(productImages).where(eq(productImages.id, id)))[0]!;
    const audits = async (code: string) =>
      (await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, code))).length;
    for (const { actor, code, imageId } of photos) {
      const before = await row(imageId);
      const logged = await audits(code);
      const started = Date.now();
      expect(await restyle(t.db, actor, imageId, q.enqueue, q.alive)).toEqual({ code: null, queued: false });
      expect(Date.now() - started).toBeLessThan(2_500);
      expect(await row(imageId)).toEqual(before);
      expect(await audits(code)).toBe(logged);
    }
  });

  it('a Redis that does not answer counts as down: nothing is touched either', async () => {
    const { actor, imageId } = await aPhoto({
      styleStatus: 'READY',
      styledKey: 'styled/stays.webp',
      useOriginal: true,
    });
    const before = (await t.db.select().from(productImages).where(eq(productImages.id, imageId)))[0];
    const mute = async () => new Promise<{ alive: boolean }>(() => undefined);
    const add = vi.fn(async () => true);
    const r = await Promise.race([
      restyle(t.db, actor, imageId, add, mute),
      new Promise((resolve) => setTimeout(() => resolve('hung'), 3_000)),
    ]);
    expect(r).toEqual({ code: null, queued: false });
    expect(add).not.toHaveBeenCalled();
    expect((await t.db.select().from(productImages).where(eq(productImages.id, imageId)))[0]).toEqual(before);
  });
});

describe('queueStyling (after an upload is stored)', () => {
  it('marks the upload PENDING before it is queued, so a fast result always lands', async () => {
    const u = await anUpload();
    let statusWhenQueued: string | undefined;
    let startedWhenQueued: Date | null = null;
    const add = vi.fn(async () => {
      statusWhenQueued = await styleOf(u.id);
      startedWhenQueued = await pendingAtOf(u.id);
      return true;
    });
    expect(await queueStyling(t.db, u.id, add)).toBe(true);
    expect(add).toHaveBeenCalledWith({ kind: 'STYLE', target: { uploadId: u.id } });
    expect(statusWhenQueued).toBe('PENDING');
    expect(startedWhenQueued).toBeInstanceOf(Date); // style_pending_at is set with PENDING
    expect(await pendingAtOf(u.id)).not.toBeNull();
    expect(await styleOf(u.id)).toBe('PENDING');
  });

  it('puts the upload back to NONE when the queue is down', async () => {
    const u = await anUpload();
    expect(await queueStyling(t.db, u.id, async () => false)).toBe(false);
    expect(await styleOf(u.id)).toBe('NONE');
    expect(await pendingAtOf(u.id)).toBeNull(); // the reset clears it
  });

  it('never resets a result that already landed', async () => {
    const u = await anUpload();
    const add = async () => {
      // A job queued just before the add timed out, and already done.
      await setStyleResult(t.db, { uploadId: u.id }, { status: 'READY', styledKey: 'styled/x.webp' });
      return false;
    };
    await queueStyling(t.db, u.id, add);
    expect(await styleOf(u.id)).toBe('READY');
  });
});

describe('startSuggestions', () => {
  it('uses the first three uploads in the order given, by their public keys, and queues the job', async () => {
    const [a, b, c, d] = [await anUpload(), await anUpload(), await anUpload(), await anUpload()];
    const add = vi.fn(async () => true);
    const r = await startSuggestions(t.db, me, [c!.id, a!.id, d!.id, b!.id], add);
    expect(r).toMatchObject({ queued: true });
    const [row] = await t.db.select().from(aiJobs).where(eq(aiJobs.id, r!.jobId));
    expect(row).toMatchObject({
      kind: 'SUGGEST',
      status: 'QUEUED',
      createdBy: me,
      subject: { kind: 'SUGGEST', keys: [c!.publicKey, a!.publicKey, d!.publicKey] },
    });
    expect(add).toHaveBeenCalledWith({ kind: 'SUGGEST', jobId: r!.jobId });
  });

  it("refuses another person's upload, an unknown id and an empty list, and makes no job", async () => {
    const mine = await anUpload();
    const theirs = await anUpload(someoneElse);
    const before = (await t.db.select({ id: aiJobs.id }).from(aiJobs)).length;
    const add = vi.fn(async () => true);
    expect(await startSuggestions(t.db, me, [mine.id, theirs.id], add)).toBeNull();
    expect(await startSuggestions(t.db, me, [mine.id, randomUUID()], add)).toBeNull();
    expect(await startSuggestions(t.db, me, [mine.id, 'not-a-uuid'], add)).toBeNull();
    expect(await startSuggestions(t.db, me, [], add)).toBeNull();
    expect(add).not.toHaveBeenCalled();
    expect((await t.db.select({ id: aiJobs.id }).from(aiJobs)).length).toBe(before);
  });

  it('when the queue is down the job fails as unavailable at once, and its id is still returned', async () => {
    const u = await anUpload();
    const r = await startSuggestions(t.db, me, [u.id], async () => false);
    expect(r).toMatchObject({ queued: false }); // the start's answer carries the failure
    expect(await getJob(t.db, r!.jobId)).toMatchObject({ status: 'FAILED', error: 'unavailable' });
  });
});

let seeded = false;

/** A published product with one photo, styled as given (or as made); its image id and code. */
async function aPhoto(set: Partial<typeof productImages.$inferInsert>) {
  if (!seeded) {
    await seed(t.db, {
      whatsappNumber: '201000000000',
      ownerUsername: 'owner',
      ownerPassword: 'not-a-real-password',
      hashPassword: async (p) => `hashed:${p}`,
    });
    seeded = true;
  }
  const u = await anUpload();
  const form = validateProductForm(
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
      uploadIds: [u.id],
      system: { key: NUMBERS.key, values: [...NUMBERS.values] },
      rangeFrom: '38',
      rangeTo: '46',
      available: ['40'],
      price: '',
      isNew: true,
    },
    'publish',
  );
  if (!form.ok) throw new Error(JSON.stringify(form.errors));
  const actor = { id: me, role: 'EDITOR' as const };
  const { code } = await createProduct(t.db, actor, form.value, 'publish');
  const imageId = (await getAdminProduct(t.db, code))!.variants[0]!.images[0]!.id;
  if (Object.keys(set).length) await t.db.update(productImages).set(set).where(eq(productImages.id, imageId));
  return { actor, code, imageId };
}
describe('restyle ("جرّب المعالجة تاني" and a failed photo\'s "جرّب تاني")', () => {
  /** The worker's heartbeat is there. */
  const up = async () => ({ alive: true });
  const imageStyle = async (id: string) =>
    (
      await t.db
        .select({ s: productImages.styleStatus, at: productImages.stylePendingAt })
        .from(productImages)
        .where(eq(productImages.id, id))
    )[0]!;

  it('marks the photo PENDING (audited, clock started) before it queues STYLE for that photo', async () => {
    const { actor, code, imageId } = await aPhoto({ styleStatus: 'COLOR_CHANGED', colorDelta: 12 });
    let whenQueued: { s: string; at: Date | null } | undefined;
    const add = vi.fn(async () => {
      whenQueued = await imageStyle(imageId);
      return true;
    });
    expect(await restyle(t.db, actor, imageId, add, up)).toEqual({ code, queued: true });
    expect(add).toHaveBeenCalledExactlyOnceWith({ kind: 'STYLE', target: { imageId } });
    expect(whenQueued!.s).toBe('PENDING');
    expect(whenQueued!.at).toBeInstanceOf(Date);
    const rows = await t.db.select().from(auditLogs).where(eq(auditLogs.action, 'image.restyle'));
    expect(rows.filter((r) => r.entityId === code)).toHaveLength(1);
  });

  it('when the add fails after the heartbeat was seen, a kept original goes back to FAILED, with no styled copy', async () => {
    const { actor, code, imageId } = await aPhoto({
      styleStatus: 'READY',
      styledKey: 'styled/kept.webp',
      useOriginal: true,
    });
    expect(await restyle(t.db, actor, imageId, async () => false, up)).toEqual({ code, queued: false });
    expect(await imageStyle(imageId)).toEqual({ s: 'FAILED', at: null });
    const [row] = await t.db.select().from(productImages).where(eq(productImages.id, imageId));
    expect(row).toMatchObject({ styledKey: null, useOriginal: false });
  });

  it('a photo the site shows styled is not restyled: nothing written, audited or queued, and the answer refreshes the screen (NLK-114)', async () => {
    for (const styleStatus of ['READY', 'FAILED', 'COLOR_CHANGED'] as const) {
      const { actor, code, imageId } = await aPhoto({ styleStatus, styledKey: 'styled/shown.webp' });
      const before = (await t.db.select().from(productImages).where(eq(productImages.id, imageId)))[0];
      const add = vi.fn(async () => true);
      expect(await restyle(t.db, actor, imageId, add, up)).toEqual({ code, queued: true });
      // Even with no heartbeat: it is not the cleaning that is asked for.
      expect(await restyle(t.db, actor, imageId, add, async () => ({ alive: false }))).toEqual({
        code,
        queued: true,
      });
      expect(add).not.toHaveBeenCalled();
      expect((await t.db.select().from(productImages).where(eq(productImages.id, imageId)))[0]).toEqual(before);
      const rows = await t.db.select().from(auditLogs).where(eq(auditLogs.action, 'image.restyle'));
      expect(rows.filter((r) => r.entityId === code)).toHaveLength(0);
    }
  });
});

describe('startTranslation ("ترجم تاني من العربي", "ترجم الناقص")', () => {
  const jobRow = async (id: string) => (await t.db.select().from(aiJobs).where(eq(aiJobs.id, id)))[0]!;
  const jobCount = async () => (await t.db.select({ id: aiJobs.id }).from(aiJobs)).length;

  it("a saved product: its Arabic as stored, every live colour's name in order, and the job queued", async () => {
    const { actor, code } = await aPhoto({});
    const p = (await getAdminProduct(t.db, code))!;
    await t.db.execute(
      sql`UPDATE products SET description_ar = 'قميص بياقة', material_ar = 'قطن' WHERE id = ${p.id}`,
    );
    const u = await anUpload();
    const { variantId } = await addVariant(
      t.db,
      actor,
      code,
      { nameAr: 'كحلي', nameEn: null, hex: '#1F2A44' },
      [u.id],
      ['40'],
    );
    const add = vi.fn(async () => true);
    const r = await startTranslation(t.db, me, { productId: p.id }, add);
    expect(r).not.toBeNull();
    expect(await jobRow(r!.jobId)).toMatchObject({
      kind: 'TRANSLATE',
      status: 'QUEUED',
      createdBy: me,
      subject: {
        kind: 'TRANSLATE',
        nameAr: 'قميص تجربة',
        descriptionAr: 'قميص بياقة',
        materialAr: 'قطن',
        colorNamesAr: ['أبيض', 'كحلي'],
      },
    });
    expect(add).toHaveBeenCalledExactlyOnceWith({ kind: 'TRANSLATE', jobId: r!.jobId });
    // A deleted colour is not translated.
    await t.db.execute(sql`UPDATE variants SET deleted_at = now() WHERE id = ${variantId}`);
    const again = await startTranslation(t.db, me, { productId: p.id }, add);
    expect((await jobRow(again!.jobId)).subject).toMatchObject({ colorNamesAr: ['أبيض'] });
  });

  it('a draft: the Arabic as on screen, trimmed; an empty text is null', async () => {
    const r = await startTranslation(
      t.db,
      me,
      { draft: { nameAr: ' قميص كتان ', descriptionAr: '  ', materialAr: 'كتان', colorNamesAr: ['بيج'] } },
      async () => true,
    );
    expect((await jobRow(r!.jobId)).subject).toEqual({
      kind: 'TRANSLATE',
      nameAr: 'قميص كتان',
      descriptionAr: null,
      materialAr: 'كتان',
      colorNamesAr: ['بيج'],
    });
  });

  it('refuses an unknown product, a draft without a name, and anything malformed, and makes no job', async () => {
    const before = await jobCount();
    const add = vi.fn(async () => true);
    const draft = { nameAr: 'قميص', descriptionAr: '', materialAr: '', colorNamesAr: ['أبيض'] };
    for (const bad of [
      { productId: randomUUID() },
      { productId: 'not-a-uuid' },
      { draft: { ...draft, nameAr: '   ' } },
      { draft: { ...draft, colorNamesAr: 'أبيض' } },
      { draft: { ...draft, colorNamesAr: [3] } },
      { draft: { ...draft, descriptionAr: 3 } },
      { draft: { ...draft, nameAr: 'ق'.repeat(5_001) } },
      { draft: { ...draft, colorNamesAr: Array(51).fill('أبيض') } },
      null,
      'x',
      {},
    ]) {
      expect(await startTranslation(t.db, me, bad, add)).toBeNull();
    }
    expect(add).not.toHaveBeenCalled();
    expect(await jobCount()).toBe(before);
  });

  it('when the queue is down the job fails as unavailable at once, and its id is still returned', async () => {
    const draft = { nameAr: 'قميص', descriptionAr: '', materialAr: '', colorNamesAr: [] };
    const r = await startTranslation(t.db, me, { draft }, async () => false);
    expect(r).toMatchObject({ queued: false }); // the start's answer carries the failure
    expect(await getJob(t.db, r!.jobId)).toMatchObject({ status: 'FAILED', error: 'unavailable' });
  });

  it('writes nothing to the product: the English stays until a person saves it', async () => {
    const { code } = await aPhoto({});
    const before = await getAdminProduct(t.db, code);
    await startTranslation(t.db, me, { productId: before!.id }, async () => true);
    expect(await getAdminProduct(t.db, code)).toEqual(before);
  });
});
