import { test, expect } from '@playwright/test';
import { smallTargets } from './helpers';

// The menu and "other sizes" are phone-only: this file runs in the mobile project only
// (playwright.config.ts), so no test here skips on the desktop.
test.describe('tap targets on the phone', () => {
  test('every tap target in the open menu is at least 48×48', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'القائمة' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await smallTargets(page)).toEqual([]);
  });

  test('every tap target in the open search and the other sizes is at least 48×48', async ({ page }) => {
    await page.goto('/collection#search');
    await page.getByText('مقاسات تانية').click();
    expect(await smallTargets(page)).toEqual([]);
  });
});
