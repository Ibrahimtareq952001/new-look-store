import { test, expect, type Page } from '@playwright/test';
import { loginAs } from './helpers';
import { deleteE2eWalkIns, logE2eWalkInsAt } from './db';

test.afterAll(async () => {
  await deleteE2eWalkIns();
});

/** "٨٧" → 87. */
const fromArabic = (s: string) => Number(s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))));

function tile(page: Page, name: string) {
  return page.getByRole('region', { name });
}

async function tileNumber(page: Page, name: string) {
  const value = tile(page, name).locator('data');
  const text = (await value.textContent()) ?? '';
  expect(text).toMatch(/^[٠-٩]+$/); // Arabic digits, as on the board
  const n = fromArabic(text);
  await expect(value).toHaveAttribute('value', String(n));
  return n;
}

test('the walk-in count follows the period tabs', async ({ page }) => {
  await loginAs(page, 'owner');
  // The dev database may hold walk-ins of its own: count from what the screen shows first.
  await page.goto('/admin/numbers?p=month');
  const month = await tileNumber(page, 'زباين جم من النت');
  await page.goto('/admin/numbers?p=all');
  const all = await tileNumber(page, 'زباين جم من النت');

  const now = Date.now();
  await logE2eWalkInsAt([new Date(now - 60_000), new Date(now - 30_000), new Date(now - 40 * 86_400_000)]);

  await page.goto('/admin/numbers');
  const tabs = page.getByRole('tablist', { name: 'المدة' });
  await expect(tabs.getByRole('tab', { name: 'الشهر ده' })).toHaveAttribute('aria-selected', 'true');
  expect(await tileNumber(page, 'زباين جم من النت')).toBe(month + 2);
  await expect(tile(page, 'زباين جم من النت')).toContainText('عن الشهر اللي فات');

  await tabs.getByRole('tab', { name: 'من الإطلاق' }).click();
  await expect(page).toHaveURL(/\?p=all$/);
  await expect(tabs.getByRole('tab', { name: 'من الإطلاق' })).toHaveAttribute('aria-selected', 'true');
  expect(await tileNumber(page, 'زباين جم من النت')).toBe(all + 3);
  await expect(tile(page, 'زباين جم من النت')).not.toContainText('اللي فات'); // no change line

  await tabs.getByRole('tab', { name: 'الأسبوع ده' }).click();
  await expect(page).toHaveURL(/\?p=week$/);
  await expect(tile(page, 'زباين جم من النت')).toContainText('عن الأسبوع اللي فات');

  // P7 adds these with the analytics (Choice 13); the goal card waits for the baseline.
  for (const later of ['رسايل واتساب', 'زيارات الموقع', 'أكتر قطع الناس سألت عليها', 'هدفنا']) {
    await expect(page.getByText(later)).toHaveCount(0);
  }
});

test('products on the site: listed now, and how many of them came this month', async ({ page }) => {
  await loginAs(page, 'editor');
  await page.goto('/admin/numbers');
  const listed = tile(page, 'منتجات على الموقع');
  expect(await tileNumber(page, 'منتجات على الموقع')).toBeGreaterThan(0);
  await expect(listed.locator('p')).toHaveText(/^(\+[١-٩][٠-٩]*|٠) الشهر ده$/);
  await page.goto('/admin/numbers?p=all');
  await expect(listed.locator('p')).toHaveCount(0);
});

test('an unknown period shows this month', async ({ page }) => {
  await loginAs(page, 'editor');
  await page.goto('/admin/numbers?p=year');
  await expect(page.getByRole('tab', { name: 'الشهر ده' })).toHaveAttribute('aria-selected', 'true');
});
