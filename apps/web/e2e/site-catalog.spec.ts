import { test, expect, type Page } from '@playwright/test';

/** A size chip on mobile: one of the top three, or inside "مقاسات تانية". */
async function sizeChip(page: Page, size: string) {
  const filters = page.getByRole('region', { name: 'الفلاتر' });
  const chip = filters.getByRole('link', { name: size, exact: true });
  if (!(await chip.isVisible())) await filters.getByText('مقاسات تانية').click();
  return chip;
}

test.describe('catalog', () => {
  test('an occasion page: title, selected tab, and cards that open products', async ({ page }) => {
    await page.goto('/collection/weddings');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('أفراح ومناسبات');
    const tabs = page.getByRole('navigation', { name: 'المناسبات' });
    await expect(tabs.getByRole('link', { name: 'أفراح ومناسبات' })).toHaveAttribute('aria-current', 'page');
    const cards = page.locator('main a[href^="/p/"]');
    expect(await cards.count()).toBeGreaterThan(0);
    for (const href of await cards.evaluateAll((as) => as.map((a) => a.getAttribute('href')))) {
      expect(href).toMatch(/^\/p\/NL-\d{4}$/);
    }
  });

  test('tapping a size filters by it and says so in the count line', async ({ page }) => {
    await page.goto('/collection/weddings');
    await (await sizeChip(page, 'XL')).click();
    await expect(page).toHaveURL(/\/collection\/weddings\?size=XL$/);
    await expect(page.getByRole('region', { name: 'الفلاتر' })).toContainText(/متوفر (منها|منهم) XL/);
  });

  test('a type, then another occasion, keeps the size and goes back to page 1', async ({ page }) => {
    await page.goto('/collection/weddings?page=2&size=XL');
    await page.getByRole('group', { name: 'النوع' }).getByRole('link').first().click();
    await expect(page).toHaveURL(/size=XL/);
    await expect(page).toHaveURL(/type=/);
    expect(page.url()).not.toContain('page=');
    await page.getByRole('navigation', { name: 'المناسبات' }).getByRole('link', { name: 'الشغل' }).click();
    await expect(page).toHaveURL(/\/collection\/work\?.*size=XL/);
    expect(page.url()).not.toContain('page=');
  });

  test('nothing in that size: the empty state offers WhatsApp, the nearest size and a reset', async ({
    page,
  }) => {
    await page.goto('/collection/winter?type=overcoat&size=4XL');
    const empty = page.getByRole('status');
    await expect(empty.getByRole('heading', { level: 2 })).toHaveText('مفيش بالطو 4XL دلوقتي');
    await expect(empty).toContainText('البضاعة بتتجدد كل أسبوع.');
    await expect(empty.getByRole('link', { name: 'اسألنا على واتساب' })).toHaveAttribute(
      'href',
      /^https:\/\/wa\.me\//,
    );
    const nearest = empty.getByRole('link', { name: /^شوف مقاس 3XL \(/ });
    await expect(nearest).toHaveAttribute('href', '/collection/winter?size=3XL&type=overcoat');
    await empty.getByRole('link', { name: 'امسح الفلاتر' }).click();
    await expect(page).toHaveURL(/\/collection\/winter$/);
  });

  test('search: words, spellings and product codes', async ({ page }) => {
    await page.goto('/collection');
    await page.getByRole('banner').getByRole('link', { name: 'بحث' }).click();
    const box = page.getByRole('searchbox', { name: 'ابحث بالاسم أو الكود' });
    await box.fill('جاكت');
    await box.press('Enter');
    await expect(page).toHaveURL(/\/collection\?q=/);
    await expect(page.locator('main a[href^="/p/"]', { hasText: 'جاكيت جوخ' })).toHaveCount(1);

    await page.getByRole('searchbox', { name: 'ابحث بالاسم أو الكود' }).fill('nl0001');
    await page.getByRole('searchbox', { name: 'ابحث بالاسم أو الكود' }).press('Enter');
    await expect(page).toHaveURL(/\/p\/NL-0001$/);

    await page.goto('/collection?q=42');
    await expect(page).toHaveURL(/\/collection\?q=42$/);
  });

  test('bad addresses: an unknown occasion is a 404, junk parameters are ignored', async ({ page }) => {
    expect((await page.goto('/collection/fr'))?.status()).toBe(404);
    expect((await page.goto('/collection/weddings/extra'))?.status()).toBe(404);
    const res = await page.goto('/collection?page=-3&sort=hack&size=99');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('التشكيلة');
  });

  test("a search with ' or a long emoji line loads, without a redirect loop or an error", async ({
    page,
  }) => {
    const res = await page.goto("/en/collection?q=men's");
    expect(res?.status()).toBe(200);
    await expect(page).toHaveURL(/\/en\/collection\?q=men%27s$/);
    const long = encodeURIComponent('ا'.repeat(59) + '👔👔');
    expect((await page.goto(`/collection?q=${long}`))?.status()).toBe(200);
    expect((await page.goto(`/collection?type=${'x'.repeat(300)}&color=zzz`))?.status()).toBe(200);
    await expect(page).toHaveURL(/\/collection$/);
  });

  test('thirty listed pieces: page one shows 24, "اعرض أكتر" shows the other 6', async ({ page }) => {
    await page.goto('/collection');
    await expect(page.getByText('بتشوف ٢٤ من ٣٠')).toBeVisible();
    await expect(page.locator('main a[href^="/p/"]')).toHaveCount(24);
    await page.getByRole('link', { name: 'اعرض أكتر' }).click();
    await expect(page).toHaveURL(/\/collection\?page=2$/);
    await expect(page.locator('main a[href^="/p/"]')).toHaveCount(6);
  });

  test('a page past the end goes to the last page, or page 1 when nothing matches', async ({ page }) => {
    await page.goto('/collection?page=5');
    await expect(page).toHaveURL(/\/collection\?page=2$/);
    await expect(page.locator('main a[href^="/p/"]')).toHaveCount(6);
    await page.goto('/collection?page=3&size=99');
    await expect(page).toHaveURL(/\/collection\?size=99$/);
  });

  test('English: the same page under /en', async ({ page }) => {
    await page.goto('/en/collection/weddings');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Weddings & Occasions');
    await expect(page.getByRole('navigation', { name: 'Occasions' })).toBeVisible();
  });
});

test.describe('catalog without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('chips are plain links', async ({ page }) => {
    await page.goto('/collection');
    const before = await page.locator('main a[href^="/p/"]').count();
    // The last type has the fewest pieces (types are ordered by count).
    await page.getByRole('group', { name: 'النوع' }).getByRole('link').last().click();
    await expect(page).toHaveURL(/\?type=/);
    expect(await page.locator('main a[href^="/p/"]').count()).toBeLessThan(before);
  });

  test('the desktop filter form submits', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/collection');
    const form = page.getByRole('complementary', { name: 'الفلاتر' });
    await form.getByRole('checkbox').first().check();
    await form.getByRole('button', { name: 'اعرض النتايج' }).click();
    await expect(page).toHaveURL(/\?type=/);
  });
});
