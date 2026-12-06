import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { loginAs } from './helpers';

const fixture = (name: string) => new URL(`../src/lib/admin/fixtures/${name}`, import.meta.url).pathname;

test.beforeEach(async ({ page }) => {
  await loginAs(page, 'editor');
});

/** Step 1 with two photos, then on to step 2. */
async function photosThenNext(page: Page) {
  await page.goto('/admin');
  await page.getByRole('link', { name: 'منتج جديد' }).click();
  await expect(page.getByText('خطوة ١ من ٢: الصور')).toBeVisible();
  await page
    .getByLabel('اختار صور من الموبايل')
    .setInputFiles([fixture('rotated-gps.jpg'), fixture('transparent.png')]);
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(2);
  await page.getByRole('link', { name: 'التالي' }).click();
  await expect(page.getByText('خطوة ٢ من ٢: البيانات والمقاسات')).toBeVisible();
}

test('add a product by hand: photos, data, sizes, publish → on the site', async ({ page }) => {
  await photosThenNext(page);
  await expect(page.getByText('اقتراح')).toHaveCount(0);
  await page.getByLabel('اسم المنتج').fill('قميص تجربة أكسفورد');
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await expect(page.getByText(/فالنظام أرقام والـ range ٣٦–٥٤ اتملى لوحده/)).toBeVisible();
  await page.getByLabel('اللون', { exact: true }).fill('سماوي');
  await expect(page.getByRole('radio', { name: 'سماوي' })).toBeChecked();
  await page.getByRole('button', { name: 'الشغل' }).click();
  // exact: "من" is also inside "اسم المنتج".
  await page.getByLabel('من', { exact: true }).selectOption('40');
  await page.getByLabel('لـ', { exact: true }).selectOption('44');
  await page.getByRole('button', { name: '43', exact: true }).click(); // closed
  await page.getByLabel('السعر (ج.م)').fill('١٬١٥٠');
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible();
  await expect(page.getByRole('button', { name: 'ضيف لون تاني للمنتج ده' })).toBeVisible();
  const code = new URL(page.url()).searchParams.get('published')!;
  expect(code).toMatch(/^NL-\d{4}$/);
  const site = await page.context().newPage();
  await site.goto(`/p/${code}`);
  await expect(site.getByRole('heading', { level: 1 })).toHaveText('قميص تجربة أكسفورد');
  await expect(site.locator('main')).toContainText('١٬١٥٠ ج.م');
  const sizes = site.getByRole('group', { name: 'المقاس' });
  await expect(sizes.getByRole('button', { name: '43 خلصان' })).toBeVisible();
  await expect(sizes.getByRole('button')).toHaveCount(5); // 40–44 only
});

test('publishing with nothing filled shows each error under its field and keeps the photos', async ({
  page,
}) => {
  await photosThenNext(page);
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  const name = page.getByLabel('اسم المنتج');
  await expect(name).toHaveAccessibleDescription('اكتب اسم المنتج');
  await expect(name).toBeFocused();
  await expect(page.getByLabel('النوع')).toHaveAccessibleDescription('اختار النوع');
  await expect(page.getByLabel('اللون', { exact: true })).toHaveAccessibleDescription(
    'اكتب اسم اللون واختار دايرته',
  );
  await expect(page.getByText('اختار مناسبة واحدة على الأقل')).toBeVisible();
  await expect(page.getByText('"من" لازم يكون قبل "لـ"')).toHaveCount(0); // no type yet, so no range to blame
  await page.getByRole('link', { name: 'رجوع' }).click();
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(2);
});

test('publishing while a photo is still uploading waits for it: both photos are on the product', async ({
  page,
}) => {
  let n = 0;
  await page.route('**/admin/api/uploads', async (route) => {
    if (++n === 2) await new Promise((r) => setTimeout(r, 4_000)); // the second photo is slow
    await route.continue();
  });
  await page.goto('/admin/products/new');
  await page
    .getByLabel('اختار صور من الموبايل')
    .setInputFiles([fixture('rotated-gps.jpg'), fixture('transparent.png')]);
  await page.getByRole('link', { name: 'التالي' }).click();
  await page.getByLabel('اسم المنتج').fill('قميص تجربة صورة بطيئة');
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await page.getByRole('radio', { name: 'كحلي' }).check();
  await page.getByRole('button', { name: 'الشغل' }).click();
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible({ timeout: 15_000 });
  const code = new URL(page.url()).searchParams.get('published')!;
  await page.goto(`/admin/products/${code}`);
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(2);
});

test('a publish whose answer is lost: tapping again publishes it once, not twice and not never', async ({
  page,
}) => {
  await photosThenNext(page);
  await page.getByLabel('اسم المنتج').fill('قميص تجربة رد ضايع');
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await page.getByRole('radio', { name: 'كحلي' }).check();
  await page.getByRole('button', { name: 'الشغل' }).click();
  // The first save reaches the server and is done there; its answer never reaches the phone.
  let lost = false;
  await page.route('**/admin/products/new**', async (route) => {
    if (route.request().method() !== 'POST' || lost) return route.continue();
    lost = true;
    await route.fetch();
    await route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('ماتحفظش، النت ضعيف. جرّب تاني.')).toBeVisible();
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible();
  await page.goto('/admin?q=' + encodeURIComponent('قميص تجربة رد ضايع'));
  await expect(page.getByRole('article')).toHaveCount(1);
});

test('save hidden with only a name, a type and a colour: not on the site, listed as مخفي', async ({
  page,
}) => {
  await page.goto('/admin/products/new');
  await page.getByRole('link', { name: 'التالي' }).click();
  await page.getByLabel('اسم المنتج').fill('بليزر تجربة مخفي');
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await page.getByRole('radio', { name: 'كحلي' }).check();
  await expect(page.getByLabel('اللون', { exact: true })).toHaveValue('كحلي');
  await page.getByRole('button', { name: 'احفظه مخفي' }).click();
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  const code = new URL(page.url()).searchParams.get('saved')!;
  const card = page.getByRole('article').filter({ hasText: code });
  await expect(card).toContainText('مخفي');
  const site = await page.context().newPage();
  const res = await site.goto(`/p/${code}`);
  expect(res?.status()).toBe(404);
});

test('a reload in the middle restores the form and the photos', async ({ page }) => {
  await photosThenNext(page);
  await page.getByLabel('اسم المنتج').fill('قميص تجربة رجوع');
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await page.getByLabel('اللون', { exact: true }).fill('أبيض');
  await page.getByRole('button', { name: 'كاجوال' }).click();
  let warned = false;
  page.on('dialog', (d) => {
    warned = d.type() === 'beforeunload';
    void d.accept();
  });
  await page.reload();
  await expect(page.getByText('رجّعنا اللي كنت كاتبه.')).toBeVisible();
  expect(warned).toBe(true);
  await expect(page.getByLabel('اسم المنتج')).toHaveValue('قميص تجربة رجوع');
  await expect(page.getByLabel('النوع')).toHaveValue('shirt');
  await expect(page.getByRole('radio', { name: 'أبيض' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'كاجوال' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'رجوع' }).click();
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(2);
});

test('publishing offline keeps everything on screen and says so', async ({ page, context }) => {
  await photosThenNext(page);
  await page.getByLabel('اسم المنتج').fill('قميص تجربة من غير نت');
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await page.getByLabel('اللون', { exact: true }).fill('رمادي');
  await page.getByRole('button', { name: 'الشتا' }).click();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('ماتحفظش، النت ضعيف. جرّب تاني.')).toBeVisible();
  await expect(page.getByLabel('اسم المنتج')).toHaveValue('قميص تجربة من غير نت');
  await expect(page.getByLabel('النوع')).toHaveValue('shirt');
  await expect(page.getByRole('radio', { name: 'رمادي', exact: true })).toBeChecked();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible();
});

test('"نظام تاني" adds a system with 28–32 and the range uses it', async ({ page }) => {
  await page.goto('/admin/products/new?step=2');
  await page.getByRole('radio', { name: 'نظام تاني' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('اسم النظام').fill('أطفال تجربة');
  await dialog.getByLabel('المقاسات بالترتيب، وبينهم فاصلة').fill('28، 29, 30, 31, 32');
  await dialog.getByRole('button', { name: 'ضيف النظام' }).click();
  await expect(page.getByRole('radio', { name: /أطفال تجربة/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('من', { exact: true })).toHaveValue('28');
  await expect(page.getByLabel('لـ', { exact: true })).toHaveValue('32');
  const sizes = page.getByRole('group', { name: 'المقاسات' });
  for (const s of ['28', '29', '30', '31', '32']) {
    await expect(sizes.getByRole('button', { name: s, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
});

test('a 16 MB photo shows the size message and the others still upload', async ({ page }) => {
  await page.goto('/admin/products/new');
  await page.getByLabel('اختار صور من الموبايل').setInputFiles([
    { name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(16 * 1024 * 1024, 0xff) },
    { name: 'shirt.jpg', mimeType: 'image/jpeg', buffer: readFileSync(fixture('rotated-gps.jpg')) },
  ]);
  await expect(page.getByText('الصورة أكبر من ١٥ ميجا. اختار صورة أصغر.')).toBeVisible();
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
});
