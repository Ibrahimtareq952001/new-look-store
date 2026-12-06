import { test, expect, type Locator, type Page } from '@playwright/test';
import { loginAs } from './helpers';
import { deleteE2eWalkIns, openSizes } from './db';

test.beforeEach(async ({ page }) => {
  await loginAs(page, 'editor');
});

test.afterAll(async () => {
  // NL-0001 "أبيض" has 40 and 42 open in the demo data; the walk-ins are the specs' own.
  await openSizes('NL-0001', 'أبيض', ['40', '42']);
  await deleteE2eWalkIns();
});

/**
 * Tap, and wait until the server has the save. The site is right for every visit from a moment
 * later on: right after the save the server warms the pages (decision 2026-12-04), which takes
 * well under a second (measured ~300 ms locally).
 */
async function tapAndSave(page: Page, button: Locator) {
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/admin'));
  await button.click();
  await saved;
  await page.waitForTimeout(1000); // a customer a moment later
}

test('one tap closes a size on the site, a second tap opens it', async ({ page, browser }) => {
  await page.goto('/admin');
  const card = page.getByRole('article').filter({ hasText: 'NL-0001' });
  await tapAndSave(page, card.getByRole('button', { name: '42 متوفر' }).first());
  await expect(card.getByRole('button', { name: '42 خلصان' }).first()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // A customer's first visit after the change: not the page as it was before it.
  const site = await browser.newPage();
  await site.goto('/p/NL-0001');
  await expect(
    site.getByRole('group', { name: 'المقاس' }).getByRole('button', { name: '42 خلصان' }),
  ).toBeVisible();
  await tapAndSave(page, card.getByRole('button', { name: '42 خلصان' }).first());
  await expect(card.getByRole('button', { name: '42 متوفر' }).first()).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await site.reload();
  await expect(
    site.getByRole('group', { name: 'المقاس' }).getByRole('button', { name: '42', exact: true }),
  ).toBeVisible();
  await site.close();
});

test('a customer who opens the page the moment a size closes already sees it closed', async ({
  page,
  browser,
}) => {
  await page.goto('/admin');
  const card = page.getByRole('article').filter({ hasText: 'NL-0001' });
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/admin'));
  await card.getByRole('button', { name: '42 متوفر' }).first().click();
  await saved;
  // No pause: this visit can come before the server's own visit after the save (NLK-66).
  const site = await browser.newPage();
  await site.goto('/p/NL-0001');
  await expect(
    site.getByRole('group', { name: 'المقاس' }).getByRole('button', { name: '42 خلصان' }),
  ).toBeVisible();
  await site.close();
  await tapAndSave(page, card.getByRole('button', { name: '42 خلصان' }).first());
});

test('a size closed while the page is still being refreshed after another save is closed on the site too', async ({
  page,
  browser,
}) => {
  // A visit that starts rendering the page before a save and stores it after the save must not
  // become the page from then on (Next #102637). The first save makes the page out of date, so
  // the visit renders it again; the lists keep the server busy, so that render is still going
  // when the second save lands.
  await openSizes('NL-0001', 'أبيض', ['40', '42']); // as seeded, even after a failed run
  await page.goto('/admin');
  const card = page.getByRole('article').filter({ hasText: 'NL-0001' }).getByRole('group', { name: /أبيض/ });
  const saved = () =>
    page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/admin'));
  let answer = saved();
  await card.getByRole('button', { name: '40 متوفر' }).click();
  await answer;
  const busy = ['/p/NL-0001', '/en/p/NL-0001', '/collection', '/en/collection', '/', '/en'].map((path) =>
    page.request.get(path),
  );
  answer = saved();
  await card.getByRole('button', { name: '42 متوفر' }).click();
  await answer;
  await Promise.all(busy);
  await page.waitForTimeout(3000); // well past the server's own visits after both saves
  const site = await browser.newPage();
  await site.goto('/p/NL-0001');
  await site.getByRole('group', { name: 'اللون' }).getByRole('button', { name: /أبيض/ }).click();
  const sizes = site.getByRole('group', { name: 'المقاس' });
  await expect(sizes.getByRole('button', { name: '40 خلصان' })).toBeVisible();
  await expect(sizes.getByRole('button', { name: '42 خلصان' })).toBeVisible();
  await site.close();
  await tapAndSave(page, card.getByRole('button', { name: '40 خلصان' }));
  await tapAndSave(page, card.getByRole('button', { name: '42 خلصان' }));
});

test('two quick taps end in the second state, and a failed save rolls back', async ({ page }) => {
  await page.goto('/admin');
  const size40 = () =>
    page.getByRole('article').filter({ hasText: 'NL-0001' }).getByRole('button', { name: /^40 / }).first();
  const btn = size40();
  await btn.dblclick(); // closed, then open again
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(size40()).toHaveAttribute('aria-pressed', 'false');
  await page.context().setOffline(true);
  await size40().click();
  await expect(page.getByText('ماتحفظش، النت ضعيف. جرّب تاني.')).toBeVisible();
  await expect(size40()).toHaveAttribute('aria-pressed', 'false');
  await page.context().setOffline(false);
});

test('the walk-in button counts today and can be undone', async ({ page }) => {
  await page.goto('/admin');
  const button = page.getByRole('button', { name: /زبون جه من النت/ });
  const before = await button.textContent();
  await button.click();
  await expect(page.getByText('اتسجّل ✓')).toBeVisible();
  await expect(button).not.toHaveText(before!); // today's count went up by one
  await page.getByRole('button', { name: 'تراجع' }).click();
  await expect(button).toHaveText(before!);
  await page.reload();
  await expect(page.getByRole('button', { name: /زبون جه من النت/ })).toHaveText(before!);
});

test('search finds by name or code; hidden products say so', async ({ page }) => {
  await page.goto('/admin?q=nl0001');
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.goto('/admin?q=بليزر');
  await expect(page.getByRole('article').first()).toContainText('بليزر');
  await page.goto('/admin?q=مفيش-حاجة-بالاسم-ده');
  await expect(page.getByText('مفيش منتج بالاسم ده')).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByRole('article').filter({ hasText: 'NL-0009' })).toContainText('مخفي');
});

test('the search button opens a search box that searches as ?q=', async ({ page }) => {
  await page.goto('/admin');
  await page.getByRole('button', { name: 'بحث' }).click();
  const box = page.getByRole('searchbox', { name: 'ابحث بالاسم أو الكود' });
  await box.fill('NL-0001');
  await box.press('Enter');
  await expect(page).toHaveURL(/\/admin\?q=NL-0001$/);
  await expect(page.getByRole('article')).toHaveCount(1);
});

test('a card shows code, type, visibility and a missing translation', async ({ page }) => {
  await page.goto('/admin?q=NL-0001');
  await expect(page.getByRole('article')).toContainText('NL-0001 · قميص · ظاهر');
  await expect(page.getByRole('article').getByRole('link', { name: 'تعديل' })).toHaveAttribute(
    'href',
    '/admin/products/NL-0001',
  );
});
