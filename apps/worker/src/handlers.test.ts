import { randomBytes } from 'node:crypto';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { validateProductForm, type ProductDraft } from '@newlook/core/admin';
import { NUMBERS } from '@newlook/core/sizes';
import { aiJobs, productImages, uploads, users } from '@newlook/db';
import { createProduct, type Actor } from '@newlook/db/admin';
import { createJob, getJob } from '@newlook/db/ai';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { seed } from '@newlook/db/seed';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';
import { eq } from 'drizzle-orm';
import { createAiClient } from './ai-client';
import { handleStyle, handleSuggest, handleTranslate, type Deps } from './handlers';
import { ellipseCutout, json, photo, startFake, type Fake } from './test-support';

const AI_TOKEN = 'test-ai-token';
const INTERNAL_TOKEN = 'test-internal-token';
const s3cfg = s3ConfigFromEnv();
const s3 = createS3Client(s3cfg);
const run = `worker-test-${randomBytes(4).toString('hex')}`;
const putKeys: string[] = [];

let t: TestDb;
let editor: Actor;
let ai: Fake;
let site: Fake;
let deps: Deps;

async function put(key: string, body: Buffer, contentType = 'image/webp') {
  await s3.send(
    new PutObjectCommand({ Bucket: s3cfg.publicBucket, Key: key, Body: body, ContentType: contentType }),
  );
  putKeys.push(key);
}
const exists = (key: string) =>
  s3.send(new HeadObjectCommand({ Bucket: s3cfg.publicBucket, Key: key })).then(
    () => true,
    () => false,
  );

const SUGGESTION = {
  nameAr: 'قميص كلاسيك',
  descriptionAr: null,
  typeKey: 'shirt',
  occasions: ['WORK'],
  colorNameAr: 'أزرق',
  nameEn: null,
  descriptionEn: null,
  colorNameEn: null,
};
const TRANSLATION = {
  nameEn: 'Classic shirt',
  descriptionEn: null,
  materialEn: null,
  colorNamesEn: ['Blue'],
};

const cutoutOk: Fake['handler'] = async (req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.end(await ellipseCutout(req.body));
};

function makeDeps(aiUrl: string): Deps {
  return {
    db: t.db,
    s3,
    publicBucket: s3cfg.publicBucket,
    originalsBucket: s3cfg.originalsBucket,
    ai: createAiClient({ baseUrl: aiUrl, token: AI_TOKEN, timeoutMs: 5_000 }),
    siteUrl: site.url,
    internalToken: INTERNAL_TOKEN,
    log: () => undefined,
  };
}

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
  ai = await startFake((_req, res) => json(res, 500, {}));
  site = await startFake((_req, res) => json(res, 200, { ok: true }));
  deps = makeDeps(ai.url);
});
afterAll(async () => {
  await ai.close();
  await site.close();
  if (putKeys.length)
    await s3.send(
      new DeleteObjectsCommand({
        Bucket: s3cfg.publicBucket,
        Delete: { Objects: putKeys.map((Key) => ({ Key })) },
      }),
    );
  await t.close();
});
beforeEach(() => {
  ai.seen.length = 0;
  site.seen.length = 0;
  ai.handler = (_req, res) => json(res, 500, {});
});

const subject = (keys: string[]) => ({ kind: 'SUGGEST' as const, keys });
const aged = (id: string, seconds: number) =>
  t.db
    .update(aiJobs)
    .set({ createdAt: new Date(Date.now() - seconds * 1000) })
    .where(eq(aiJobs.id, id));

describe('handleSuggest', () => {
  it('a suggest job ends DONE with the cleaned suggestion', async () => {
    const keys = [`${run}/s1.webp`, `${run}/s2.webp`];
    for (const k of keys) await put(k, await photo());
    ai.handler = (_req, res) => json(res, 200, { suggestion: SUGGESTION });
    const { id } = await createJob(t.db, editor.id, 'SUGGEST', subject(keys));

    await handleSuggest(deps, id);

    expect(await getJob(t.db, id)).toMatchObject({ status: 'DONE', result: SUGGESTION, error: null });
    expect(ai.seen).toHaveLength(1);
    const req = ai.seen[0]!;
    expect([req.url, req.auth]).toEqual(['/suggest', `Bearer ${AI_TOKEN}`]);
    const body = JSON.parse(req.body.toString());
    expect(body.images).toHaveLength(2);
    expect(body.types).toContainEqual(expect.objectContaining({ key: 'shirt' }));
    expect(body.types[0]).toEqual({ key: expect.any(String), nameAr: expect.any(String) });
    expect(body.occasions.sort()).toEqual(['CASUAL', 'WEDDINGS', 'WINTER', 'WORK']);
    expect(body.deadline_s).toBeGreaterThan(145);
    expect(body.deadline_s).toBeLessThanOrEqual(150);
  });

  it('the AI down ends FAILED unavailable, and nothing throws', async () => {
    const key = `${run}/down.webp`;
    await put(key, await photo());
    const dead = await startFake(() => undefined);
    const url = dead.url;
    await dead.close(); // nothing listens there any more
    const { id } = await createJob(t.db, editor.id, 'SUGGEST', subject([key]));
    await expect(handleSuggest(makeDeps(url), id)).resolves.toBeUndefined();
    expect(await getJob(t.db, id)).toMatchObject({ status: 'FAILED', error: 'unavailable' });
  });

  it.each([
    [502, 'bad_output'],
    [504, 'timeout'],
    [503, 'unavailable'],
    [401, 'unavailable'],
    [500, 'unavailable'],
  ])('the service answering %i fails the job as %s', async (status, error) => {
    const key = `${run}/status-${status}.webp`;
    await put(key, await photo());
    ai.handler = (_req, res) => json(res, status, { error: 'x' });
    const { id } = await createJob(t.db, editor.id, 'SUGGEST', subject([key]));
    await handleSuggest(deps, id);
    expect(await getJob(t.db, id)).toMatchObject({ status: 'FAILED', error });
  });

  it('a job that waited long in the queue still runs: its 150 s count from its start (2026-12-07)', async () => {
    const key = `${run}/old.webp`;
    await put(key, await photo());
    ai.handler = (_req, res) => json(res, 200, { suggestion: SUGGESTION });
    const { id } = await createJob(t.db, editor.id, 'SUGGEST', subject([key]));
    await aged(id, 20 * 60); // 20 minutes behind photos
    const before = Date.now();
    await handleSuggest(deps, id);
    const job = await getJob(t.db, id);
    expect(job).toMatchObject({ status: 'DONE', result: SUGGESTION });
    expect(job!.startedAt!.getTime()).toBeGreaterThanOrEqual(before - 1_000); // set by the start
    expect(JSON.parse(ai.seen[0]!.body.toString()).deadline_s).toBeGreaterThan(145);
  });

  it('our own fetch gives up when the running limit runs out, and that is a timeout', async () => {
    const key = `${run}/slow.webp`;
    await put(key, await photo());
    ai.handler = () => undefined; // never answers
    const { id } = await createJob(t.db, editor.id, 'SUGGEST', subject([key]));
    // The clock: the start is now, every later reading 149 s on (about a second left).
    let readings = 0;
    const now = () => new Date(Date.now() + (readings++ === 0 ? 0 : 149_000));
    const started = Date.now();
    await handleSuggest({ ...deps, now }, id);
    expect(Date.now() - started).toBeLessThan(4_000);
    expect(await getJob(t.db, id)).toMatchObject({ status: 'FAILED', error: 'timeout' });
    expect(JSON.parse(ai.seen[0]!.body.toString()).deadline_s).toBeLessThanOrEqual(1.5);
  });

  it('a photo that is gone fails the job as unavailable', async () => {
    const { id } = await createJob(t.db, editor.id, 'SUGGEST', subject([`${run}/missing.webp`]));
    await handleSuggest(deps, id);
    expect(await getJob(t.db, id)).toMatchObject({ status: 'FAILED', error: 'unavailable' });
    expect(ai.seen).toHaveLength(0);
  });

  it('the same job delivered twice is applied once', async () => {
    const key = `${run}/twice.webp`;
    await put(key, await photo());
    ai.handler = (_req, res) => json(res, 200, { suggestion: SUGGESTION });
    const { id } = await createJob(t.db, editor.id, 'SUGGEST', subject([key]));
    await handleSuggest(deps, id);
    ai.handler = (_req, res) => json(res, 200, { suggestion: { ...SUGGESTION, nameAr: 'غيره' } });
    await handleSuggest(deps, id);
    expect(ai.seen).toHaveLength(1);
    expect(await getJob(t.db, id)).toMatchObject({ status: 'DONE', result: SUGGESTION });
  });
});

describe('handleTranslate', () => {
  const translateSubject = {
    kind: 'TRANSLATE' as const,
    nameAr: 'قميص كلاسيك',
    descriptionAr: null,
    materialAr: 'قطن',
    colorNamesAr: ['أزرق'],
  };

  it('a translate job ends DONE with the translation', async () => {
    ai.handler = (_req, res) => json(res, 200, TRANSLATION);
    const { id } = await createJob(t.db, editor.id, 'TRANSLATE', translateSubject);
    await handleTranslate(deps, id);
    expect(await getJob(t.db, id)).toMatchObject({ status: 'DONE', result: TRANSLATION });
    const req = ai.seen[0]!;
    expect([req.url, req.auth]).toEqual(['/translate', `Bearer ${AI_TOKEN}`]);
    const { deadline_s, ...rest } = JSON.parse(req.body.toString());
    expect(rest).toEqual({
      nameAr: 'قميص كلاسيك',
      descriptionAr: null,
      materialAr: 'قطن',
      colorNamesAr: ['أزرق'],
    });
    expect(deadline_s).toBeGreaterThan(55);
    expect(deadline_s).toBeLessThanOrEqual(60);
  });

  it('a translation gets 60 s from its start, however long it waited; a 503 is unavailable', async () => {
    ai.handler = (_req, res) => json(res, 200, TRANSLATION);
    const old = await createJob(t.db, editor.id, 'TRANSLATE', translateSubject);
    await aged(old.id, 200);
    await handleTranslate(deps, old.id);
    expect(await getJob(t.db, old.id)).toMatchObject({ status: 'DONE', result: TRANSLATION });
    const { deadline_s } = JSON.parse(ai.seen[0]!.body.toString());
    expect(deadline_s).toBeGreaterThan(55);
    expect(deadline_s).toBeLessThanOrEqual(60);

    ai.handler = (_req, res) => json(res, 503, { error: 'unavailable' });
    const down = await createJob(t.db, editor.id, 'TRANSLATE', translateSubject);
    await handleTranslate(deps, down.id);
    expect(await getJob(t.db, down.id)).toMatchObject({ status: 'FAILED', error: 'unavailable' });
  });
});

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

async function pendingUpload(rgb?: [number, number, number]) {
  const k = randomBytes(6).toString('hex');
  const publicKey = `${run}/clean-${k}.webp`;
  await put(publicKey, await photo(rgb));
  const [u] = await t.db
    .insert(uploads)
    .values({
      userId: editor.id,
      originalKey: `${run}/orig-${k}.jpg`,
      publicKey,
      width: 800,
      height: 1000,
      styleStatus: 'PENDING',
    })
    .returning();
  return u!;
}
const imageOf = async (uploadId: string) =>
  (await t.db.select().from(productImages).where(eq(productImages.uploadId, uploadId)))[0]!;
const uploadRow = async (id: string) => (await t.db.select().from(uploads).where(eq(uploads.id, id)))[0]!;

describe('handleStyle', () => {
  it('styles a photo that is still an upload', async () => {
    const u = await pendingUpload();
    ai.handler = cutoutOk;
    await handleStyle(deps, { uploadId: u.id });
    const row = await uploadRow(u.id);
    expect(row.styleStatus).toBe('READY');
    expect(row.styledKey).toMatch(/^styled\/[0-9a-f-]{36}\.webp$/);
    putKeys.push(row.styledKey!);
    expect(await exists(row.styledKey!)).toBe(true);
    expect(ai.seen[0]).toMatchObject({ url: '/cutout', auth: `Bearer ${AI_TOKEN}` });
    expect(site.seen).toHaveLength(0); // not on the site yet: nothing to refresh
  });

  it('a style result for a published photo asks the site to refresh', async () => {
    const u = await pendingUpload();
    const { code } = await createProduct(t.db, editor, draft([u.id]), 'publish');
    expect(await t.db.select().from(uploads).where(eq(uploads.id, u.id))).toHaveLength(0); // a save deletes it
    ai.handler = cutoutOk;

    await handleStyle(deps, { uploadId: u.id });

    const img = await imageOf(u.id);
    expect(img.styleStatus).toBe('READY');
    putKeys.push(img.styledKey!);
    expect(await exists(img.styledKey!)).toBe(true);
    expect(site.seen).toHaveLength(1);
    expect(site.seen[0]).toMatchObject({
      method: 'POST',
      url: '/api/internal/site-changed',
      auth: `Bearer ${INTERNAL_TOKEN}`,
    });
    expect(JSON.parse(site.seen[0]!.body.toString())).toEqual({ code });
  });

  it('a 503 from site-changed logs one line naming the likely cause, never the token', async () => {
    const u = await pendingUpload();
    const { code } = await createProduct(t.db, editor, draft([u.id]), 'publish');
    ai.handler = cutoutOk;
    const logs: string[] = [];
    site.handler = (_req, res) => json(res, 503, { error: 'unavailable' });
    try {
      await handleStyle({ ...deps, log: (m) => logs.push(m) }, { uploadId: u.id });
    } finally {
      site.handler = (_req, res) => json(res, 200, { ok: true });
    }
    putKeys.push((await imageOf(u.id)).styledKey!);
    expect(logs).toEqual([
      `site-changed answered 503 for ${code}: the web refuses a placeholder INTERNAL_TOKEN in production; set the same real token in both`,
    ]);
    expect(logs.join('\n')).not.toContain(INTERNAL_TOKEN);
  });

  it('works by image id, and a hidden product does not ask the site', async () => {
    const u = await pendingUpload();
    await createProduct(t.db, editor, draft([u.id]), 'hidden');
    const img = await imageOf(u.id);
    ai.handler = cutoutOk;
    await handleStyle(deps, { imageId: img.id });
    const after = await imageOf(u.id);
    expect(after.styleStatus).toBe('READY');
    putKeys.push(after.styledKey!);
    expect(site.seen).toHaveLength(0);
  });

  it('a photo deleted mid-styling stays deleted', async () => {
    const u = await pendingUpload();
    await createProduct(t.db, editor, draft([u.id]), 'publish');
    const img = await imageOf(u.id);
    ai.handler = async (req, res) => {
      await t.db.update(productImages).set({ deletedAt: new Date() }).where(eq(productImages.id, img.id));
      await cutoutOk(req, res);
    };
    await handleStyle(deps, { imageId: img.id });
    expect(await imageOf(u.id)).toMatchObject({ styleStatus: 'PENDING', styledKey: null });
    expect(site.seen).toHaveLength(0);
  });

  describe('a colour that moved', () => {
    const WHITE: [number, number, number] = [240, 238, 232];
    /** A cutout that greys a white shirt: the colour check rejects the card. */
    const greying: Fake['handler'] = async (req, res) => {
      res.setHeader('Content-Type', 'image/png');
      res.end(await ellipseCutout(req.body, { darken: 0.75 }));
    };
    /** Every PutObject the handler sends, as { Bucket, Key, ContentType }. */
    async function puts(call: () => Promise<void>) {
      const spy = vi.spyOn(s3, 'send');
      try {
        await call();
        return spy.mock.calls
          .map(([c]) => c)
          .filter((c) => c instanceof PutObjectCommand)
          .map((c) => {
            const { Bucket, Key, ContentType } = (c as PutObjectCommand).input;
            return { Bucket, Key, ContentType };
          });
      } finally {
        spy.mockRestore();
      }
    }
    const originalsHas = (key: string) =>
      s3.send(new GetObjectCommand({ Bucket: s3cfg.originalsBucket, Key: key })).then(
        async (o) => ({ type: o.ContentType, bytes: (await o.Body!.transformToByteArray()).length }),
        () => null,
      );

    it('keeps the rejected card privately, under rejected/, and never in the public bucket', async () => {
      const u = await pendingUpload(WHITE);
      ai.handler = greying;
      const sent = await puts(() => handleStyle(deps, { uploadId: u.id }));

      const key = `rejected/${u.id}.webp`;
      expect(sent).toEqual([{ Bucket: s3cfg.originalsBucket, Key: key, ContentType: 'image/webp' }]);
      expect(await uploadRow(u.id)).toMatchObject({
        styleStatus: 'COLOR_CHANGED',
        styledKey: null,
        rejectedKey: key,
      });
      expect(await originalsHas(key)).toMatchObject({ type: 'image/webp', bytes: expect.any(Number) });
      expect(await exists(key)).toBe(false); // not in the public bucket
    });

    it('a published photo styled by image id keeps it under its own id', async () => {
      const u = await pendingUpload(WHITE);
      await createProduct(t.db, editor, draft([u.id]), 'hidden');
      const img = await imageOf(u.id);
      ai.handler = greying;
      const sent = await puts(() => handleStyle(deps, { imageId: img.id }));

      const key = `rejected/${img.id}.webp`;
      expect(sent).toEqual([{ Bucket: s3cfg.originalsBucket, Key: key, ContentType: 'image/webp' }]);
      expect(await imageOf(u.id)).toMatchObject({
        styleStatus: 'COLOR_CHANGED',
        styledKey: null,
        rejectedKey: key,
      });
    });

    it('a failed private put still records COLOR_CHANGED, with no rejected copy and nothing public', async () => {
      const u = await pendingUpload(WHITE);
      ai.handler = greying;
      const real = s3.send.bind(s3);
      const tried: { Bucket?: string; Key?: string }[] = [];
      const spy = vi.spyOn(s3, 'send').mockImplementation(((cmd: unknown) => {
        if (cmd instanceof PutObjectCommand) {
          tried.push({ Bucket: cmd.input.Bucket, Key: cmd.input.Key });
          if (cmd.input.Bucket === s3cfg.originalsBucket) return Promise.reject(new Error('S3 is down'));
        }
        return real(cmd as never);
      }) as typeof s3.send);
      const logs: string[] = [];
      try {
        // The warning must not be lost: no throw, so no retry of the cutout and no FAILED at the end.
        await expect(
          handleStyle({ ...deps, log: (m) => logs.push(m) }, { uploadId: u.id }),
        ).resolves.toBeUndefined();
      } finally {
        spy.mockRestore();
      }
      expect(tried).toEqual([{ Bucket: s3cfg.originalsBucket, Key: `rejected/${u.id}.webp` }]);
      expect(await uploadRow(u.id)).toMatchObject({
        styleStatus: 'COLOR_CHANGED',
        styledKey: null,
        rejectedKey: null,
      });
      expect(ai.seen).toHaveLength(1);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toContain(`rejected/${u.id}.webp`);
    });

    it('a READY photo puts nothing in the originals bucket', async () => {
      const u = await pendingUpload();
      ai.handler = cutoutOk;
      const sent = await puts(() => handleStyle(deps, { uploadId: u.id }));
      const row = await uploadRow(u.id);
      putKeys.push(row.styledKey!);
      expect(sent.map((p) => p.Bucket)).toEqual([s3cfg.publicBucket]);
      expect(row).toMatchObject({ styleStatus: 'READY', rejectedKey: null });
    });
  });

  it('an empty mask writes FAILED and does not throw', async () => {
    const u = await pendingUpload();
    ai.handler = async (req, res) => {
      res.setHeader('Content-Type', 'image/png');
      res.end(await ellipseCutout(req.body, { fraction: 0 }));
    };
    await handleStyle(deps, { uploadId: u.id });
    expect(await uploadRow(u.id)).toMatchObject({
      styleStatus: 'FAILED',
      styledKey: null,
      rejectedKey: null,
    });
  });

  it('a photo with no source is dropped quietly', async () => {
    ai.handler = cutoutOk;
    const nothing = '00000000-0000-4000-8000-000000000000';
    await expect(handleStyle(deps, { uploadId: nothing })).resolves.toBeUndefined();
    await expect(handleStyle(deps, { imageId: nothing })).resolves.toBeUndefined();
    expect(ai.seen).toHaveLength(0);
    // a deleted photo has no source either
    const u = await pendingUpload();
    await createProduct(t.db, editor, draft([u.id]), 'hidden');
    const img = await imageOf(u.id);
    await t.db.update(productImages).set({ deletedAt: new Date() }).where(eq(productImages.id, img.id));
    await handleStyle(deps, { uploadId: u.id });
    await handleStyle(deps, { imageId: img.id });
    expect(ai.seen).toHaveLength(0);
  });

  it('a target that is no longer PENDING is skipped: no AI call, no put, no result', async () => {
    // Expired (FAILED), kept as the original after a colour change (COLOR_CHANGED), a duplicate job
    // after the result landed (READY), or reset (NONE): the styling is no longer wanted.
    ai.handler = cutoutOk;
    const spy = vi.spyOn(s3, 'send');
    try {
      for (const status of ['FAILED', 'COLOR_CHANGED', 'READY', 'NONE'] as const) {
        const styledKey = status === 'READY' ? `${run}/styled-before.webp` : null;
        const up = await pendingUpload();
        await t.db.update(uploads).set({ styleStatus: status, styledKey }).where(eq(uploads.id, up.id));
        await handleStyle(deps, { uploadId: up.id });
        expect(await uploadRow(up.id)).toMatchObject({ styleStatus: status, styledKey });

        const im = await pendingUpload();
        await createProduct(t.db, editor, draft([im.id]), 'publish');
        const img = await imageOf(im.id);
        await t.db
          .update(productImages)
          .set({ styleStatus: status, styledKey, useOriginal: status === 'COLOR_CHANGED' })
          .where(eq(productImages.id, img.id));
        await handleStyle(deps, { imageId: img.id });
        await handleStyle(deps, { uploadId: im.id }); // the upload is gone: its photo is the target
        expect(await imageOf(im.id)).toMatchObject({ styleStatus: status, styledKey });
      }
      // The only puts are this test's own clean copies, under `${run}/`.
      const handlerPuts = spy.mock.calls
        .map(([c]) => c)
        .filter((c) => c instanceof PutObjectCommand)
        .map((c) => (c as PutObjectCommand).input.Key)
        .filter((k) => !k?.startsWith(`${run}/`));
      expect(handlerPuts).toEqual([]);
    } finally {
      spy.mockRestore();
    }
    expect(ai.seen).toHaveLength(0);
    expect(site.seen).toHaveLength(0);
  });

  it('the AI being down throws, so the queue retries; the photo waits again meanwhile', async () => {
    const u = await pendingUpload();
    ai.handler = (_req, res) => json(res, 503, { error: 'unavailable' });
    await expect(handleStyle(deps, { uploadId: u.id })).rejects.toThrow(/unavailable/);
    // Not final yet, and not running: its 3 minutes start again with the next attempt.
    expect(await uploadRow(u.id)).toMatchObject({ styleStatus: 'PENDING', styleStartedAt: null });
  });

  it("marks the photo started right before the AI call, at the worker's clock; the result clears it", async () => {
    const u = await pendingUpload();
    const at = new Date('2026-12-07T10:00:00Z');
    let startedDuringCall: Date | null = null;
    ai.handler = async (req, res) => {
      startedDuringCall = (await uploadRow(u.id)).styleStartedAt;
      await cutoutOk(req, res);
    };
    await handleStyle({ ...deps, now: () => at }, { uploadId: u.id });
    expect(startedDuringCall).toEqual(at);
    const row = await uploadRow(u.id);
    putKeys.push(row.styledKey!);
    expect(row).toMatchObject({ styleStatus: 'READY', styleStartedAt: null });
  });
});
