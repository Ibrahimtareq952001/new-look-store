import { test, expect } from '@playwright/test';

// The default project runs the hidden site (SITE_PUBLIC unset).

test('the home page describes the shop as a ClothingStore', async ({ page }) => {
  await page.goto('/');
  const json = await page.locator('script[type="application/ld+json"]').first().textContent();
  const ld = JSON.parse(json!);
  expect(ld['@type']).toBe('ClothingStore');
  expect(ld.telephone).toBe('+201000000000');
});

test('a product page shares its own photo and name, in both languages', async ({ page }) => {
  await page.goto('/p/NL-0001');
  const cover = await page.locator('[data-gallery] img').first().getAttribute('src');
  await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute('content', cover!);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'قميص كلاسيك قطن');
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'ar_EG');
  await expect(page.locator('link[rel="alternate"][hreflang="ar"]')).toHaveAttribute('href', /\/p\/NL-0001$/);
  await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute(
    'href',
    /\/en\/p\/NL-0001$/,
  );
  const ld = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((s) => s.map((x) => JSON.parse(x.textContent!)));
  expect(ld.find((x) => x['@type'] === 'Product')).toMatchObject({ sku: 'NL-0001' });
});

test('the catalog shares the brand photo', async ({ page }) => {
  await page.goto('/en/collection');
  await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute(
    'content',
    /\/photos\/og\.jpg/,
  );
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'en_US');
});

test('while hidden: an empty sitemap and robots that disallow everything', async ({ request }) => {
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).not.toContain('<url>');
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toMatch(/Disallow: \/\s*$/m);
  expect(robots).not.toContain('Sitemap:');
});
