import { test, expect } from '@playwright/test';
import { loginAs, smallTargets } from './helpers';

// The 48×48 scan of site-touch.spec.ts, on the admin screens (logged in). /admin/products/new
// joins this list in Task 6, when it exists.
const PAGES = ['/admin', '/admin/numbers', '/admin/settings'];

test('every tap target on the admin screens is at least 48×48', async ({ page }) => {
  await loginAs(page, 'editor');
  for (const path of PAGES) {
    await page.goto(path);
    expect(await smallTargets(page), path).toEqual([]);
  }
});
