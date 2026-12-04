import { test, expect, type Page } from '@playwright/test';

/** Every text node in a dark (charcoal) section whose colour is the brand crimson. */
async function crimsonOnCharcoal(page: Page) {
  return page.evaluate(() => {
    const crimson = 'rgb(200, 16, 46)';
    const charcoal = new Set(['rgb(28, 28, 28)', 'rgb(38, 38, 38)']);
    const background = (el: Element | null): string => {
      while (el) {
        const bg = getComputedStyle(el).backgroundColor;
        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
        el = el.parentElement;
      }
      return 'rgb(255, 255, 255)';
    };
    const bad: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim();
      const el = n.parentElement;
      if (!text || !el || el.closest('[hidden], dialog:not([open]), script, style')) continue;
      if (getComputedStyle(el).color === crimson && charcoal.has(background(el))) bad.push(text);
    }
    return bad;
  });
}

test.describe('home', () => {
  test('the hero title, in Arabic and in English', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('أناقة الرجل بخبرة ٤٠ سنة');
    await page.goto('/en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'The Gentleman’s Wardrobe Forty years of expertise',
    );
  });

  test('explore goes to the collection, and the four occasions to their pages', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'اكتشف التشكيلة' })).toHaveAttribute('href', '/collection');
    const section = page.getByRole('region', { name: 'تسوّق حسب المناسبة' });
    for (const slug of ['weddings', 'work', 'casual', 'winter']) {
      await expect(section.locator(`a[href="/collection/${slug}"]`)).toHaveCount(1);
    }
    await expect(section.locator('a[href="/collection/weddings"]')).toContainText('بليزر، قميص، بنطلون قماش');
  });

  test('new arrivals shows four cards, one asking for the price', async ({ page }) => {
    await page.goto('/');
    const section = page.getByRole('region', { name: 'وصل حديثًا' });
    await expect(section.locator('a[href^="/p/"]')).toHaveCount(4);
    await expect(section.getByText('اسأل عن السعر')).toBeVisible();
    await expect(section.getByRole('link', { name: 'عرض الكل' })).toHaveAttribute('href', '/collection');
  });

  test('visit shows the address, the hours from the settings and WhatsApp', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-01-10T15:00:00Z')); // 17:00 Cairo
    await page.goto('/');
    const visit = page.locator('#visit');
    await expect(visit).toContainText('العجمي – الهانوفيل، شارع رضوان');
    await expect(visit).toContainText('كل يوم من ١٢ الظهر لـ ١٢ بالليل');
    await expect(visit.getByRole('link', { name: 'كلّمنا واتساب' })).toHaveAttribute(
      'href',
      /^https:\/\/wa\.me\/201000000000/,
    );
  });

  test('when the shop is closed, visit says so and offers a message', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-01-10T22:30:00Z')); // 00:30 Cairo
    await page.goto('/');
    const visit = page.locator('#visit');
    await expect(visit).toContainText('مقفول دلوقتي · بيفتح الساعة ١٢ الظهر');
    await expect(visit).toContainText('ابعتلنا على واتساب دلوقتي، ونرد عليك أول ما نفتح.');
    await expect(visit.getByRole('link', { name: 'ابعت رسالة' })).toHaveAttribute(
      'href',
      /^https:\/\/wa\.me\//,
    );
  });

  test('the story and service sections are where the menu points', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#story')).toContainText('أ/ طارق عبدالعال');
    await expect(page.locator('#service')).toContainText('تقصير وتضييق ببلاش');
  });

  test('no placeholder text, and no crimson text on charcoal', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('صورة مؤقتة')).toHaveCount(0);
    expect(await crimsonOnCharcoal(page)).toEqual([]);
    await page.goto('/en');
    expect(await crimsonOnCharcoal(page)).toEqual([]);
  });

  test('at 1440 wide the desktop nav shows and the menu button hides', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('banner').getByRole('navigation', { name: 'القائمة' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'القائمة' })).toBeHidden();
    expect(await crimsonOnCharcoal(page)).toEqual([]);
  });
});
