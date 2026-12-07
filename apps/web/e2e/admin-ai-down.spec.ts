/**
 * The AI buttons with the worker down (decision 2026-12-07): "ترجم تاني من العربي", the suggestions
 * and "جرّب المعالجة تاني" show their approved failure at once, well under every limit, and work
 * again. These run on the second e2e server, whose queue no worker serves (E2E_NO_WORKER_PREFIX):
 * its worker heartbeat is never there, exactly as when the worker is down, while the e2e worker
 * keeps running for the other specs. No new words: the failures are the approved ones. As the owner:
 * the editor's 60 uploads per 10 minutes go to the P5 specs.
 */
import { test, expect, type Page } from '@playwright/test';
import { and, desc, eq } from 'drizzle-orm';
import { Queue } from 'bullmq';
import { AI_QUEUE, AI_RUNNING_LIMIT_MS, workerAliveKey } from '@newlook/core/ai';
import { aiJobs, auditLogs, productImages, products, users, variants } from '@newlook/db';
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
const OFFLINE = 'ماتحفظش، النت ضعيف. جرّب تاني.';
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

/** The owner's latest job of this kind. */
const latestJob = (kind: 'SUGGEST' | 'TRANSLATE') =>
  withDb(async (db) => {
    const [owner] = await db.select().from(users).where(eq(users.username, E2E_USER.username));
    const [job] = await db
      .select({ status: aiJobs.status, error: aiJobs.error, createdAt: aiJobs.createdAt })
      .from(aiJobs)
      .where(and(eq(aiJobs.kind, kind), eq(aiJobs.createdBy, owner!.id)))
      .orderBy(desc(aiJobs.createdAt))
      .limit(1);
    return job ?? null;
  });

/** A product with one photo, added by hand and published on this server. */
async function publish(page: Page, nameAr: string): Promise<string> {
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
  const code = await publish(page, 'قميص تجربة من غير worker');
  await page.goto(`/admin/products/${code}`);
  const again = page.getByRole('button', { name: 'ترجم تاني من العربي' });
  const failed = status(page, TRANSLATION_FAILED);

  expect(AT_ONCE_MS).toBeLessThan(AI_RUNNING_LIMIT_MS.TRANSLATE);
  let last = 0;
  for (const press of [() => again.click(), () => failed.getByRole('button', { name: 'جرّب تاني' }).click()]) {
    const started = Date.now();
    await press();
    await expect(failed).toBeVisible(AT_ONCE);
    // A new job each press, already FAILED on the start's answer.
    await expect
      .poll(async () => (await latestJob('TRANSLATE'))?.createdAt.getTime() ?? 0, AT_ONCE)
      .toBeGreaterThan(last);
    const job = (await latestJob('TRANSLATE'))!;
    expect(job).toMatchObject({ status: 'FAILED', error: 'unavailable' });
    last = job.createdAt.getTime();
    expect(Date.now() - started).toBeLessThan(AT_ONCE_MS);
    await expect(again).toBeEnabled(); // usable again at once
  }
});

test('the suggestions show their failed block at once, and جرّب تاني works again', async ({ page }) => {
  await page.goto('/admin/products/new');
  await page.getByLabel('اختار صور من الموبايل').setInputFiles([fixture('rotated-gps.jpg')]);
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
  const started = Date.now();
  await page.getByRole('link', { name: 'التالي' }).click();
  const failed = status(page, SUGGESTIONS_FAILED);
  await expect(failed).toBeVisible(AT_ONCE);
  expect(Date.now() - started).toBeLessThan(AT_ONCE_MS);
  expect(await latestJob('SUGGEST')).toMatchObject({ status: 'FAILED', error: 'unavailable' });

  const before = (await latestJob('SUGGEST'))!.createdAt;
  const retry = failed.getByRole('button', { name: 'جرّب تاني' });
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(failed).toBeVisible(AT_ONCE);
  const after = (await latestJob('SUGGEST'))!;
  expect(after.createdAt.getTime()).toBeGreaterThan(before.getTime()); // a new job, failed at once too
  expect(after).toMatchObject({ status: 'FAILED', error: 'unavailable' });
});

test('جرّب المعالجة تاني leaves the photo FAILED at once, with its جرّب تاني, which works again', async ({
  page,
}) => {
  const code = await publish(page, 'قميص تجربة تنضيف من غير worker');
  // Its colour moved when it was cleaned (as the worker writes it): StateBadImage's board.
  const imageId = await withDb(async (db) => {
    const [img] = await db
      .select({ id: productImages.id })
      .from(productImages)
      .innerJoin(variants, eq(variants.id, productImages.variantId))
      .innerJoin(products, eq(products.id, variants.productId))
      .where(eq(products.code, code));
    await db
      .update(productImages)
      .set({ styleStatus: 'COLOR_CHANGED', colorDelta: 12 })
      .where(eq(productImages.id, img!.id));
    return img!.id;
  });
  const styleOf = () =>
    withDb(
      async (db) =>
        (
          await db
            .select({ s: productImages.styleStatus })
            .from(productImages)
            .where(eq(productImages.id, imageId))
        )[0]!.s,
    );

  await page.goto(`/admin/products/${code}/photos/${imageId}`);
  let started = Date.now();
  await page.getByRole('button', { name: 'جرّب المعالجة تاني' }).click();
  await expect(page.getByText(OFFLINE)).toBeVisible(AT_ONCE);
  // The photo is FAILED again: back on the edit screen, with its "جرّب تاني".
  await expect(page).toHaveURL(new RegExp(`/admin/products/${code}$`), AT_ONCE);
  const retry = page.getByRole('button', { name: 'جرّب تاني', exact: true });
  await expect(retry).toBeEnabled(AT_ONCE);
  expect(Date.now() - started).toBeLessThan(AT_ONCE_MS);
  expect(await styleOf()).toBe('FAILED');

  // Pressed again: it reaches the server (a second audited restyle), and fails at once again.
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
  expect(await restyles()).toBe(1);
  started = Date.now();
  await retry.click();
  await expect.poll(restyles, AT_ONCE).toBe(2);
  await expect(retry).toBeEnabled(AT_ONCE);
  expect(Date.now() - started).toBeLessThan(AT_ONCE_MS);
  expect(await styleOf()).toBe('FAILED');
  await expect(page.getByText(OFFLINE).first()).toBeVisible();
  await expect(page.getByText('بتتنضّف…')).toHaveCount(0);
});
