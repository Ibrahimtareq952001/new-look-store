import { expect, type Page } from '@playwright/test';
import { E2E_EDITOR, E2E_USER } from './global-setup';

/** The open/closed status comes from the server (/api/open-status); pin what it answers. */
export async function serverSays(page: Page, status: object) {
  await page.route('**/api/open-status', (route) => route.fulfill({ json: status }));
}

/** Log in through the real login screen, as the e2e owner or the e2e editor. */
export async function loginAs(page: Page, who: 'owner' | 'editor') {
  const account = who === 'owner' ? E2E_USER : E2E_EDITOR;
  await page.goto('/admin/login');
  await page.getByLabel('اسم المستخدم').fill(account.username);
  await page.getByLabel('كلمة السر').fill(account.password);
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}
