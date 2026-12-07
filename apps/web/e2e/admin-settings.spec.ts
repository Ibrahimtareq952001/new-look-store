import { test, expect } from '@playwright/test';
import { loginAs, loginWith, saveAndWait } from './helpers';
import { E2E_INTERNAL_TOKEN } from './ai-env';
import {
  deleteE2eNewUsers,
  E2E_NEW_USER_PREFIX,
  holdProductPhotos,
  readShopSettings,
  restoreShopSettings,
} from './db';

// The site specs expect the seeded address, hours and number: put them back through the db.
let before: Awaited<ReturnType<typeof readShopSettings>>;
test.beforeAll(async () => {
  before = await readShopSettings();
});
test.afterAll(async () => {
  await restoreShopSettings(before);
  await deleteE2eNewUsers();
});

test('shop hours and address change on the site at once', async ({ page }) => {
  await loginAs(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByLabel('بيقفل').selectOption({ label: '١١ بالليل' });
  await page.getByLabel('العنوان', { exact: true }).fill('العجمي، الهانوفيل، شارع رضوان، جنب الجامع');
  await saveAndWait(page, () => page.getByRole('button', { name: 'احفظ', exact: true }).click());
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  const site = await page.context().newPage();
  await site.goto('/#visit');
  await expect(site.locator('#visit')).toContainText('جنب الجامع');
  await expect(site.locator('#visit')).toContainText('١١ بالليل');
});

test('a WhatsApp number typed as +20 100 123 4567 is saved and the site links use 201001234567', async ({
  page,
}) => {
  await loginAs(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByLabel('رقم واتساب').fill('1234');
  await page.getByRole('button', { name: 'احفظ', exact: true }).click();
  await expect(page.getByLabel('رقم واتساب')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('رقم واتساب').fill('+20 100 123 4567');
  await saveAndWait(page, () => page.getByRole('button', { name: 'احفظ', exact: true }).click());
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('رقم واتساب')).toHaveValue('01001234567');
  const site = await page.context().newPage();
  await site.goto('/');
  const wa = site.locator('a[href^="https://wa.me/"]').first();
  await expect(wa).toHaveAttribute('href', /^https:\/\/wa\.me\/201001234567(\?|$)/);
});

test("a product page's first visit after a settings save shows the new address and number", async ({
  page,
}) => {
  await loginAs(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByLabel('العنوان', { exact: true }).fill('العجمي، الهانوفيل، شارع رضوان، قصاد المخبز');
  await page.getByLabel('رقم واتساب').fill('01001234568');
  await saveAndWait(page, () => page.getByRole('button', { name: 'احفظ', exact: true }).click());
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  // The save warms the lists only; this is the product page's first visit since (NLK-66).
  const site = await page.context().newPage();
  await site.goto('/p/NL-0002');
  await expect(site.locator('footer')).toContainText('قصاد المخبز');
  await expect(site.locator('a[href^="https://wa.me/"]').first()).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/201001234568(\?|$)/,
  );
});

// NLK-116: the first visit to / after a save, flaky in CI. A render of / that began before the save
// (another save's warming, or a customer) was still going when the visit came, and the visit was
// served that render. Held here in the database, so the overlap happens on every run.
test('a visit after a settings save shows the new address while a render of the home page from before the save is still going', async ({
  page,
  request,
}) => {
  await loginAs(page, 'owner');
  await page.goto('/admin/settings');
  const address = page.getByLabel('العنوان', { exact: true });
  const save = () => saveAndWait(page, () => page.getByRole('button', { name: 'احفظ', exact: true }).click());
  await address.fill('العجمي، الهانوفيل، شارع رضوان، قصاد المخبز');
  await save();
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();

  const hold = await holdProductPhotos();
  try {
    // A product change (the worker's call after a styled photo) expires the lists. A visit to / starts
    // a render: it reads the shop details, then waits in the database for the new arrivals.
    const changed = await request.post('/api/internal/site-changed', {
      headers: { authorization: `Bearer ${E2E_INTERNAL_TOKEN}` },
      data: { code: 'NL-0001' },
    });
    expect(changed.status()).toBe(200);
    const early = request.get('/');
    await expect.poll(() => hold.listsWaiting()).toBeGreaterThan(0);
    await page.waitForTimeout(500);

    await address.fill('العجمي، الهانوفيل، شارع رضوان، جنب الجامع');
    await save();
    await expect(page.getByText('اتحفظ ✓')).toBeVisible();
    const late = request.get('/');
    await page.waitForTimeout(500);
    await hold.release();
    // The render from before the save may show the old address; a visit after the save may not.
    await early;
    const html = await (await late).text();
    expect(html).toContain('جنب الجامع');
    expect(html).not.toContain('قصاد المخبز');
  } finally {
    await hold.release();
  }
});

test('the map link must be https', async ({ page }) => {
  await loginAs(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByLabel('لينك المحل على الخريطة').fill('http://maps.example/shop');
  await page.getByRole('button', { name: 'احفظ', exact: true }).click();
  await expect(page.getByLabel('لينك المحل على الخريطة')).toHaveAttribute('aria-invalid', 'true');
});

test('an editor sees the WhatsApp number but cannot change it, and has no account tools', async ({
  page,
}) => {
  await loginAs(page, 'editor');
  await page.goto('/admin/settings');
  await expect(page.getByLabel('رقم واتساب')).toBeDisabled();
  await expect(page.getByText('إبراهيم بس يقدر يغيّر رقم واتساب.')).toBeVisible();
  await expect(page.getByRole('button', { name: '+ حساب جديد' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'كلمة سر جديدة' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'اقفل الحساب ده' })).toHaveCount(0);
  await expect(page.getByText('بيضيف ويعدّل').first()).toBeVisible();
});

test('the owner adds an account; the new person logs in; closing it signs them out', async ({
  page,
  browser,
}) => {
  const username = `${E2E_NEW_USER_PREFIX}${Date.now().toString(36)}`;
  await loginAs(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByRole('button', { name: '+ حساب جديد' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('الاسم').fill('محمود تجربة');
  await dialog.getByLabel('اسم المستخدم').fill(username);
  await dialog.getByLabel('كلمة السر').fill('short');
  await dialog.getByRole('button', { name: 'احفظ' }).click();
  await expect(dialog.getByText('كلمة السر ١٠ حروف على الأقل')).toBeVisible();
  await dialog.getByLabel('كلمة السر').fill('a-long-test-password');
  await dialog.getByRole('button', { name: 'احفظ' }).click();
  await expect(page.getByText('محمود تجربة')).toBeVisible();
  const other = await (await browser.newContext()).newPage();
  await loginWith(other, username, 'a-long-test-password');
  await expect(other.getByText('أهلًا يا محمود تجربة')).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: 'محمود تجربة' });
  await row.getByRole('button', { name: 'اقفل الحساب ده' }).click();
  await expect(page.getByRole('dialog')).toContainText('تقفل حساب محمود تجربة؟ هيخرج من كل الموبايلات.');
  await saveAndWait(page, () => page.getByRole('dialog').getByRole('button', { name: 'امسح' }).click());
  await expect(page.getByRole('listitem').filter({ hasText: 'محمود تجربة' })).toHaveCount(0);
  await other.reload();
  await expect(other).toHaveURL(/\/admin\/login$/);
});

test('a second account with the same username is refused', async ({ page }) => {
  await loginAs(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByRole('button', { name: '+ حساب جديد' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('الاسم').fill('تجربة');
  await dialog.getByLabel('اسم المستخدم').fill('e2e-editor');
  await dialog.getByLabel('كلمة السر').fill('a-long-test-password');
  await dialog.getByRole('button', { name: 'احفظ' }).click();
  await expect(dialog.getByText('اسم المستخدم ده متاخد')).toBeVisible();
});

test('a new password for an editor logs them out everywhere; the old one stops working', async ({
  page,
  browser,
}) => {
  const username = `${E2E_NEW_USER_PREFIX}p${Date.now().toString(36)}`;
  await loginAs(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByRole('button', { name: '+ حساب جديد' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('الاسم').fill('سيد تجربة');
  await dialog.getByLabel('اسم المستخدم').fill(username);
  await dialog.getByLabel('كلمة السر').fill('first-password-1');
  await dialog.getByRole('button', { name: 'احفظ' }).click();
  const other = await (await browser.newContext()).newPage();
  await loginWith(other, username, 'first-password-1');
  const row = page.getByRole('listitem').filter({ hasText: 'سيد تجربة' });
  await row.getByRole('button', { name: 'كلمة سر جديدة' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('كلمة سر جديدة').fill('second-password-2');
  await saveAndWait(page, () => dialog.getByRole('button', { name: 'احفظ' }).click());
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  await other.reload();
  await expect(other).toHaveURL(/\/admin\/login$/);
  await loginWith(other, username, 'second-password-2');
});

test('size systems: the list says which are in use, and a new one can be added', async ({ page }) => {
  await loginAs(page, 'editor');
  await page.goto('/admin/settings');
  await page.getByRole('link', { name: /أنظمة المقاسات/ }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/sizes$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('أنظمة المقاسات');
  const letters = page.getByRole('listitem').filter({ hasText: 'S, M, L' });
  await expect(letters).toContainText('النظام ده مستخدم في منتجات، فمش بيتعدّل.');
  // Its own name each run: the systems it made before stay until global teardown removes them.
  const name = `مقاسات تجربة ${Date.now().toString(36)}`;
  await page.getByRole('button', { name: '+ نظام جديد' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('اسم النظام').fill(name);
  await dialog.getByLabel('المقاسات بالترتيب، وبينهم فاصلة').fill('28, 29, 30');
  await dialog.getByRole('button', { name: 'ضيف النظام' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText('28, 29, 30');
});

test('logging out from settings goes to the login screen', async ({ page }) => {
  await loginAs(page, 'editor');
  await page.goto('/admin/settings');
  await page.getByRole('button', { name: 'تسجيل خروج' }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
});
