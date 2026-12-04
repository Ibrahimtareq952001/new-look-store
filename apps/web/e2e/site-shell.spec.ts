import { test, expect } from '@playwright/test';

test.describe('site shell', () => {
  test('the menu opens, lists the pages and occasions, and closes on Escape', async ({ page }) => {
    await page.goto('/');
    const button = page.getByRole('button', { name: 'القائمة' });
    await button.click();
    const menu = page.getByRole('dialog', { name: 'القائمة' });
    await expect(menu).toBeVisible();
    const nav = menu.getByRole('navigation');
    for (const name of ['الرئيسية', 'التشكيلة', 'حكايتنا', 'في خدمتك', 'زورنا']) {
      await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
    }
    for (const name of ['أفراح ومناسبات', 'الشغل', 'كاجوال', 'الشتا']) {
      await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('the menu close button has its own name', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'القائمة' }).click();
    const menu = page.getByRole('dialog', { name: 'القائمة' });
    await menu.getByRole('button', { name: 'اقفل القائمة' }).click();
    await expect(menu).toBeHidden();
    await page.goto('/en');
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Close menu' }),
    ).toBeVisible();
  });

  test('EN keeps the same page', async ({ page }) => {
    await page.goto('/collection/work');
    await page.getByRole('link', { name: 'English' }).first().click();
    await expect(page).toHaveURL(/\/en\/collection\/work$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('English is remembered at /, and عربي goes back for good', async ({ page }) => {
    await page.goto('/en');
    await page.goto('/');
    await expect(page).toHaveURL(/\/en$/);
    await page.getByRole('link', { name: 'العربية' }).first().click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await page.reload();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  });

  test('a shared product link opens in its own language, even after choosing English', async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'nl_lang', value: 'en', url: baseURL! }]);
    await page.goto('/p/NL-0001');
    await expect(page).toHaveURL(/\/p\/NL-0001$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  });

  test('an unknown page is the empty hanger', async ({ page }) => {
    const res = await page.goto('/does-not-exist');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('الشماعة دي فاضية');
    await expect(page.getByRole('img', { name: 'شماعة فاضية متعلقة على حديدة' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'شوف التشكيلة' })).toHaveAttribute('href', '/collection');
  });

  test('after midnight in Cairo the menu says closed, opening at noon', async ({ page }) => {
    // 00:30 in Cairo (winter, UTC+2).
    await page.clock.setFixedTime(new Date('2026-01-10T22:30:00Z'));
    await page.goto('/');
    await page.getByRole('button', { name: 'القائمة' }).click();
    await expect(page.getByRole('dialog', { name: 'القائمة' })).toContainText(
      'مقفول دلوقتي · بيفتح الساعة ١٢ الظهر',
    );
  });

  test('during opening hours the menu says open, until midnight', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-01-10T15:00:00Z')); // 17:00 Cairo
    await page.goto('/');
    await page.getByRole('button', { name: 'القائمة' }).click();
    await expect(page.getByRole('dialog', { name: 'القائمة' })).toContainText('مفتوح دلوقتي · لحد ١٢ بالليل');
  });
});
