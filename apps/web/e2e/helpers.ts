import type { Page } from '@playwright/test';

/** The open/closed status comes from the server (/api/open-status); pin what it answers. */
export async function serverSays(page: Page, status: object) {
  await page.route('**/api/open-status', (route) => route.fulfill({ json: status }));
}
