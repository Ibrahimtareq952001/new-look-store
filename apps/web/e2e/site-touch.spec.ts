import { test, expect, type Page } from '@playwright/test';

// Every tap target is at least 48×48 CSS px (brand/tokens.json touch.min), measured on the
// rendered element at the phone viewport (the "mobile" project, Pixel 7).
const MIN = 48;
const INTERACTIVE =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"]';

async function smallTargets(page: Page): Promise<string[]> {
  return page.locator(INTERACTIVE).evaluateAll(
    (els, min) =>
      els
        .filter((el) => {
          const box = el.getBoundingClientRect();
          // Not shown (closed menu, desktop-only parts) or visually hidden for screen readers only.
          return (
            (el as HTMLElement).checkVisibility({ visibilityProperty: true }) &&
            box.width > 1 &&
            box.height > 1
          );
        })
        // A checkbox or radio is tapped through its label: measure the label.
        .map((el) => ({ el, box: (el.closest('label') ?? el).getBoundingClientRect() }))
        .filter(({ box }) => box.width < min - 0.5 || box.height < min - 0.5)
        .map(({ el, box }) => {
          const name =
            el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 30) ?? el.tagName;
          return `${el.tagName.toLowerCase()} "${name}" ${Math.round(box.width)}×${Math.round(box.height)}`;
        }),
    MIN,
  );
}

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
