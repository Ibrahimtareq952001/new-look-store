import { test, expect } from '@playwright/test';
import { loginAs, smallTargets, TOUCH_ADMIN_MIN } from './helpers';

// The admin is used standing in the shop, one-handed: every tap target is at least
// touch.admin-min (56×56, brand/tokens.json), not the site's 48 (Ibrahim, 2026-12-04).
const PAGES = [
  '/admin',
  '/admin/products/new',
  '/admin/products/new?step=2',
  '/admin/numbers',
  '/admin/settings',
  '/admin/settings/sizes',
];

test(`every tap target on the login screen is at least ${TOUCH_ADMIN_MIN}×${TOUCH_ADMIN_MIN}`, async ({
  page,
}) => {
  expect(TOUCH_ADMIN_MIN).toBe(56);
  await page.goto('/admin/login');
  expect(await smallTargets(page, TOUCH_ADMIN_MIN)).toEqual([]);
});

test(`every tap target on the admin screens is at least ${TOUCH_ADMIN_MIN}×${TOUCH_ADMIN_MIN}`, async ({
  page,
}) => {
  await loginAs(page, 'editor');
  for (const path of PAGES) {
    await page.goto(path);
    expect(await smallTargets(page, TOUCH_ADMIN_MIN), path).toEqual([]);
  }
});

test(`every tap target on "تعديل المنتج" and "لون جديد" is at least ${TOUCH_ADMIN_MIN}×${TOUCH_ADMIN_MIN}`, async ({
  page,
}) => {
  await loginAs(page, 'editor');
  await page.goto('/admin');
  const edit = await page.getByRole('link', { name: 'تعديل' }).first().getAttribute('href');
  expect(edit).toMatch(/^\/admin\/products\/NL-\d{4,}$/);
  for (const path of [edit!, `${edit}/colours/new`]) {
    await page.goto(path);
    expect(await smallTargets(page, TOUCH_ADMIN_MIN), path).toEqual([]);
  }
});

test(`the owner's settings (account tools) are at least ${TOUCH_ADMIN_MIN}×${TOUCH_ADMIN_MIN} too`, async ({ page }) => {
  await loginAs(page, 'owner');
  await page.goto('/admin/settings');
  await expect(page.getByRole('button', { name: '+ حساب جديد' })).toBeVisible();
  expect(await smallTargets(page, TOUCH_ADMIN_MIN), '/admin/settings (owner)').toEqual([]);
});
