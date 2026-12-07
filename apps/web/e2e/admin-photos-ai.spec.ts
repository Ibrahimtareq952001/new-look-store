/**
 * Cleaned photos (P6, Task 9): the tag on each photo, and StateBadImage ("لون القطعة اتغيّر") for
 * a photo whose colour moved, with its rejected styled copy beside the original (Task 9b). The e2e worker styles every upload against the stub (e2e/ai-stub.ts):
 * a photo whose top-left pixel is white (ai-white-shirt.jpg) comes back greyed, so the colour
 * check marks it COLOR_CHANGED; any other photo comes back READY.
 * These specs upload as the owner: the editor's 60 uploads per 10 minutes go to the P5 specs.
 */
import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { and, asc, eq } from 'drizzle-orm';
import { auditLogs, productImages, products, variants } from '@newlook/db';
import { E2E_AI_URL, E2E_INTERNAL_TOKEN } from './ai-env';
import { withDb } from './db';
import { aiOff, loginAs, smallTargets, TOUCH_ADMIN_MIN } from './helpers';

const fixture = (name: string) => new URL(`../src/lib/admin/fixtures/${name}`, import.meta.url).pathname;
const BAD = 'لون القطعة اتغيّر بعد المعالجة';

// The worker styles one photo at a time, after whatever the specs beside this one uploaded.
test.describe.configure({ timeout: 180_000 });

const hold = async () =>
  expect((await fetch(`${E2E_AI_URL}/__e2e/hold`, { method: 'POST' })).status).toBe(200);
const release = () => fetch(`${E2E_AI_URL}/__e2e/release`, { method: 'POST' });

test.beforeEach(async ({ page }) => {
  await loginAs(page, 'owner');
  await aiOff(page); // filled by hand: the suggestions are admin-add's to test
});
test.afterAll(async () => {
  await release(); // even after a failed test that held the stub
});

/** A product's live photos in order, with their styling. */
const photosOf = (code: string) =>
  withDb((db) =>
    db
      .select({
        id: productImages.id,
        status: productImages.styleStatus,
        useOriginal: productImages.useOriginal,
        processedKey: productImages.processedKey,
        styledKey: productImages.styledKey,
        rejectedKey: productImages.rejectedKey,
      })
      .from(productImages)
      .innerJoin(variants, eq(variants.id, productImages.variantId))
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.code, code)))
      .orderBy(asc(productImages.position)),
  );

/** Add a product with these photos through the real screens and publish it (colour كحلي). */
async function publish(page: Page, name: string, photos: string[]): Promise<string> {
  await page.goto('/admin/products/new');
  await page.getByLabel('اختار صور من الموبايل').setInputFiles(photos.map(fixture));
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(photos.length);
  await page.getByRole('link', { name: 'التالي' }).click();
  await page.getByLabel('اسم المنتج').fill(name);
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await page.getByRole('radio', { name: 'كحلي' }).check();
  await page.getByRole('button', { name: 'الشغل' }).click();
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible({ timeout: 15_000 });
  return new URL(page.url()).searchParams.get('published')!;
}

/** Wait until the worker has written these statuses, in photo order. */
async function styled(code: string, statuses: string[]) {
  await expect
    .poll(async () => (await photosOf(code)).map((p) => p.status), { timeout: 120_000 })
    .toEqual(statuses);
}

const tile = (page: Page, n: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('img', { name: `صورة ${n}` }) });

/** Both StateBadImage photos: shown, loaded (a 200 and real pixels), and side by side. */
async function bothPhotos(page: Page) {
  const figures = page.locator('main figure');
  await expect(figures).toHaveCount(2);
  const imgs = [page.getByRole('img', { name: 'بعد المعالجة' }), page.getByRole('img', { name: 'الأصلية' })];
  for (const img of imgs) {
    await expect(img).toBeVisible();
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth))
      .toBeGreaterThan(0);
    const src = (await img.getAttribute('src'))!;
    expect((await page.request.get(src)).status(), src).toBe(200);
  }
  // The board's 2-column grid: the two frames on one row, each inside the screen.
  const [a, b] = [(await figures.nth(0).boundingBox())!, (await figures.nth(1).boundingBox())!];
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
  const width = page.viewportSize()!.width;
  for (const box of [a, b]) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
  // RTL: the rejected copy first, at the inline start (the right), as on the board.
  expect(a.x).toBeGreaterThan(b.x);
}

/** The photo a customer sees on the product page. */
async function sitePhoto(page: Page, code: string): Promise<string | null> {
  const site = await page.context().browser()!.newPage();
  await site.goto(`/p/${code}`);
  const src = await site.locator('main img').first().getAttribute('src');
  await site.close();
  return src;
}

/** The white shirt, published and marked COLOR_CHANGED by the worker; the edit screen open. */
async function whiteShirt(page: Page, name: string): Promise<string> {
  const code = await publish(page, name, ['ai-white-shirt.jpg']);
  await styled(code, ['COLOR_CHANGED']);
  await page.goto(`/admin/products/${code}`);
  return code;
}

test('a photo shows بتتنضّف… then اتنضّفت', async ({ page }) => {
  await hold();
  try {
    await page.goto('/admin/products/new');
    await page.getByLabel('اختار صور من الموبايل').setInputFiles(fixture('rotated-gps.jpg'));
    await expect(tile(page, '١').getByText('بتتنضّف…')).toBeVisible({ timeout: 15_000 });
  } finally {
    await release();
  }
  await expect(tile(page, '١').getByText('اتنضّفت')).toBeVisible({ timeout: 120_000 });
  await expect(tile(page, '١').getByText('بتتنضّف…')).toHaveCount(0);
});

test('a white shirt whose colour moved shows لون القطعة اتغيّر and the site keeps the clean copy', async ({
  page,
}) => {
  // Held, so the edit screen is open while the photo is still cleaning: it updates by itself.
  await hold();
  let code = '';
  try {
    code = await publish(page, 'قميص تجربة لون اتغير', ['ai-white-shirt.jpg']);
    await page.goto(`/admin/products/${code}`);
    await expect(tile(page, '١').getByText('بتتنضّف…')).toBeVisible();
  } finally {
    await release();
  }
  await expect(tile(page, '١').getByRole('link', { name: BAD })).toBeVisible({ timeout: 120_000 });
  await expect(tile(page, '١').getByText('صورة أصلية')).toBeVisible();

  await tile(page, '١').getByRole('link', { name: BAD }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('قميص تجربة لون اتغير');
  await expect(page.getByText('الصور · اللون كحلي', { exact: true })).toBeVisible();
  const status = page.getByRole('status').filter({ hasText: BAD });
  await expect(status).toContainText('استخدم الصورة الأصلية، أو جرّب المعالجة تاني.');
  await expect(page.getByText('الأصلية', { exact: true })).toBeVisible();
  await expect(page.getByText('خلفية المحل، بس اللون صح')).toBeVisible();
  await expect(page.getByText('بعد المعالجة', { exact: true })).toBeVisible();
  await expect(page.getByText('اللون مش مظبوط', { exact: true })).toBeVisible();
  await bothPhotos(page);
  for (const name of ['استخدم الأصلية', 'جرّب المعالجة تاني', 'امسح الصورة دي'])
    await expect(page.getByRole('button', { name })).toBeVisible();
  await expect(
    page.getByText(
      'الصورة الأصلية بتتحفظ دايمًا ومابتتمسحش. النظام بيقارن لون القطعة قبل وبعد، ولو الفرق كبير بيظهر التنبيه ده.',
    ),
  ).toBeVisible();
  const [photo] = await photosOf(code);
  await expect(page.getByRole('img', { name: 'الأصلية' })).toHaveAttribute(
    'src',
    new RegExp(`${photo!.processedKey}$`),
  );
  // The rejected copy: private (originals bucket), served only through the admin with a session.
  expect(photo!.rejectedKey).toMatch(/^rejected\/[0-9a-f-]{36}\.webp$/);
  const rejectedSrc = (await page.getByRole('img', { name: 'بعد المعالجة' }).getAttribute('src'))!;
  const served = await page.request.get(rejectedSrc);
  expect(served.headers()['content-type']).toBe('image/webp');
  expect(served.headers()['cache-control']).toBe('private, no-store');
  const anonymous = await page.context().browser()!.newContext();
  expect((await anonymous.request.get(new URL(rejectedSrc, page.url()).href)).status()).toBe(401);
  await anonymous.close();
  const publicUrl = process.env.S3_PUBLIC_URL ?? 'http://localhost:8333/public';
  expect((await page.request.get(`${publicUrl}/${photo!.rejectedKey}`)).ok()).toBe(false);

  // The site still shows the clean copy, never the rejected one.
  const onSite = await sitePhoto(page, code);
  expect(onSite).toMatch(/\/products\/[0-9a-f-]{36}\.webp$/);
  expect(onSite).toMatch(new RegExp(`${photo!.processedKey}$`));
});

test('استخدم الأصلية keeps the clean copy for good', async ({ page, request }) => {
  const code = await whiteShirt(page, 'قميص تجربة الأصلية');
  await tile(page, '١').getByRole('link', { name: BAD }).click();
  await page.getByRole('button', { name: 'استخدم الأصلية' }).click();

  await expect(page).toHaveURL(new RegExp(`/admin/products/${code}$`));
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  await expect(tile(page, '١').getByText('صورة أصلية')).toBeVisible();
  await expect(tile(page, '١').getByRole('link', { name: BAD })).toHaveCount(0);
  // A kept original can still be cleaned again, from under the photo (final review 2, Important 1).
  await expect(tile(page, '١').getByRole('button', { name: 'جرّب المعالجة تاني' })).toBeVisible();
  const [photo] = await photosOf(code);
  expect(photo).toMatchObject({ useOriginal: true, status: 'COLOR_CHANGED' });
  const audit = await withDb((db) =>
    db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityId, code), eq(auditLogs.action, 'image.original'))),
  );
  expect(audit).toHaveLength(1);

  // A good styled photo that lands later (a styling run again) still does not replace it.
  await withDb((db) =>
    db
      .update(productImages)
      .set({ styleStatus: 'READY', styledKey: `styled/${randomUUID()}.webp` })
      .where(eq(productImages.id, photo!.id)),
  );
  const told = await request.post('/api/internal/site-changed', {
    headers: { Authorization: `Bearer ${E2E_INTERNAL_TOKEN}` },
    data: { code },
  });
  expect(told.status()).toBe(200);
  expect(await sitePhoto(page, code)).toMatch(new RegExp(`${photo!.processedKey}$`));
  await page.reload();
  await expect(tile(page, '١').getByText('صورة أصلية')).toBeVisible();
  await expect(tile(page, '١').getByText('اتنضّفت')).toHaveCount(0);
});

test('جرّب المعالجة تاني runs it again', async ({ page }) => {
  const code = await whiteShirt(page, 'قميص تجربة تاني');
  await tile(page, '١').getByRole('link', { name: BAD }).click();
  await hold();
  try {
    await page.getByRole('button', { name: 'جرّب المعالجة تاني' }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/products/${code}$`));
    await expect(tile(page, '١').getByText('بتتنضّف…')).toBeVisible();
    expect((await photosOf(code))[0]!.status).toBe('PENDING');
    const audit = await withDb((db) =>
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityId, code), eq(auditLogs.action, 'image.restyle'))),
    );
    expect(audit).toHaveLength(1);
  } finally {
    await release();
  }
  // The same white shirt greys again, and the edit screen shows it without a reload.
  await expect(tile(page, '١').getByRole('link', { name: BAD })).toBeVisible({ timeout: 120_000 });
  expect((await photosOf(code))[0]!.status).toBe('COLOR_CHANGED');
});

test('a READY photo: استخدم الأصلية under it, then جرّب المعالجة تاني brings the cleaned one back', async ({
  page,
}) => {
  // Spec §8, screen 4: undo a cleaning the family doesn't like (final review 2, Important 1).
  await page.setViewportSize({ width: 360, height: 800 });
  const code = await publish(page, 'قميص تجربة رجوع للأصلية', ['rotated-gps.jpg']);
  await styled(code, ['READY']);
  const [ready] = await photosOf(code);
  const endsWith = (key: string | null) => new RegExp(`${key}$`);
  await expect.poll(() => sitePhoto(page, code), { timeout: 60_000 }).toMatch(endsWith(ready!.styledKey));

  await page.goto(`/admin/products/${code}`);
  const photo = tile(page, '١');
  await expect(photo.getByText('اتنضّفت')).toBeVisible();
  await expect(photo.getByRole('button', { name: 'جرّب المعالجة تاني' })).toHaveCount(0);
  await photo.getByRole('button', { name: 'استخدم الأصلية' }).click();
  await expect(photo.getByText('صورة أصلية')).toBeVisible();
  await expect(photo.getByRole('button', { name: 'استخدم الأصلية' })).toHaveCount(0);
  expect((await photosOf(code))[0]).toMatchObject({ useOriginal: true, status: 'READY' });
  await expect.poll(() => sitePhoto(page, code), { timeout: 60_000 }).toMatch(endsWith(ready!.processedKey));

  // Its one button now, at 360px: inside the screen and big enough for a finger.
  await expect(photo.getByRole('button', { name: 'جرّب المعالجة تاني' })).toBeVisible();
  expect(await smallTargets(page, TOUCH_ADMIN_MIN)).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  await hold();
  try {
    await photo.getByRole('button', { name: 'جرّب المعالجة تاني' }).click();
    await expect(photo.getByText('بتتنضّف…')).toBeVisible();
    expect((await photosOf(code))[0]).toMatchObject({ useOriginal: false, status: 'PENDING' });
  } finally {
    await release();
  }
  await expect(photo.getByText('اتنضّفت')).toBeVisible({ timeout: 120_000 });
  await styled(code, ['READY']);
  const [again] = await photosOf(code);
  expect(again!.useOriginal).toBe(false);
  await expect.poll(() => sitePhoto(page, code), { timeout: 60_000 }).toMatch(endsWith(again!.styledKey));
  await expect(photo.getByRole('button', { name: 'استخدم الأصلية' })).toBeVisible();
});

test("a second tap while a photo's button is on its way does nothing", async ({ page }) => {
  // The button swaps in place ("استخدم الأصلية" → "جرّب المعالجة تاني"), so a second tap must not
  // restyle a photo the person just turned down (final review 2, re-review).
  const code = await publish(page, 'قميص تجربة دوستين', ['rotated-gps.jpg']);
  await styled(code, ['READY']);
  await page.goto(`/admin/products/${code}`);
  const photo = tile(page, '١');
  await expect(photo.getByText('اتنضّفت')).toBeVisible();

  // Each server action from this screen waits until the gate opens.
  let open = () => {};
  let actions = 0;
  await page.route(`**/admin/products/${code}`, async (route) => {
    const req = route.request();
    if (req.method() === 'POST' && 'next-action' in req.headers()) {
      actions++;
      await new Promise<void>((resolve) => (open = resolve));
    }
    await route.continue();
  });
  const auditOf = (action: string) =>
    withDb((db) =>
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityId, code), eq(auditLogs.action, action))),
    );

  const keep = photo.getByRole('button', { name: 'استخدم الأصلية' });
  await keep.click();
  await expect(keep).toBeDisabled();
  await keep.click({ force: true }); // the second tap
  await expect.poll(() => actions).toBe(1);
  open();
  await expect(photo.getByText('صورة أصلية')).toBeVisible();
  const restyle = photo.getByRole('button', { name: 'جرّب المعالجة تاني' });
  await expect(restyle).toBeEnabled();
  expect(actions).toBe(1);
  expect((await photosOf(code))[0]).toMatchObject({ useOriginal: true, status: 'READY' });
  expect(await auditOf('image.original')).toHaveLength(1);
  expect(await auditOf('image.restyle')).toHaveLength(0);

  // The same for "جرّب المعالجة تاني": one tap, one restyle.
  await restyle.click();
  await expect(restyle).toBeDisabled();
  await restyle.click({ force: true });
  await expect.poll(() => actions).toBe(2);
  open();
  await expect(photo.getByRole('button', { name: 'جرّب المعالجة تاني' })).toHaveCount(0);
  expect(await auditOf('image.restyle')).toHaveLength(1);
  await page.unroute(`**/admin/products/${code}`);
});

test('a failed photo shows صورة أصلية and جرّب تاني, which runs it again', async ({ page }) => {
  const code = await publish(page, 'قميص تجربة فشلت', ['rotated-gps.jpg']);
  await styled(code, ['READY']);
  const [photo] = await photosOf(code);
  // As the worker leaves a photo whose styling failed twice (or the sweep, after 10 minutes).
  await withDb((db) =>
    db
      .update(productImages)
      .set({ styleStatus: 'FAILED', styledKey: null })
      .where(eq(productImages.id, photo!.id)),
  );
  await page.goto(`/admin/products/${code}`);
  await expect(tile(page, '١').getByText('صورة أصلية')).toBeVisible();
  await tile(page, '١').getByRole('button', { name: 'جرّب تاني' }).click();
  await expect(tile(page, '١').getByText('اتنضّفت')).toBeVisible({ timeout: 120_000 });
  await expect(tile(page, '١').getByRole('button', { name: 'جرّب تاني' })).toHaveCount(0);
});

test('a photo the site shows styled is READY on the admin, whatever its stored status (NLK-114)', async ({
  page,
}) => {
  const code = await publish(page, 'قميص تجربة التطابق', ['rotated-gps.jpg', 'rotated-gps.jpg']);
  await styled(code, ['READY', 'READY']);
  const [first, second] = await photosOf(code);
  // Rows as an out-of-date screen or the heartbeat-then-add race leave them: the earlier styled copy
  // is still there, the status is not READY.
  await withDb(async (db) => {
    await db.update(productImages).set({ styleStatus: 'FAILED' }).where(eq(productImages.id, first!.id));
    await db
      .update(productImages)
      .set({ styleStatus: 'COLOR_CHANGED', colorDelta: 12, rejectedKey: `rejected/${second!.id}.webp` })
      .where(eq(productImages.id, second!.id));
  });
  const before = await photosOf(code);
  await page.goto(`/admin/products/${code}`);
  for (const n of ['١', '٢']) {
    const photo = tile(page, n);
    await expect(photo.getByText('اتنضّفت')).toBeVisible();
    await expect(photo.getByRole('button', { name: 'استخدم الأصلية' })).toBeVisible();
    for (const gone of ['صورة أصلية', 'بتتنضّف…'])
      await expect(photo.getByText(gone, { exact: true })).toHaveCount(0);
    await expect(photo.getByRole('button', { name: 'جرّب تاني' })).toHaveCount(0);
    await expect(photo.getByRole('button', { name: 'جرّب المعالجة تاني' })).toHaveCount(0);
    await expect(photo.getByRole('link', { name: BAD })).toHaveCount(0);
  }
  // The site shows that same styled copy.
  expect(await sitePhoto(page, code)).toMatch(new RegExp(`${first!.styledKey}$`));
  // StateBadImage for such a photo is the edit screen, as for a READY one.
  await page.goto(`/admin/products/${code}/photos/${second!.id}`);
  await expect(page).toHaveURL(new RegExp(`/admin/products/${code}$`));
  // Nothing was written by looking.
  expect(await photosOf(code)).toEqual(before);
});

test('the tags fit a 360px phone', async ({ page }) => {
  const code = await publish(page, 'قميص تجربة ٣٦٠', [
    'ai-white-shirt.jpg',
    'rotated-gps.jpg',
    'rotated-gps.jpg',
  ]);
  await styled(code, ['COLOR_CHANGED', 'READY', 'READY']);
  const third = (await photosOf(code))[2]!;
  await withDb((db) =>
    db
      .update(productImages)
      .set({ styleStatus: 'FAILED', styledKey: null })
      .where(eq(productImages.id, third.id)),
  );
  for (const width of [page.viewportSize()!.width, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/admin/products/${code}`);
    await expect(tile(page, '١').getByText('صورة أصلية')).toBeVisible();
    await expect(tile(page, '١').getByRole('link', { name: BAD })).toBeVisible();
    await expect(tile(page, '٢').getByText('اتنضّفت')).toBeVisible();
    await expect(tile(page, '٣').getByRole('button', { name: 'جرّب تاني' })).toBeVisible();
    // A READY photo's "استخدم الأصلية" comes after ↑ ↓ and "خليها الغلاف" (NLK-70).
    await expect(tile(page, '٢').getByRole('button')).toHaveText([
      '×',
      '↑',
      '↓',
      'خليها الغلاف',
      'استخدم الأصلية',
    ]);
    expect(await smallTargets(page, TOUCH_ADMIN_MIN), `${width}px`).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${width}px`).toBeLessThanOrEqual(0);
    // The tag sits on the photo: ↑ ↓ and "خليها الغلاف" are where they are without tags.
    for (const n of ['١', '٢', '٣']) {
      const frame = (await tile(page, n).getByRole('img').boundingBox())!;
      const tag = (await tile(page, n)
        .getByText(/^(اتنضّفت|صورة أصلية)$/)
        .boundingBox())!;
      expect(tag.y, `tag ${n} inside its photo`).toBeGreaterThanOrEqual(frame.y - 1);
      expect(tag.y + tag.height, `tag ${n} inside its photo`).toBeLessThanOrEqual(frame.y + frame.height + 1);
    }
  }
  // The bad-image screen at 360px too, with both photos in its 2-column grid.
  await tile(page, '١').getByRole('link', { name: BAD }).click();
  await expect(page.getByRole('button', { name: 'استخدم الأصلية' })).toBeVisible();
  await bothPhotos(page);
  expect(await smallTargets(page, TOUCH_ADMIN_MIN)).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  // A photo with no rejected copy (an older row, or the copy failed to store): the original alone.
  const first = (await photosOf(code))[0]!;
  await withDb((db) =>
    db.update(productImages).set({ rejectedKey: null }).where(eq(productImages.id, first.id)),
  );
  await page.reload();
  await expect(page.locator('main figure')).toHaveCount(1);
  await expect(page.getByRole('img', { name: 'بعد المعالجة' })).toHaveCount(0);
  await expect(page.getByText('اللون مش مظبوط')).toHaveCount(0);
  const original = page.getByRole('img', { name: 'الأصلية' });
  await expect
    .poll(() => original.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth))
    .toBeGreaterThan(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});
