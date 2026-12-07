/**
 * The AI buttons with the worker down (decisions 2026-12-07): "ترجم تاني من العربي" and the
 * suggestions show their approved failure at once, well under every limit, and work again;
 * "جرّب المعالجة تاني" and a failed photo's "جرّب تاني" touch nothing and say the cleaning is not
 * available now (35110ee). These run on the second e2e server, whose queue no worker serves
 * (E2E_NO_WORKER_PREFIX): its worker heartbeat is never there, exactly as when the worker is down,
 * while the e2e worker keeps running for the other specs. As the owner: the editor's 60 uploads per
 * 10 minutes go to the P5 specs. Other owner specs run beside this one, so every job it reads is
 * found by what this test made (its product's name, its upload's key), never as "the latest".
 */
import { test, expect, type Page } from '@playwright/test';
import { and, desc, eq, sql } from 'drizzle-orm';
import { Queue } from 'bullmq';
import { AI_QUEUE, AI_RUNNING_LIMIT_MS, workerAliveKey } from '@newlook/core/ai';
import { aiJobs, auditLogs, productImages, products, uploads, users, variants } from '@newlook/db';
import { E2E_NO_WORKER_PREFIX } from './ai-env';
import { withDb } from './db';
import { E2E_PORT, e2eOrigin } from './e2e-env';
import { E2E_USER } from './global-setup';
import { loginAs } from './helpers';
import { withE2eRedis } from './redis';

test.use({ baseURL: e2eOrigin(E2E_PORT + 1) });

const fixture = (name: string) => new URL(`../src/lib/admin/fixtures/${name}`, import.meta.url).pathname;
/** The approved failures (lib/admin/copy.ts). */
const TRANSLATION_FAILED = 'الترجمة ماشتغلتش المرة دي. اكتبها بإيدك، أو جرّب تاني.';
const SUGGESTIONS_FAILED = 'الاقتراحات ماشتغلتش المرة دي';
/** Approved 2026-12-07 (docs/decisions.md 35110ee): the restyle with the worker down. */
const UNAVAILABLE = 'المعالجة مش متاحة دلوقتي. جرّب تاني بعد شوية.';
/** "At once": the start's own answer, not a poll (2 s) and far from the shortest limit (60 s). */
const AT_ONCE_MS = 5_000;
const AT_ONCE = { timeout: AT_ONCE_MS };

const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

test.beforeAll(async () => {
  // The premise: no heartbeat under this server's prefix.
  expect(await withE2eRedis((r) => r.exists(workerAliveKey(E2E_NO_WORKER_PREFIX)))).toBe(0);
});
test.afterAll(async () => {
  // Nothing was queued under the dead prefix: with no heartbeat, nothing is added.
  await withE2eRedis(async (r) => {
    const queue = new Queue(AI_QUEUE, { connection: r, prefix: E2E_NO_WORKER_PREFIX });
    try {
      expect(await queue.count()).toBe(0);
    } finally {
      await queue.close();
    }
  });
});
test.beforeEach(async ({ page }) => {
  await loginAs(page, 'owner');
});

/** This run's own names, so a rerun on the same database never reads an older run's jobs. */
const RUN = Date.now().toString(36);

/** The owner's jobs this test made, newest first: a translation of `nameAr`, or suggestions from `key`. */
const jobsOf = (of: { nameAr: string } | { key: string }) =>
  withDb(async (db) => {
    const [owner] = await db.select().from(users).where(eq(users.username, E2E_USER.username));
    return db
      .select({ id: aiJobs.id, status: aiJobs.status, error: aiJobs.error })
      .from(aiJobs)
      .where(
        and(
          eq(aiJobs.createdBy, owner!.id),
          'nameAr' in of
            ? and(eq(aiJobs.kind, 'TRANSLATE'), sql`${aiJobs.subject}->>'nameAr' = ${of.nameAr}`)
            : and(
                eq(aiJobs.kind, 'SUGGEST'),
                sql`${aiJobs.subject}->'keys' @> ${JSON.stringify([of.key])}::jsonb`,
              ),
        ),
      )
      .orderBy(desc(aiJobs.createdAt));
  });

/** A product with one photo, added by hand and published on this server. */
async function publish(page: Page, nameAr: string): Promise<string> {
  nameAr = `${nameAr} ${RUN}`;
  await page.goto('/admin/products/new');
  await page.getByLabel('اختار صور من الموبايل').setInputFiles([fixture('rotated-gps.jpg')]);
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
  await page.getByRole('link', { name: 'التالي' }).click();
  await page.getByRole('textbox', { name: 'اسم المنتج', exact: true }).fill(nameAr);
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await page.getByRole('radio', { name: 'كحلي' }).check();
  await page.getByRole('button', { name: 'الشغل' }).click();
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible({ timeout: 15_000 });
  return new URL(page.url()).searchParams.get('published')!;
}

test('ترجم تاني من العربي shows the failed translation at once, and the button works again', async ({
  page,
}) => {
  const nameAr = `قميص تجربة من غير worker ${RUN}`;
  const code = await publish(page, 'قميص تجربة من غير worker');
  await page.goto(`/admin/products/${code}`);
  const again = page.getByRole('button', { name: 'ترجم تاني من العربي' });
  const failed = status(page, TRANSLATION_FAILED);

  expect(AT_ONCE_MS).toBeLessThan(AI_RUNNING_LIMIT_MS.TRANSLATE);
  let count = 0;
  for (const press of [() => again.click(), () => failed.getByRole('button', { name: 'جرّب تاني' }).click()]) {
    const started = Date.now();
    await press();
    await expect(failed).toBeVisible(AT_ONCE);
    // A new job each press, of this product's Arabic, already FAILED on the start's answer.
    await expect.poll(async () => (await jobsOf({ nameAr })).length, AT_ONCE).toBe(++count);
    expect((await jobsOf({ nameAr }))[0]).toMatchObject({ status: 'FAILED', error: 'unavailable' });
    expect(Date.now() - started).toBeLessThan(AT_ONCE_MS);
    await expect(again).toBeEnabled(); // usable again at once
  }
});

test('the suggestions show their failed block at once, and جرّب تاني works again', async ({ page }) => {
  await page.goto('/admin/products/new');
  // This test's own upload: its suggestions are the jobs that read its key.
  const uploaded = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/admin/api/uploads',
  );
  await page.getByLabel('اختار صور من الموبايل').setInputFiles([fixture('rotated-gps.jpg')]);
  const { id: uploadId } = (await (await uploaded).json()) as { id: string };
  const key = await withDb(
    async (db) =>
      (await db.select({ k: uploads.publicKey }).from(uploads).where(eq(uploads.id, uploadId)))[0]!.k,
  );
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
  const started = Date.now();
  await page.getByRole('link', { name: 'التالي' }).click();
  const failed = status(page, SUGGESTIONS_FAILED);
  await expect(failed).toBeVisible(AT_ONCE);
  expect(Date.now() - started).toBeLessThan(AT_ONCE_MS);
  await expect.poll(async () => (await jobsOf({ key })).length, AT_ONCE).toBe(1);
  expect((await jobsOf({ key }))[0]).toMatchObject({ status: 'FAILED', error: 'unavailable' });

  const retry = failed.getByRole('button', { name: 'جرّب تاني' });
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(failed).toBeVisible(AT_ONCE);
  // A new job, failed at once too.
  await expect.poll(async () => (await jobsOf({ key })).length, AT_ONCE).toBe(2);
  expect((await jobsOf({ key }))[0]).toMatchObject({ status: 'FAILED', error: 'unavailable' });
});

test("جرّب المعالجة تاني and a failed photo's جرّب تاني touch nothing, say the cleaning is not available, and work again", async ({
  page,
}) => {
  const code = await publish(page, 'قميص تجربة تنضيف من غير worker');
  const imageId = await withDb(async (db) => {
    const [img] = await db
      .select({ id: productImages.id })
      .from(productImages)
      .innerJoin(variants, eq(variants.id, productImages.variantId))
      .innerJoin(products, eq(products.id, variants.productId))
      .where(eq(products.code, code));
    return img!.id;
  });
  /** The photo as stored, every column; and its product's restyle audit rows. */
  const photo = () =>
    withDb(async (db) => (await db.select().from(productImages).where(eq(productImages.id, imageId)))[0]!);
  const restyles = () =>
    withDb(
      async (db) =>
        (
          await db
            .select({ id: auditLogs.id })
            .from(auditLogs)
            .where(and(eq(auditLogs.action, 'image.restyle'), eq(auditLogs.entityId, code)))
        ).length,
    );
  const setStyle = (v: Partial<typeof productImages.$inferInsert>) =>
    withDb((db) => db.update(productImages).set(v).where(eq(productImages.id, imageId)));
  const unavailable = page.getByText(UNAVAILABLE);

  /** Press twice: each time the line shows at once, the button works again, and nothing changed. */
  async function pressTwice(button: () => ReturnType<Page['getByRole']>) {
    const before = await photo();
    for (let i = 0; i < 2; i++) {
      const started = Date.now();
      await expect(button()).toBeEnabled(AT_ONCE);
      await button().click();
      await expect(unavailable.first()).toBeVisible(AT_ONCE);
      expect(Date.now() - started).toBeLessThan(AT_ONCE_MS);
      await expect(button()).toBeEnabled(AT_ONCE);
      expect(await photo()).toEqual(before);
      expect(await restyles()).toBe(0);
    }
    await expect(page.getByText('بتتنضّف…')).toHaveCount(0);
  }

  // StateBadImage: its colour moved when it was cleaned (as the worker writes it).
  await setStyle({ styleStatus: 'COLOR_CHANGED', colorDelta: 12 });
  await page.goto(`/admin/products/${code}/photos/${imageId}`);
  await pressTwice(() => page.getByRole('button', { name: 'جرّب المعالجة تاني' }));
  await expect(page).toHaveURL(new RegExp(`/admin/products/${code}/photos/${imageId}$`));

  // The edit screen: a photo whose styling failed, with its "جرّب تاني".
  await setStyle({ styleStatus: 'FAILED', colorDelta: null });
  await page.goto(`/admin/products/${code}`);
  await pressTwice(() => page.getByRole('button', { name: 'جرّب تاني', exact: true }));
});
