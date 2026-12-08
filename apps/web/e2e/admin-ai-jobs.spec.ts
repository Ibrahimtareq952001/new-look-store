/**
 * AI jobs from the admin (P6), end to end: the web server queues, the e2e worker runs the job
 * against the stub (e2e/ai-stub.ts), and the site shows the result. The upload with the queue
 * down is a unit test (src/app/admin/api/uploads/route.test.ts): the upload limit shares Redis.
 * These specs upload as the owner: the editor's 60 uploads per 10 minutes go to the P5 specs.
 */
import { readFile } from 'node:fs/promises';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { Queue } from 'bullmq';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { AI_QUEUE, jobOptionsFor, type AiQueueData } from '@newlook/core/ai';
import { productImages, uploads, users } from '@newlook/db';
import { createJob } from '@newlook/db/ai';
import { E2E_AI_URL, E2E_AI_WAIT_MS, E2E_INTERNAL_TOKEN, E2E_QUEUE_PREFIX } from './ai-env';
import { holdCatalogAfterPhotos, withDb } from './db';
import { e2eOrigin } from './e2e-env';
import { E2E_USER } from './global-setup';
import { aiOff, loginAs } from './helpers';

// The server's own origin, which api/uploads accepts; not .env's SITE_URL, a dev server's.
const SITE = e2eOrigin();
const fixture = (name: string) => new URL(`../src/lib/admin/fixtures/${name}`, import.meta.url).pathname;

// The worker styles one photo at a time, after whatever the specs beside this one uploaded. A test
// here waits on two jobs: 180 s covers two E2E_AI_WAIT_MS and the rest.
test.describe.configure({ timeout: 180_000 });

let redis: Redis;
let queue: Queue<AiQueueData>;
test.beforeAll(() => {
  redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:16379', { maxRetriesPerRequest: null });
  queue = new Queue<AiQueueData>(AI_QUEUE, { connection: redis, prefix: E2E_QUEUE_PREFIX });
});
test.afterAll(async () => {
  await fetch(`${E2E_AI_URL}/__e2e/release`, { method: 'POST' }); // even after a failed hold test
  await queue.close();
  redis.disconnect();
});

async function upload(page: Page, name: string): Promise<{ id: string; publicKey: string }> {
  const res = await page.request.post('/admin/api/uploads', {
    headers: { Origin: SITE },
    multipart: { photo: { name, mimeType: 'image/jpeg', buffer: await readFile(fixture(name)) } },
  });
  expect(res.status()).toBe(200);
  const { id } = (await res.json()) as { id: string };
  const [row] = await withDb((db) => db.select().from(uploads).where(eq(uploads.id, id)));
  return { id, publicKey: row!.publicKey };
}

const uploadStyle = (id: string) =>
  withDb(async (db) => {
    const [r] = await db
      .select({ status: uploads.styleStatus, key: uploads.styledKey })
      .from(uploads)
      .where(eq(uploads.id, id));
    return r ?? null;
  });

const photoStyle = (uploadId: string) =>
  withDb(async (db) => {
    const [r] = await db
      .select({ status: productImages.styleStatus, key: productImages.styledKey })
      .from(productImages)
      .where(eq(productImages.uploadId, uploadId));
    return r ?? null;
  });

/** True once the worker has finished the styling job, including its call to site-changed. */
const styleJobGone = async (uploadId: string) => (await queue.getJob(`style-${uploadId}`)) === undefined;

/** Add a product with one photo through the real screens and publish it. */
async function publishWithPhoto(page: Page, name: string): Promise<{ code: string; uploadId: string }> {
  await aiOff(page); // filled by hand: a suggestion landing halfway is admin-add's to test
  await page.goto('/admin/products/new');
  const uploaded = page.waitForResponse(
    (r) => r.url().endsWith('/admin/api/uploads') && r.request().method() === 'POST',
  );
  await page.getByLabel('اختار صور من الموبايل').setInputFiles([fixture('rotated-gps.jpg')]);
  const { id: uploadId } = (await (await uploaded).json()) as { id: string };
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
  await page.getByRole('link', { name: 'التالي' }).click();
  await page.getByLabel('اسم المنتج').fill(name);
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await page.getByRole('radio', { name: 'كحلي' }).check();
  await page.getByRole('button', { name: 'الشغل' }).click();
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible({ timeout: 15_000 });
  return { code: new URL(page.url()).searchParams.get('published')!, uploadId };
}

/** The photo a customer sees: the product page's first photo, or the product's card on /collection. */
const productPhoto = (site: Page) => site.locator('main img').first();
const cardPhoto = (site: Page, code: string) => site.locator(`a[href$="/p/${code}"] img`);

async function editorPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await loginAs(page, 'editor');
  return page;
}

test('an uploaded photo is styled by the worker, and a white shirt whose colour moved is not used', async ({
  page,
}) => {
  await loginAs(page, 'owner');
  const plain = await upload(page, 'rotated-gps.jpg');
  const white = await upload(page, 'ai-white-shirt.jpg');

  await expect
    .poll(() => uploadStyle(plain.id), { timeout: E2E_AI_WAIT_MS })
    .toMatchObject({ status: 'READY' });
  const { key } = (await uploadStyle(plain.id))!;
  expect(key).toMatch(/^styled\/[0-9a-f-]{36}\.webp$/);
  const styled = await page.request.get(
    `${process.env.S3_PUBLIC_URL ?? 'http://localhost:8333/public'}/${key}`,
  );
  expect(styled.headers()['content-type']).toBe('image/webp');

  await expect
    .poll(() => uploadStyle(white.id), { timeout: E2E_AI_WAIT_MS })
    .toEqual({ status: 'COLOR_CHANGED', key: null });
});

test('a job can be read only with a session, and only by the person who started it', async ({
  page,
  browser,
  playwright,
}) => {
  await loginAs(page, 'owner');
  const photo = await upload(page, 'rotated-gps.jpg');
  const dark = await upload(page, 'ai-dark.jpg');
  const ownerId = await withDb(
    async (db) => (await db.select().from(users).where(eq(users.username, E2E_USER.username)))[0]!.id,
  );
  const start = async (key: string) => {
    const { id } = await withDb((db) => createJob(db, ownerId, 'SUGGEST', { kind: 'SUGGEST', keys: [key] }));
    const data: AiQueueData = { kind: 'SUGGEST', jobId: id };
    await queue.add(data.kind, data, jobOptionsFor(data));
    return id;
  };
  const good = await start(photo.publicKey);
  const bad = await start(dark.publicKey);
  const read = (p: Page, id: string) => p.request.get(`/admin/api/ai/jobs/${id}`);

  const anonymous = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  const anon = await anonymous.get(`/admin/api/ai/jobs/${good}`);
  expect(anon.status()).toBe(401);
  expect(anon.headers()['cache-control']).toBe('no-store');
  await anonymous.dispose();

  const editor = await editorPage(browser);
  expect((await read(editor, good)).status()).toBe(404); // another person's job
  await editor.context().close();

  // The stub answers after 1.5 s; the result is the bare suggestion, as stored.
  await expect
    .poll(async () => ((await (await read(page, good)).json()) as { status: string }).status, {
      timeout: E2E_AI_WAIT_MS,
    })
    .toBe('DONE');
  const done = (await (await read(page, good)).json()) as { status: string; result: Record<string, unknown> };
  expect(Object.keys(done).sort()).toEqual(['result', 'status']);
  expect(done.result).toMatchObject({ nameAr: 'قميص تجربة مقترح', typeKey: 'shirt', occasions: ['WORK'] });

  await expect
    .poll(async () => (await read(page, bad)).json(), { timeout: E2E_AI_WAIT_MS })
    .toEqual({ status: 'FAILED', error: 'bad_output' });
});

test('site-changed refuses a wrong token', async ({ request }) => {
  const post = (headers: Record<string, string>) =>
    request.post('/api/internal/site-changed', { headers, data: { code: 'NL-0001' } });
  expect((await post({})).status()).toBe(401);
  expect((await post({ Authorization: 'Bearer wrong' })).status()).toBe(401);
  expect((await post({ Authorization: E2E_INTERNAL_TOKEN })).status()).toBe(401);
  expect((await post({ Authorization: `Bearer ${E2E_INTERNAL_TOKEN}` })).status()).toBe(200);
});

test('a styled photo reaches the site after publish', async ({ page, browser }) => {
  await loginAs(page, 'owner');
  const { code, uploadId } = await publishWithPhoto(page, 'قميص تجربة ستايل');
  await expect
    .poll(() => photoStyle(uploadId), { timeout: E2E_AI_WAIT_MS })
    .toMatchObject({ status: 'READY' });
  await expect.poll(() => styleJobGone(uploadId), { timeout: E2E_AI_WAIT_MS }).toBe(true);
  const site = await browser.newPage();
  await site.goto(`/p/${code}`);
  await expect(productPhoto(site)).toHaveAttribute('src', /\/styled\/[0-9a-f-]{36}\.webp$/);
  await site.close();
});

test('the first visit after a styled photo lands already shows it', async ({ page, browser }) => {
  // The styling waits at the stub until the product is published and its pages were visited with
  // the clean copy, so the result lands on pages the site already has (NLK-66, ADR 0005).
  expect((await fetch(`${E2E_AI_URL}/__e2e/hold`, { method: 'POST' })).status).toBe(200);
  let code = '';
  let uploadId = '';
  try {
    await loginAs(page, 'owner');
    ({ code, uploadId } = await publishWithPhoto(page, 'قميص تجربة أول زيارة'));
    const before = await browser.newPage();
    await before.goto(`/p/${code}`);
    await expect(productPhoto(before)).toHaveAttribute('src', /\/products\/[0-9a-f-]{36}\.webp$/);
    await before.goto('/collection');
    await expect(cardPhoto(before, code)).toHaveAttribute('src', /\/products\/[0-9a-f-]{36}\.webp$/);
    await before.close();
    expect(await photoStyle(uploadId)).toMatchObject({ status: 'PENDING' });
  } finally {
    await fetch(`${E2E_AI_URL}/__e2e/release`, { method: 'POST' });
  }

  await expect.poll(() => styleJobGone(uploadId), { timeout: E2E_AI_WAIT_MS }).toBe(true);
  expect(await photoStyle(uploadId)).toMatchObject({ status: 'READY' });
  // No pause: the product page first, then the list.
  const site = await browser.newPage();
  await site.goto(`/p/${code}`);
  await expect(productPhoto(site)).toHaveAttribute('src', /\/styled\/[0-9a-f-]{36}\.webp$/);
  await site.goto('/collection');
  await expect(cardPhoto(site, code)).toHaveAttribute('src', /\/styled\/[0-9a-f-]{36}\.webp$/);
  await site.close();
});

// NLK-119: the test above, flaky in CI. A catalog read that began before the styled copy landed
// (another save's warming, or a customer) was still going when the first visit after it came. The
// visit renders on its own (NLK-116), but its catalog read joined that one ('use cache' shares one
// read across requests) and got its cards, the clean copy; the page it stored kept them until the
// next product change. Held here in the database, so the overlap happens on every run.
test('the first visit after a styled photo lands shows it while a catalog read from before it is still going', async ({
  page,
  request,
}) => {
  expect((await fetch(`${E2E_AI_URL}/__e2e/hold`, { method: 'POST' })).status).toBe(200);
  let hold: Awaited<ReturnType<typeof holdCatalogAfterPhotos>> | null = null;
  try {
    let uploadId = '';
    let code = '';
    try {
      await loginAs(page, 'owner');
      ({ code, uploadId } = await publishWithPhoto(page, 'قميص تجربة أول زيارة'));
      expect(await photoStyle(uploadId)).toMatchObject({ status: 'PENDING' });

      // A product change expires the lists. A visit to /collection starts a render whose catalog
      // read gets the cards (the clean copy) and then waits in the database for its facet counts.
      hold = await holdCatalogAfterPhotos();
      const changed = await request.post('/api/internal/site-changed', {
        headers: { authorization: `Bearer ${E2E_INTERNAL_TOKEN}` },
        data: { code },
      });
      expect(changed.status()).toBe(200);
      const early = request.get('/collection');
      await expect.poll(() => hold!.waiting('%WITH base AS%')).toBeGreaterThan(0);
      await expect.poll(() => hold!.waiting('%count(*) OVER ()%')).toBeGreaterThan(0);
      await hold.keepFacets();
      await page.waitForTimeout(500); // the second card query (the covers) ends
      expect(await hold.waiting('%WITH base AS%')).toBeGreaterThan(0);
      expect(await photoStyle(uploadId)).toMatchObject({ status: 'PENDING' });

      await fetch(`${E2E_AI_URL}/__e2e/release`, { method: 'POST' });
      await expect.poll(() => styleJobGone(uploadId), { timeout: E2E_AI_WAIT_MS }).toBe(true);
      const styled = (await photoStyle(uploadId))!;
      expect(styled).toMatchObject({ status: 'READY' });

      // The first visit since the styled copy landed. The read from before it may show the clean copy;
      // this visit may not.
      const late = request.get('/collection');
      await page.waitForTimeout(500);
      await hold.release();
      await early;
      const html = await (await late).text();
      expect(html).toContain(code);
      expect(html).toContain(`/${styled.key}`);
    } finally {
      await fetch(`${E2E_AI_URL}/__e2e/release`, { method: 'POST' });
    }
  } finally {
    await hold?.release();
  }
});
