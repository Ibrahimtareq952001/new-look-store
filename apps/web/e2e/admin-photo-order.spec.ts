import { test, expect, type Page } from '@playwright/test';
import { E2E_USER } from './global-setup';
import { loginAs, smallTargets, TOUCH_ADMIN_MIN } from './helpers';
import { uploadsInWindow } from './redis';

// NLK-70 (Ibrahim, 2026-12-06): photos are ordered with "خليها الغلاف" and ↑ ↓, not by dragging,
// two photos to a row. The screen is the same for both accounts; these specs upload as the owner,
// so the editor's specs keep the editor's 60 uploads per 10 minutes (api/uploads).

const fixture = (name: string) => new URL(`../src/lib/admin/fixtures/${name}`, import.meta.url).pathname;
const N = ['١', '٢', '٣'];

const FRESH_WINDOW = 'the photo specs start with a fresh upload window';

test.beforeEach(async ({ page }, testInfo) => {
  // No login for the window check: it reads Redis before the photos-ai spec beside it uploads.
  if (testInfo.title === FRESH_WINDOW) return;
  await loginAs(page, 'owner');
});

// The publish specs upload as the owner too; the upload-window project clears the count first.
test(FRESH_WINDOW, async () => expect(await uploadsInWindow(E2E_USER.username)).toBe(0));

/** Three photos on the add screen: the third starts the second row. (Few uploads: 60 per 10 min.) */
async function threePhotos(page: Page) {
  await page.goto('/admin/products/new');
  await page
    .getByLabel('اختار صور من الموبايل')
    .setInputFiles([fixture('rotated-gps.jpg'), fixture('transparent.png'), fixture('rotated-gps.jpg')]);
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(3);
}

const photo = (page: Page, n: string) => page.getByRole('img', { name: `صورة ${n}` });
const tile = (page: Page, n: string) => page.getByRole('listitem').filter({ has: photo(page, n) });
const order = (page: Page) => Promise.all(N.map((n) => photo(page, n).getAttribute('src')));

test('two photos to a row', async ({ page }) => {
  await threePhotos(page);
  const box = await Promise.all(N.map(async (n) => (await photo(page, n).boundingBox())!));
  expect(Math.abs(box[0]!.y - box[1]!.y)).toBeLessThan(1);
  expect(box[2]!.y).toBeGreaterThan(box[0]!.y + box[0]!.height);
});

test('the count no longer says to drag', async ({ page }) => {
  await threePhotos(page);
  await expect(page.getByText('الصور (٣)', { exact: true })).toBeVisible();
  await expect(page.getByText(/اسحب/)).toHaveCount(0);
});

test('"خليها الغلاف" on a photo in the second row makes it the cover', async ({ page }) => {
  await threePhotos(page);
  const [first, second, third] = await order(page);
  await tile(page, '٣').getByRole('button', { name: 'خليها الغلاف' }).click();
  expect(await order(page)).toEqual([third, first, second]);
  await expect(tile(page, '١').getByText('الغلاف', { exact: true })).toBeVisible();
});

test('the cover has no "خليها الغلاف"; every other photo has one', async ({ page }) => {
  await threePhotos(page);
  await expect(tile(page, '١').getByRole('button', { name: 'خليها الغلاف' })).toHaveCount(0);
  for (const n of ['٢', '٣'])
    await expect(tile(page, n).getByRole('button', { name: 'خليها الغلاف' })).toBeVisible();
});

test('↑ moves a photo one step nearer the cover, ↓ one step away, and the focus stays on it', async ({
  page,
}) => {
  await threePhotos(page);
  const [first, second, third] = await order(page);
  await page.getByRole('button', { name: 'قدّم صورة ٣' }).click();
  expect(await order(page)).toEqual([first, third, second]);
  await expect(page.getByRole('button', { name: 'قدّم صورة ٢' })).toBeFocused();
  await page.getByRole('button', { name: 'أخّر صورة ١' }).click();
  expect(await order(page)).toEqual([third, first, second]);
  await expect(page.getByRole('button', { name: 'أخّر صورة ٢' })).toBeFocused();
  await expect(page.getByRole('button', { name: '↑' })).toHaveCount(0); // named for a screen reader
});

test('↑ is off on the cover and ↓ on the last photo', async ({ page }) => {
  await threePhotos(page);
  await expect(page.getByRole('button', { name: 'قدّم صورة ١' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'أخّر صورة ٣' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'أخّر صورة ١' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'قدّم صورة ٣' })).toBeEnabled();
});

test(`the photo buttons are at least ${TOUCH_ADMIN_MIN}×${TOUCH_ADMIN_MIN} and fit a 360px phone`, async ({
  page,
}) => {
  await threePhotos(page);
  for (const width of [page.viewportSize()!.width, 360]) {
    // The same three photos at 360px: the reload brings them back from the draft (no new uploads).
    await page.setViewportSize({ width, height: 800 });
    await page.reload();
    await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(3);
    await expect(page.getByRole('button', { name: /^قدّم صورة/ })).toHaveCount(3);
    await expect(page.getByRole('button', { name: /^أخّر صورة/ })).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'خليها الغلاف' })).toHaveCount(2);
    expect(await smallTargets(page, TOUCH_ADMIN_MIN), `${width}px`).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${width}px`).toBeLessThanOrEqual(0);
  }
});
