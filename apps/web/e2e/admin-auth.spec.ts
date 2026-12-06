import { test, expect } from '@playwright/test';
import { E2E_USER } from './global-setup';

test('/admin without a session goes to the login screen', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(page.getByRole('heading', { name: 'أهلًا بيك' })).toBeVisible();
});

test('a wrong password shows one message that does not say which field was wrong', async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('اسم المستخدم').fill(E2E_USER.username);
  await page.getByLabel('كلمة السر').fill('wrong-password');
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'مش مظبوطين' })).toHaveText(
    'اسم المستخدم أو كلمة السر مش مظبوطين',
  );
});

test('the right password lands on /admin, in Arabic RTL', async ({ page }) => {
  await page.goto('/admin/login');
  await page.getByLabel('اسم المستخدم').fill(` ${E2E_USER.username.toUpperCase()} `);
  await page.getByLabel('كلمة السر').fill(E2E_USER.password);
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.goto('/admin/settings');
  await page.getByRole('button', { name: 'تسجيل خروج' }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
});
