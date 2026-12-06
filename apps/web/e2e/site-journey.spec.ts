import { test, expect, type Page } from '@playwright/test';
import { press } from './helpers';

// The whole customer path, run by both the "mobile" (Pixel 7) and "desktop" (1440×900) projects.
const isDesktop = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;
const visible = (page: Page, name: string) =>
  page.getByRole('banner').getByRole('link', { name, exact: true }).filter({ visible: true }).first();

test('home → weddings → XL → a product → colour and XL → WhatsApp → English → back to Arabic', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByRole('main')
    .getByRole('link', { name: /^أفراح ومناسبات/ })
    .click();
  await expect(page).toHaveURL(/\/collection\/weddings$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('أفراح ومناسبات');

  // Filter by XL: a chip on phones, the sidebar form on desktop.
  if (isDesktop(page)) {
    await page
      .getByRole('complementary', { name: 'الفلاتر' })
      .getByRole('checkbox', { name: 'XL', exact: true })
      .check();
  } else {
    await page
      .getByRole('region', { name: 'الفلاتر' })
      .getByRole('link', { name: 'XL', exact: true })
      .click();
  }
  await expect(page).toHaveURL(/\/collection\/weddings\?size=XL$/);

  const card = page.locator('main a[href^="/p/"]').first();
  const href = (await card.getAttribute('href'))!;
  const code = href.split('/').pop()!;
  await card.click();
  await expect(page).toHaveURL(new RegExp(`/p/${code}$`));
  const name = (await page.getByRole('heading', { level: 1 }).textContent())!;

  // A colour that has XL in stock.
  const colours = page.getByRole('group', { name: 'اللون:' }).getByRole('button');
  const sizes = page.getByRole('group', { name: 'المقاس:' });
  let colour = '';
  for (const button of await colours.all()) {
    await press(button);
    if (await sizes.getByRole('button', { name: 'XL', exact: true }).isVisible()) {
      colour = (await button.getAttribute('aria-label'))!.split(' ')[0]!;
      break;
    }
  }
  expect(colour, 'a colour with XL in stock').not.toBe('');
  await press(sizes.getByRole('button', { name: 'XL', exact: true }));

  const order = page.getByRole('link', { name: 'اطلب مقاس XL على واتساب' });
  const text = new URL((await order.getAttribute('href'))!).searchParams.get('text')!;
  expect(text).toContain(`${name} (${code})`);
  expect(text).toContain(`اللون: ${colour}`);
  expect(text).toContain('المقاس: XL');
  // The page link opens on the ordered colour (decisions.md, 2026-12-04).
  expect(text).toMatch(new RegExp(`/p/${code}\\?color=[0-9a-f]{6}$`));

  await visible(page, 'English').click();
  await expect(page).toHaveURL(new RegExp(`/en/p/${code}`));
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('group', { name: /Size/ })).toBeVisible();

  await visible(page, 'العربية').click();
  await expect(page).toHaveURL(new RegExp(`^[^?]*/p/${code}`));
  expect(new URL(page.url()).pathname).toBe(`/p/${code}`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
});

// A phone on a slow line shows the page before its scripts run. A tap then is lost, so the
// journey's taps wait until they take (the journey failed this way 1 run in 5, 2026-12-05).
test('a colour and a size tapped before the page is ready still count', async ({ page }) => {
  await page.route('**/_next/static/chunks/*.js', async (route) => {
    await new Promise((r) => setTimeout(r, 2_000));
    await route.continue();
  });
  await page.goto('/p/NL-0001', { waitUntil: 'commit' });
  const colours = page.getByRole('group', { name: 'اللون:' }).getByRole('button');
  const sizes = page.getByRole('group', { name: 'المقاس:' });
  const colour = colours.last();
  await press(colour);
  const label = (await sizes.getByRole('button', { pressed: false }).first().getAttribute('aria-label'))!;
  await press(sizes.getByRole('button', { name: label, exact: true }));
  await expect(page.getByRole('link', { name: `اطلب مقاس ${label} على واتساب` })).toBeVisible();
});
