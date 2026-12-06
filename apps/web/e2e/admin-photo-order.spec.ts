import { test, expect, type Page } from '@playwright/test';
import { loginAs } from './helpers';

// NLK-70 (Ibrahim, 2026-12-06): photos are ordered with "خليها الغلاف" and ↑ ↓, not by dragging,
// two photos to a row.

const fixture = (name: string) => new URL(`../src/lib/admin/fixtures/${name}`, import.meta.url).pathname;
const N = ['١', '٢', '٣', '٤'];

test.beforeEach(async ({ page }) => {
  await loginAs(page, 'editor');
});

/** Four photos on the add screen: two rows of two. */
async function fourPhotos(page: Page) {
  await page.goto('/admin/products/new');
  await page
    .getByLabel('اختار صور من الموبايل')
    .setInputFiles([
      fixture('rotated-gps.jpg'),
      fixture('transparent.png'),
      fixture('rotated-gps.jpg'),
      fixture('transparent.png'),
    ]);
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(4);
}

const photo = (page: Page, n: string) => page.getByRole('img', { name: `صورة ${n}` });
const tile = (page: Page, n: string) => page.getByRole('listitem').filter({ has: photo(page, n) });
const order = (page: Page) => Promise.all(N.map((n) => photo(page, n).getAttribute('src')));

test('two photos to a row', async ({ page }) => {
  await fourPhotos(page);
  const box = await Promise.all(N.map(async (n) => (await photo(page, n).boundingBox())!));
  expect(Math.abs(box[0]!.y - box[1]!.y)).toBeLessThan(1);
  expect(box[2]!.y).toBeGreaterThan(box[0]!.y + box[0]!.height);
  expect(Math.abs(box[2]!.y - box[3]!.y)).toBeLessThan(1);
});

test('"خليها الغلاف" on a photo in the second row makes it the cover', async ({ page }) => {
  await fourPhotos(page);
  const [first, second, third, fourth] = await order(page);
  await tile(page, '٤').getByRole('button', { name: 'خليها الغلاف' }).click();
  expect(await order(page)).toEqual([fourth, first, second, third]);
  await expect(tile(page, '١').getByText('الغلاف', { exact: true })).toBeVisible();
});

test('the cover has no "خليها الغلاف"; every other photo has one', async ({ page }) => {
  await fourPhotos(page);
  await expect(tile(page, '١').getByRole('button', { name: 'خليها الغلاف' })).toHaveCount(0);
  for (const n of ['٢', '٣', '٤'])
    await expect(tile(page, n).getByRole('button', { name: 'خليها الغلاف' })).toBeVisible();
});

test('↑ moves a photo one step nearer the cover, ↓ one step away, and the focus stays on it', async ({
  page,
}) => {
  await fourPhotos(page);
  const [first, second, third, fourth] = await order(page);
  await page.getByRole('button', { name: 'قدّم صورة ٤' }).click();
  expect(await order(page)).toEqual([first, second, fourth, third]);
  await expect(page.getByRole('button', { name: 'قدّم صورة ٣' })).toBeFocused();
  await page.getByRole('button', { name: 'أخّر صورة ١' }).click();
  expect(await order(page)).toEqual([second, first, fourth, third]);
  await expect(page.getByRole('button', { name: 'أخّر صورة ٢' })).toBeFocused();
  await expect(page.getByRole('button', { name: '↑' })).toHaveCount(0); // named for a screen reader
});

test('↑ is off on the cover and ↓ on the last photo', async ({ page }) => {
  await fourPhotos(page);
  await expect(page.getByRole('button', { name: 'قدّم صورة ١' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'أخّر صورة ٤' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'أخّر صورة ١' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'قدّم صورة ٤' })).toBeEnabled();
});
