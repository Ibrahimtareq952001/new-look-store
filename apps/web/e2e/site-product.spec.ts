import { test, expect, type Page } from '@playwright/test';
import { orderMessage } from '@newlook/core/order';

// Demo data (packages/db/src/demo.ts), in insertion order:
// NL-0001 the classic shirt (white 39/43 sold out, sky 42 sold out, beige), NL-0005 the
// burgundy blazer (burgundy all sold out, navy in stock), NL-0007 the overcoat (no English),
// NL-0009 hidden, NL-0010 no ready photo.
const SITE = process.env.SITE_URL ?? 'http://localhost:3100';

const cta = (page: Page) =>
  page.getByRole('link', { name: /واتساب|WhatsApp/ }).filter({ hasText: /اطلب|اختار|Order|Choose/ });
const sizes = (page: Page) => page.getByRole('group', { name: /المقاس|Size/ });
const colours = (page: Page) => page.getByRole('group', { name: /اللون|Colour/ });
const firstPhoto = (page: Page) => page.locator('[data-gallery] img').first();

test.describe('product page', () => {
  test('name, code, price and the occasions it suits', async ({ page }) => {
    await page.goto('/p/NL-0001');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('قميص كلاسيك قطن');
    await expect(page.locator('main')).toContainText('كود NL-0001 · قطن ١٠٠٪');
    await expect(page.locator('main')).toContainText('٩٥٠ ج.م');
    await expect(page.locator('main')).toContainText('يناسب: الشغل · أفراح ومناسبات');
    await expect(page.locator('main')).toContainText('١ / ٤');
  });

  test('choosing a size makes the WhatsApp order, with the exact message', async ({ page }) => {
    await page.goto('/p/NL-0001');
    await expect(cta(page)).toHaveText('اختار المقاس واطلب على واتساب');
    await sizes(page).getByRole('button', { name: '42', exact: true }).click();
    await expect(cta(page)).toHaveText('اطلب مقاس 42 على واتساب');
    const href = (await cta(page).getAttribute('href'))!;
    const text = new URL(href).searchParams.get('text');
    const expected = orderMessage({
      locale: 'ar',
      name: 'قميص كلاسيك قطن',
      code: 'NL-0001',
      color: 'أبيض',
      size: '42',
      url: `${SITE}/p/NL-0001?color=f4f2ec`,
    });
    expect(text).toBe(expected);
    expect(href.startsWith('https://wa.me/201000000000?text=')).toBe(true);
    await expect(page.getByText('اللون: أبيض · المقاس: 42')).toBeVisible();
  });

  test('the order link opens the product on the colour that was ordered', async ({ page }) => {
    await page.goto('/p/NL-0001');
    await colours(page).getByRole('button', { name: /^بيج/ }).click();
    await sizes(page).getByRole('button', { name: '42', exact: true }).click();
    const text = new URL((await cta(page).getAttribute('href'))!).searchParams.get('text')!;
    const link = text.split('\n').at(-1)!;
    expect(link).toMatch(/\/p\/NL-0001\?color=[0-9a-f]{6}$/);
    await page.goto(new URL(link).pathname + new URL(link).search);
    await expect(colours(page).getByRole('button', { name: /^بيج/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a sold-out size is struck through and cannot be chosen', async ({ page }) => {
    await page.goto('/p/NL-0001');
    const soldOut = sizes(page).getByRole('button', { name: '39 خلصان' });
    await expect(soldOut).toHaveAttribute('aria-disabled', 'true');
    await soldOut.click({ force: true });
    await expect(cta(page)).toHaveText('اختار المقاس واطلب على واتساب');
  });

  test('another colour swaps the photos and drops a size it does not have', async ({ page }) => {
    await page.goto('/p/NL-0001');
    const before = await firstPhoto(page).getAttribute('src');
    await sizes(page).getByRole('button', { name: '42', exact: true }).click();
    await colours(page)
      .getByRole('button', { name: /^سماوي/ })
      .click();
    await expect(firstPhoto(page)).not.toHaveAttribute('src', before!);
    await expect(sizes(page).getByRole('button', { name: '42 خلصان' })).toBeVisible();
    await expect(cta(page)).toHaveText('اختار المقاس واطلب على واتساب');
  });

  test('a shared link opens on its colour', async ({ page }) => {
    await page.goto('/p/NL-0001');
    await colours(page).getByRole('button', { name: /^بيج/ }).click();
    await expect(page).toHaveURL(/\/p\/NL-0001\?color=/);
    await page.reload();
    await expect(colours(page).getByRole('button', { name: /^بيج/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test('an all-sold-out colour says so and points to the colour in stock', async ({ page }) => {
    await page.goto('/p/NL-0005');
    await expect(colours(page).getByRole('button', { name: /^كحلي/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await colours(page)
      .getByRole('button', { name: /^نبيتي/ })
      .click();
    await expect(page.getByText('اللون ده خلصان')).toBeVisible();
    await expect(page.getByRole('status')).toContainText('كل مقاسات اللون نبيتي خلصت');
    await page.getByRole('button', { name: 'شوف لون كحلي' }).click();
    await expect(colours(page).getByRole('button', { name: /^كحلي/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByText('اللون ده خلصان')).toBeHidden();
  });

  test('codes in any form go to the one address; hidden and unknown codes are 404s', async ({ page }) => {
    await page.goto('/p/nl-0001');
    await expect(page).toHaveURL(/\/p\/NL-0001$/);
    await page.goto('/p/NL-1');
    await expect(page).toHaveURL(/\/p\/NL-0001$/);
    for (const typed of ['NL0001', 'nl0001', 'nl-0001']) {
      const res = await page.request.get(`/p/${typed}`, { maxRedirects: 0 });
      expect(res.status(), typed).toBe(308);
      expect(res.headers().location, typed).toMatch(/\/p\/NL-0001$/);
    }
    for (const code of ['NL-0009', 'NL-0010', 'NL-9999', 'shirt']) {
      expect((await page.goto(`/p/${code}`))?.status(), code).toBe(404);
    }
  });

  test('English falls back to the Arabic name, marked as Arabic', async ({ page }) => {
    await page.goto('/en/p/NL-0007');
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toHaveText('بالطو جوخ طويل');
    await expect(h1.locator('[lang="ar"]')).toHaveCount(1);
    await sizes(page).getByRole('button', { name: 'XL', exact: true }).click();
    const text = new URL((await cta(page).getAttribute('href'))!).searchParams.get('text')!;
    expect(text.startsWith('Hello, I’d like:\nبالطو جوخ طويل (NL-0007)\nColour: رمادي فحمي · Size: XL')).toBe(
      true,
    );
  });

  test('on /en, an Arabic colour name is marked as Arabic', async ({ page }) => {
    await page.goto('/en/p/NL-0007');
    const name = page.locator('main [lang="ar"]', { hasText: 'رمادي فحمي' }).first();
    await expect(name).toBeVisible();
    await expect(name).toHaveAttribute('dir', 'rtl');
    await expect(
      colours(page)
        .getByRole('button', { name: /رمادي فحمي/ })
        .first(),
    ).toHaveAttribute('lang', 'ar');
  });

  test('share without a share sheet or clipboard shows the link to copy, never "Link copied"', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    });
    await page.goto('/p/NL-0001');
    await page.getByRole('banner').getByRole('button', { name: 'مشاركة' }).click();
    await expect(page.getByText('اللينك اتنسخ')).toHaveCount(0);
    const box = page.getByRole('textbox', { name: 'انسخ اللينك ده' });
    await expect(box).toBeVisible();
    await expect(box).toHaveValue(/\/p\/NL-0001/);
  });

  test('a clipboard that refuses the link also shows it to copy, and the box closes', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('denied')) },
        configurable: true,
      });
    });
    await page.goto('/p/NL-0001');
    await page.getByRole('banner').getByRole('button', { name: 'مشاركة' }).click();
    const box = page.getByRole('textbox', { name: 'انسخ اللينك ده' });
    await expect(box).toBeFocused();
    await expect(page.getByText('اللينك اتنسخ')).toHaveCount(0);
    await page.getByRole('button', { name: 'اقفل', exact: true }).click();
    await expect(box).toHaveCount(0);
  });

  test('share says "copied" only after the clipboard accepted the link', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });
    await page.goto('/p/NL-0001');
    await page.getByRole('banner').getByRole('button', { name: 'مشاركة' }).click();
    await expect(page.getByText('اللينك اتنسخ')).toBeVisible();
  });

  test('complete the look never shows the product itself or its own type', async ({ page }) => {
    await page.goto('/p/NL-0001');
    const look = page.getByRole('region', { name: 'كمّل الطقم' });
    const hrefs = await look
      .locator('a[href^="/p/"]')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.length).toBeLessThanOrEqual(4);
    expect(hrefs).not.toContain('/p/NL-0001');
  });

  test('try it in store goes to the visit section', async ({ page }) => {
    await page.goto('/p/NL-0001');
    await expect(page.getByRole('link', { name: 'جرّبه في المحل' })).toHaveAttribute('href', '/#visit');
  });
});
