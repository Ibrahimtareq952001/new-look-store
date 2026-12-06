import { test, expect } from '@playwright/test';
import { loginAs } from './helpers';

const SCREENS = ['/admin', '/admin/numbers', '/admin/settings'];

test('every admin screen has the bottom bar, in Arabic, and needs a login', async ({ page, browser }) => {
  await loginAs(page, 'editor');
  for (const path of SCREENS) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const nav = page.getByRole('navigation', { name: 'القائمة' });
    await expect(nav.getByRole('link')).toHaveText(['المنتجات', 'إضافة', 'الأرقام', 'الإعدادات']);
  }
  // A fresh browser, not clearCookies(): the bar's prefetches still in flight would bring the
  // (still valid) "remember me" cookie back.
  const stranger = await browser.newPage();
  await stranger.goto('/admin/settings');
  await expect(stranger).toHaveURL(/\/admin\/login$/);
  await stranger.close();
});

test('a made-up session cookie gets past the quick check, but not one word of any screen', async ({
  request,
}) => {
  for (const path of SCREENS) {
    const res = await request.get(path, { headers: { Cookie: 'nl_session=made-up-token' }, maxRedirects: 0 });
    const html = await res.text();
    expect(html, path).toContain('/admin/login'); // sent to the login screen
    // Nothing of the screen itself, in the HTML or in the React payload: no bar, no greeting,
    // no buttons, no admin header. (The tab title, "الأرقام · لوحة التحكم", is not a secret; the
    // not-found and error templates Next ships with every page are not the screen.)
    for (const word of ['القائمة', 'أهلًا يا', 'تسجيل خروج', 'headerTitle']) {
      expect(html.includes(word), `${path} shows "${word}"`).toBe(false);
    }
  }
});

test('the current screen is marked in the bottom bar, and the bar takes you there', async ({ page }) => {
  await loginAs(page, 'editor');
  const nav = page.getByRole('navigation', { name: 'القائمة' });
  await expect(nav.getByRole('link', { name: 'المنتجات' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'الإعدادات' }).click();
  await expect(page).toHaveURL(/\/admin\/settings$/);
  await expect(nav.getByRole('link', { name: 'الإعدادات' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'المنتجات' })).not.toHaveAttribute('aria-current', 'page');
});

test('logging out from the settings screen ends the session', async ({ page }) => {
  await loginAs(page, 'editor');
  await page.goto('/admin/settings');
  await page.getByRole('button', { name: 'تسجيل خروج' }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login$/);
});
