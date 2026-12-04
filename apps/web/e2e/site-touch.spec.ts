import { test, expect } from '@playwright/test';
import { smallTargets } from './helpers';

const PAGES = [
  '/',
  '/collection',
  '/collection/winter?type=overcoat&size=4XL',
  '/p/NL-0001',
  '/p/NL-0005',
  '/does-not-exist',
  '/en',
  '/en/p/NL-0007',
];

test.describe('tap targets', () => {
  for (const path of PAGES) {
    test(`every tap target on ${path} is at least 48×48`, async ({ page }) => {
      await page.goto(path);
      expect(await smallTargets(page)).toEqual([]);
    });
  }

  test('every tap target in the open menu is at least 48×48', async ({ page }) => {
    test.skip(test.info().project.name === 'desktop', 'the menu and "other sizes" are phone-only');
    await page.goto('/');
    await page.getByRole('button', { name: 'القائمة' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await smallTargets(page)).toEqual([]);
  });

  test('every tap target in the open search and the other sizes is at least 48×48', async ({ page }) => {
    test.skip(test.info().project.name === 'desktop', 'the menu and "other sizes" are phone-only');
    await page.goto('/collection#search');
    await page.getByText('مقاسات تانية').click();
    expect(await smallTargets(page)).toEqual([]);
  });
});
