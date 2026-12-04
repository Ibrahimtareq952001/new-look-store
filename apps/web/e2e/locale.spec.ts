import { test, expect } from '@playwright/test';

test('/ is Arabic, right to left, in the brand fonts', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('أناقة الرجل بخبرة ٤٠ سنة');
  const font = await page
    .getByRole('heading', { level: 1 })
    .evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font).toContain('Amiri');
});

for (const path of ['/en', '/en/']) {
  test(`${path} is English, left to right`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'The Gentleman’s Wardrobe Forty years of expertise',
    );
  });
}

test('/EN redirects to /en (Review Focus 5)', async ({ page }) => {
  await page.goto('/EN');
  await expect(page).toHaveURL(/\/en$/);
});

test('an unknown language like /fr is a 404 in Arabic, not a crash', async ({ page }) => {
  const res = await page.goto('/fr');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('الشماعة دي فاضية');
});

test('/ar is not a second Arabic address: it goes to /', async ({ page }) => {
  await page.goto('/ar');
  await expect(page).toHaveURL(/\/$/);
});

test('hreflang links and noindex while the site is hidden', async ({ page }) => {
  await page.goto('/');
  const hreflangs = await page
    .locator('link[rel="alternate"][hreflang]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('hreflang')).sort());
  expect(hreflangs).toEqual(['ar', 'en', 'x-default']);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
});

test('a 404 outside the locale routes still has lang and dir', async ({ page }) => {
  const res = await page.goto('/wp-login.php');
  expect(res?.status()).toBe(404);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
});
