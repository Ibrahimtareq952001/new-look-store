import { test, expect } from '@playwright/test';
import { serverSays } from './helpers';
import { SECURITY_HEADERS } from '../src/lib/server/security-headers';

test.describe('site shell', () => {
  test('the health check answers ok on the e2e server', async ({ page }) => {
    const r = await page.request.get('/api/health');
    expect(r.status()).toBe(200);
    expect(await r.json()).toEqual({ ok: true, checks: { db: 'ok', redis: 'ok', s3: 'ok' } });
  });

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

  test('a 404 under /en is in English', async ({ page }) => {
    for (const path of ['/en/does-not-exist', '/en/p/NL-9999', '/en/collection/fr']) {
      expect((await page.goto(path))?.status(), path).toBe(404);
      await expect(page.locator('html'), path).toHaveAttribute('lang', 'en');
      await expect(page.getByRole('heading', { level: 1 }), path).toHaveText('This hanger is empty');
    }
  });

  test('"open now" follows the server clock in Cairo, not the device clock', async ({ page, request }) => {
    const server = (await (await request.get('/api/open-status')).json()) as { open: boolean };
    // Set the device to the opposite: 00:30 Cairo (closed) when the shop is open, 17:00 when closed.
    await page.clock.setFixedTime(new Date(server.open ? '2026-07-15T21:30:00Z' : '2026-07-15T14:00:00Z'));
    await page.goto('/');
    await page.getByRole('button', { name: 'القائمة' }).click();
    await expect(page.getByRole('dialog', { name: 'القائمة' })).toContainText(
      server.open ? 'مفتوح دلوقتي' : 'مقفول دلوقتي',
    );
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
    await serverSays(page, { open: false, opensAt: '12:00' });
    await page.goto('/');
    await page.getByRole('button', { name: 'القائمة' }).click();
    await expect(page.getByRole('dialog', { name: 'القائمة' })).toContainText(
      'مقفول دلوقتي · بيفتح الساعة ١٢ الظهر',
    );
  });

  test('during opening hours the menu says open, until midnight', async ({ page }) => {
    await serverSays(page, { open: true, closesAt: '24:00' });
    await page.goto('/');
    await page.getByRole('button', { name: 'القائمة' }).click();
    await expect(page.getByRole('dialog', { name: 'القائمة' })).toContainText('مفتوح دلوقتي · لحد ١٢ بالليل');
  });
});

test('every page answers with the security headers', async ({ request }) => {
  for (const path of ['/', '/p/NL-0001', '/en', '/admin/login']) {
    const res = await request.get(path);
    for (const { key, value } of SECURITY_HEADERS) {
      expect(res.headers()[key.toLowerCase()], `${path} ${key}`).toBe(value);
    }
    expect(res.headers()['x-powered-by'], path).toBeUndefined();
  }
});
