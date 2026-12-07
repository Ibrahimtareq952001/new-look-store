import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { test, expect, type Page } from '@playwright/test';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { aiOff, loginAs, saveAndWait } from './helpers';
import { originalKeysOf, siteNamesOf } from './db';

const fixture = (name: string) => new URL(`../src/lib/admin/fixtures/${name}`, import.meta.url).pathname;

test.beforeEach(async ({ page }) => {
  await loginAs(page, 'editor');
  await aiOff(page); // these fill the add screens by hand (P5)
});

/** Task 6's add screen, through the UI: a blazer (S–4XL) with two photos, published. */
async function publishWithOneColour(page: Page, name: string, colour: string, hex?: string): Promise<string> {
  await page.goto('/admin/products/new');
  await page
    .getByLabel('اختار صور من الموبايل')
    .setInputFiles([fixture('rotated-gps.jpg'), fixture('transparent.png')]);
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(2);
  await page.getByRole('link', { name: 'التالي' }).click();
  await page.getByLabel('اسم المنتج').fill(name);
  await page.getByLabel('النوع').selectOption({ label: 'بليزر' });
  await page.getByLabel('اللون', { exact: true }).fill(colour);
  if (hex) await page.getByLabel('لون تاني').fill(hex);
  await page.getByRole('button', { name: 'الشغل' }).click();
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible();
  return new URL(page.url()).searchParams.get('published')!;
}

/** "لون جديد" through the UI, with one photo and every size open. */
async function addColour(page: Page, code: string, colour: string) {
  await page.goto(`/admin/products/${code}/colours/new`);
  await page.getByLabel('صوّر كمان').setInputFiles(fixture('transparent.png'));
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
  await page.getByLabel('اسم اللون', { exact: true }).fill(colour);
  await page.getByRole('button', { name: 'ضيف اللون' }).click();
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
}

test('the acceptance path: a product in two colours, then a size closed', async ({ page }) => {
  const code = await publishWithOneColour(page, 'بليزر تجربة قبول', 'كحلي');
  await page.getByRole('button', { name: 'ضيف لون تاني للمنتج ده' }).click();
  await expect(page.getByText('الألوان الموجودة')).toBeVisible();
  await expect(page.getByText('المتوفر من اللون ده (S لـ 4XL)')).toBeVisible();
  await page.getByLabel('صوّر كمان').setInputFiles(fixture('transparent.png'));
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
  await page.getByLabel('اسم اللون', { exact: true }).fill('رمادي فحمي');
  await page.getByRole('button', { name: 'ضيف اللون' }).click();
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  const card = page.getByRole('article').filter({ hasText: code });
  await expect(card).toContainText('رمادي فحمي');
  await saveAndWait(page, () =>
    card
      .getByRole('group', { name: /رمادي فحمي/ })
      .getByRole('button', { name: 'XL متوفر', exact: true })
      .click(),
  );
  const site = await page.context().newPage();
  await site.goto(`/p/${code}`);
  await site
    .getByRole('group', { name: 'اللون' })
    .getByRole('button', { name: /رمادي فحمي/ })
    .click();
  await expect(
    site.getByRole('group', { name: 'المقاس' }).getByRole('button', { name: 'XL خلصان', exact: true }),
  ).toBeVisible();
});

test('hiding a product takes it off the site at once; showing it brings it back', async ({ page }) => {
  const code = await publishWithOneColour(page, 'بليزر تجربة إخفاء', 'أسود');
  await page.goto(`/admin/products/${code}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('تعديل المنتج');
  await page.getByLabel('ظاهر على الموقع').uncheck();
  await saveAndWait(page, () => page.getByRole('button', { name: 'احفظ التعديلات' }).click());
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  const site = await page.context().newPage();
  expect((await site.goto(`/p/${code}`))?.status()).toBe(404);
  await page.getByLabel('ظاهر على الموقع').check();
  await saveAndWait(page, () => page.getByRole('button', { name: 'احفظ التعديلات' }).click());
  expect((await site.goto(`/p/${code}`))?.status()).toBe(200);
});

test('"ظاهر" on a product with no photo is refused and says what is missing', async ({ page }) => {
  await page.goto('/admin/products/new');
  await page.getByRole('link', { name: 'التالي' }).click();
  await page.getByLabel('اسم المنتج').fill('قميص تجربة من غير صور');
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await page.getByRole('radio', { name: 'كحلي' }).check();
  await page.getByRole('button', { name: 'الشغل' }).click();
  await page.getByRole('button', { name: 'احفظه مخفي' }).click();
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  const code = new URL(page.url()).searchParams.get('saved')!;
  await page.goto(`/admin/products/${code}`);
  await page.getByLabel('ظاهر على الموقع').check();
  await saveAndWait(page, () => page.getByRole('button', { name: 'احفظ التعديلات' }).click());
  await expect(page.getByText('ضيف صورة واحدة على الأقل')).toBeVisible();
  await expect(page.getByText('اتحفظ ✓')).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('ظاهر على الموقع')).not.toBeChecked();
});

test('reordering photos changes the site cover', async ({ page }) => {
  const code = await publishWithOneColour(page, 'بليزر تجربة غلاف', 'بيج');
  await page.goto(`/admin/products/${code}`);
  const second = page.getByRole('img', { name: 'صورة ٢' });
  const file = (src: string | null) => new URL(src!, 'http://x').pathname.split('/').pop();
  const wanted = file(await second.getAttribute('src'));
  const tile = page.getByRole('listitem').filter({ has: second });
  await saveAndWait(page, () => tile.getByRole('button', { name: 'خليها الغلاف' }).click());
  // Known by either of its files: the worker styles the photos just published, and a styled copy
  // that lands after `wanted` was read is what the admin then shows (NLK-115). The file first,
  // then its names: a styled key is in the database before any screen can show it.
  const first = page.getByRole('img', { name: 'صورة ١' });
  await expect
    .poll(async () => {
      const shown = file(await first.getAttribute('src'));
      return (await siteNamesOf(wanted!)).includes(shown!);
    })
    .toBe(true);
  const site = await page.context().newPage();
  await site.goto(`/p/${code}`);
  const cover = file(await site.locator('main img').first().getAttribute('src'));
  expect(await siteNamesOf(wanted!)).toContain(cover); // the clean copy, or its styled copy (P6)
});

test('the only colour has no delete; deleting a second colour asks first', async ({ page }) => {
  const code = await publishWithOneColour(page, 'بليزر تجربة ألوان', 'كحلي');
  await page.goto(`/admin/products/${code}`);
  await expect(page.getByRole('region', { name: 'كحلي' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'امسح اللون ده' })).toHaveCount(0);
  await addColour(page, code, 'بيج');
  await page.goto(`/admin/products/${code}`);
  await expect(page.getByRole('button', { name: 'امسح اللون ده' })).toHaveCount(2);
  await page.getByRole('region', { name: 'بيج' }).getByRole('button', { name: 'امسح اللون ده' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('تمسح اللون بيج وصوره من الموقع؟');
  await dialog.getByRole('button', { name: 'لأ' }).click();
  await expect(page.getByRole('region', { name: 'بيج' })).toBeVisible();
});

test('a deleted colour leaves the site but its original stays in storage', async ({ page }) => {
  const code = await publishWithOneColour(page, 'بليزر تجربة مسح', 'كحلي');
  await addColour(page, code, 'زيتي');
  const [key] = await originalKeysOf(code, 'زيتي');
  expect(key).toBeTruthy();
  await page.goto(`/admin/products/${code}`);
  await page.getByRole('region', { name: 'زيتي' }).getByRole('button', { name: 'امسح اللون ده' }).click();
  await saveAndWait(page, () => page.getByRole('dialog').getByRole('button', { name: 'امسح' }).click());
  await expect(page.getByRole('region', { name: 'زيتي' })).toHaveCount(0);
  const site = await page.context().newPage();
  await site.goto(`/p/${code}`);
  await expect(site.getByRole('heading', { level: 1 })).toHaveText('بليزر تجربة مسح');
  await expect(site.getByRole('button', { name: /زيتي/ })).toHaveCount(0);
  const cfg = s3ConfigFromEnv();
  const s3 = createS3Client(cfg);
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: cfg.originalsBucket, Key: key }));
    expect(head.$metadata.httpStatusCode).toBe(200);
  } finally {
    s3.destroy();
  }
});

test('deleting one photo takes it off the admin and the site; its original stays in storage', async ({
  page,
}) => {
  const code = await publishWithOneColour(page, 'بليزر تجربة مسح صورة', 'كحلي');
  const [key] = await originalKeysOf(code, 'كحلي');
  await page.goto(`/admin/products/${code}`);
  const file = (src: string | null) => new URL(src!, 'http://x').pathname.split('/').pop()!;
  const first = page.getByRole('img', { name: 'صورة ١' });
  const gone = file(await first.getAttribute('src'));
  await first.locator('xpath=ancestor::li[1]').getByRole('button', { name: 'امسح الصورة' }).click();
  await expect(page.getByRole('dialog')).toContainText('امسح الصورة؟');
  await saveAndWait(page, () => page.getByRole('dialog').getByRole('button', { name: 'امسح' }).click());
  await page.reload();
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
  const site = await page.context().newPage();
  await site.goto(`/p/${code}`);
  const shown = await site
    .locator('main img')
    .evaluateAll((imgs) => imgs.map((i) => i.getAttribute('src') ?? ''));
  expect(shown.length).toBeGreaterThan(0);
  for (const name of await siteNamesOf(gone)) expect(shown.map(file)).not.toContain(name);
  const cfg = s3ConfigFromEnv();
  const s3 = createS3Client(cfg);
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: cfg.originalsBucket, Key: key }));
    expect(head.$metadata.httpStatusCode).toBe(200);
  } finally {
    s3.destroy();
  }
});

test('narrowing the range drops sizes on every colour', async ({ page }) => {
  const code = await publishWithOneColour(page, 'بليزر تجربة مقاسات', 'كحلي');
  await addColour(page, code, 'بيج');
  await page.goto(`/admin/products/${code}`);
  await page.getByLabel('من', { exact: true }).selectOption('M');
  await page.getByLabel('لـ', { exact: true }).selectOption('XL');
  await saveAndWait(page, () => page.getByRole('button', { name: 'احفظ التعديلات' }).click());
  await page.goto(`/admin?q=${code}`);
  const card = page.getByRole('article').filter({ hasText: code });
  await expect(card.getByRole('button', { name: 'M متوفر' })).toHaveCount(2);
  await expect(card.getByRole('button', { name: 'XL متوفر', exact: true })).toHaveCount(2);
  await expect(card.getByRole('button', { name: /^S / })).toHaveCount(0);
  await expect(card.getByRole('button', { name: /^2XL / })).toHaveCount(0);
});

test('filling the English name and colour clears "ترجمة ناقصة" from the list', async ({ page }) => {
  const code = await publishWithOneColour(page, 'بليزر تجربة ترجمة', 'تركواز', '#40E0D0');
  const card = page.getByRole('article').filter({ hasText: code });
  await expect(card).toContainText('ترجمة ناقصة');
  await page.goto(`/admin/products/${code}`);
  await expect(page.getByText('الترجمة الإنجليزي ناقصة')).toBeVisible();
  await expect(page.getByText('ناقصة', { exact: true })).toHaveCount(2); // the name and the colour
  await page.getByLabel('الاسم بالإنجليزي').fill('Test blazer');
  await page.getByLabel('اسم اللون بالإنجليزي').fill('Turquoise');
  await page.getByRole('button', { name: 'احفظ الترجمة' }).click();
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  await page.goto(`/admin?q=${code}`);
  await expect(page.getByRole('article').filter({ hasText: code })).not.toContainText('ترجمة ناقصة');
});

test('"احفظ التعديلات" keeps the colour\'s English name typed next to it', async ({ page }) => {
  const code = await publishWithOneColour(page, 'بليزر تجربة ترجمة اللون', 'فيروزي', '#30D5C8');
  await page.goto(`/admin/products/${code}`);
  await page.getByLabel('الاسم بالإنجليزي').fill('Test blazer');
  await page.getByLabel('اسم اللون بالإنجليزي').fill('Turquoise');
  await saveAndWait(page, () => page.getByRole('button', { name: 'احفظ التعديلات' }).click());
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('اسم اللون بالإنجليزي')).toHaveValue('Turquoise');
  await expect(page.getByText('الترجمة الإنجليزي ناقصة')).toHaveCount(0);
});

// Not the HTTP status: with Cache Components the shell (and its 200) is sent before the page's
// request-time check runs, so a notFound() here keeps the 200 and Next adds noindex instead
// (next/dist/docs/app/api-reference/file-conventions/loading.md, "Status codes").
test('an unknown code is 404', async ({ page }) => {
  for (const url of ['/admin/products/NL-9999', '/admin/products/NL-9999/colours/new']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'الصفحة دي مش موجودة' })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
  }
});
