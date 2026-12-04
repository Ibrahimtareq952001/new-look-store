import { test, expect } from '@playwright/test';

// The "public" project: a second server with SITE_PUBLIC=true (playwright.config.ts).

test('once public: the sitemap lists listed products in both languages, never hidden ones', async ({
  request,
}) => {
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toMatch(/<loc>[^<]*\/p\/NL-0001<\/loc>/);
  expect(sitemap).toMatch(/hreflang="en" href="[^"]*\/en\/p\/NL-0001"/);
  expect(sitemap).toMatch(/<loc>[^<]*\/collection\/weddings<\/loc>/);
  for (const code of ['NL-0009', 'NL-0010']) expect(sitemap).not.toContain(`/p/${code}<`);
});

test('once public: robots allows the site but not the admin, and names the sitemap', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /admin');
  expect(robots).toMatch(/Sitemap: .*\/sitemap\.xml/);
  expect(robots).not.toMatch(/Disallow: \/\s*$/m);
});
