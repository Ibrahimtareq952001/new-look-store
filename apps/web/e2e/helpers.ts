import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import { E2E_EDITOR, E2E_USER } from './global-setup';

/** The open/closed status comes from the server (/api/open-status); pin what it answers. */
export async function serverSays(page: Page, status: object) {
  await page.route('**/api/open-status', (route) => route.fulfill({ json: status }));
}

/** Log in through the real login screen, as the e2e owner or the e2e editor. */
export async function loginAs(page: Page, who: 'owner' | 'editor') {
  const account = who === 'owner' ? E2E_USER : E2E_EDITOR;
  await loginWith(page, account.username, account.password);
}

/** Log in through the real login screen with any account (one a spec has just made, say). */
export async function loginWith(page: Page, username: string, password: string) {
  await page.goto('/admin/login');
  await page.getByLabel('اسم المستخدم').fill(username);
  await page.getByLabel('كلمة السر').fill(password);
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

// Every tap target is at least touch.min (48) CSS px on the site and touch.admin-min (56) in the
// admin (brand/tokens.json), measured on the rendered element at the phone viewport.
const TOKENS = JSON.parse(readFileSync(new URL('../../../brand/tokens.json', import.meta.url), 'utf8'));
export const TOUCH_MIN: number = TOKENS.touch.min;
export const TOUCH_ADMIN_MIN: number = TOKENS.touch['admin-min'];
const INTERACTIVE =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"]';

export async function smallTargets(page: Page, min = TOUCH_MIN): Promise<string[]> {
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
    min,
  );
}

/**
 * Do something that saves through a Server Action, wait until the server has it, then a moment
 * more: the site is right for a customer from then on (the server warms the pages, ~0.3 s).
 */
export async function saveAndWait(page: Page, act: () => Promise<void>) {
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'POST' && 'next-action' in r.request().headers(),
  );
  await act();
  await saved;
  await page.waitForTimeout(1000);
}

/**
 * Tap a toggle button until it shows as pressed. A page is on screen before React runs, and a
 * tap then is lost (site-journey failed this way, 2026-12-05). Never taps a pressed button
 * again: the size buttons toggle.
 */
export async function press(button: Locator) {
  await expect(async () => {
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true', { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/**
 * The AI is off for this page (P6), as when the worker is down: every suggestion job it asks
 * about stays QUEUED, so the form is the P5 form. Specs that fill the add form by hand use it,
 * so a suggestion landing halfway (a tapped "الشغل" turned off again) can't change what they test.
 */
export async function aiOff(page: Page) {
  await page.route('**/admin/api/ai/jobs/*', (route) => route.fulfill({ json: { status: 'QUEUED' } }));
}
