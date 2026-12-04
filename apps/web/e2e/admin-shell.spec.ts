import { test, expect } from '@playwright/test';
import { loginAs } from './helpers';

test('every admin screen has the bottom bar, in Arabic, and needs a login', async ({ page }) => {
  await loginAs(page, 'editor');
  for (const path of ['/admin', '/admin/numbers', '/admin/settings']) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const nav = page.getByRole('navigation', { name: 'القائمة' });
    await expect(nav.getByRole('link')).toHaveText(['المنتجات', 'إضافة', 'الأرقام', 'الإعدادات']);
  }
  await page.context().clearCookies();
  await page.goto('/admin/settings');
  await expect(page).toHaveURL(/\/admin\/login$/);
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
