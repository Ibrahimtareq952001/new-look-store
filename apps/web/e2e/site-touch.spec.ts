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

// The phone-only menu and "other sizes" are in site-touch-phone.spec.ts (mobile project only).
test.describe('tap targets', () => {
  for (const path of PAGES) {
    test(`every tap target on ${path} is at least 48×48`, async ({ page }) => {
      await page.goto(path);
      expect(await smallTargets(page)).toEqual([]);
    });
  }
});
