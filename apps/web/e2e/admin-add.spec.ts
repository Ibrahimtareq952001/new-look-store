import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { and, eq, gte, inArray } from 'drizzle-orm';
import { aiJobs, products, productTypes, uploads, variants } from '@newlook/db';
import { E2E_AI_WAIT_MS } from './ai-env';
import { withDb } from './db';
import { aiOff, loginAs, smallTargets, TOUCH_ADMIN_MIN } from './helpers';

const fixture = (name: string) => new URL(`../src/lib/admin/fixtures/${name}`, import.meta.url).pathname;

// P5's add form, filled by hand. The AI is off (helpers.ts): these behave as they did in P5.
test.describe('by hand, with the AI off', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, 'editor');
    await aiOff(page);
  });

  /** Step 1 with two photos, then on to step 2. */
  async function photosThenNext(page: Page) {
    await page.goto('/admin');
    await page.getByRole('link', { name: 'منتج جديد' }).click();
    await expect(page.getByText('خطوة ١ من ٢: الصور')).toBeVisible();
    await page
      .getByLabel('اختار صور من الموبايل')
      .setInputFiles([fixture('rotated-gps.jpg'), fixture('transparent.png')]);
    await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(2);
    await page.getByRole('link', { name: 'التالي' }).click();
    await expect(page.getByText('خطوة ٢ من ٢: البيانات والمقاسات')).toBeVisible();
  }

  test('add a product by hand: photos, data, sizes, publish → on the site', async ({ page }) => {
    await photosThenNext(page);
    await expect(page.getByText('اقتراح')).toHaveCount(0);
    await page.getByLabel('اسم المنتج').fill('قميص تجربة أكسفورد');
    await page.getByLabel('النوع').selectOption({ label: 'قميص' });
    await expect(page.getByText(/فالنظام أرقام والـ range ٣٦–٥٤ اتملى لوحده/)).toBeVisible();
    await page.getByLabel('اللون', { exact: true }).fill('سماوي');
    await expect(page.getByRole('radio', { name: 'سماوي' })).toBeChecked();
    await page.getByRole('button', { name: 'الشغل' }).click();
    // exact: "من" is also inside "اسم المنتج".
    await page.getByLabel('من', { exact: true }).selectOption('40');
    await page.getByLabel('لـ', { exact: true }).selectOption('44');
    await page.getByRole('button', { name: '43', exact: true }).click(); // closed
    await page.getByLabel('السعر (ج.م)').fill('١٬١٥٠');
    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible();
    await expect(page.getByRole('button', { name: 'ضيف لون تاني للمنتج ده' })).toBeVisible();
    const code = new URL(page.url()).searchParams.get('published')!;
    expect(code).toMatch(/^NL-\d{4}$/);
    const site = await page.context().newPage();
    await site.goto(`/p/${code}`);
    await expect(site.getByRole('heading', { level: 1 })).toHaveText('قميص تجربة أكسفورد');
    await expect(site.locator('main')).toContainText('١٬١٥٠ ج.م');
    const sizes = site.getByRole('group', { name: 'المقاس' });
    await expect(sizes.getByRole('button', { name: '43 خلصان' })).toBeVisible();
    await expect(sizes.getByRole('button')).toHaveCount(5); // 40–44 only
  });

  test('publishing with nothing filled shows each error under its field and keeps the photos', async ({
    page,
  }) => {
    await photosThenNext(page);
    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    const name = page.getByLabel('اسم المنتج');
    await expect(name).toHaveAccessibleDescription('اكتب اسم المنتج');
    await expect(name).toBeFocused();
    await expect(page.getByLabel('النوع')).toHaveAccessibleDescription('اختار النوع');
    await expect(page.getByLabel('اللون', { exact: true })).toHaveAccessibleDescription(
      'اكتب اسم اللون واختار دايرته',
    );
    await expect(page.getByText('اختار مناسبة واحدة على الأقل')).toBeVisible();
    await expect(page.getByText('"من" لازم يكون قبل "لـ"')).toHaveCount(0); // no type yet, so no range to blame
    await page.getByRole('link', { name: 'رجوع' }).click();
    await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(2);
  });

  test('publishing while a photo is still uploading waits for it: both photos are on the product', async ({
    page,
  }) => {
    let n = 0;
    await page.route('**/admin/api/uploads', async (route) => {
      if (++n === 2) await new Promise((r) => setTimeout(r, 4_000)); // the second photo is slow
      await route.continue();
    });
    await page.goto('/admin/products/new');
    await page
      .getByLabel('اختار صور من الموبايل')
      .setInputFiles([fixture('rotated-gps.jpg'), fixture('transparent.png')]);
    await page.getByRole('link', { name: 'التالي' }).click();
    await page.getByLabel('اسم المنتج').fill('قميص تجربة صورة بطيئة');
    await page.getByLabel('النوع').selectOption({ label: 'قميص' });
    await page.getByRole('radio', { name: 'كحلي' }).check();
    await page.getByRole('button', { name: 'الشغل' }).click();
    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible({ timeout: 15_000 });
    const code = new URL(page.url()).searchParams.get('published')!;
    await page.goto(`/admin/products/${code}`);
    await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(2);
  });

  test('a publish whose answer is lost: tapping again publishes it once, not twice and not never', async ({
    page,
  }) => {
    await photosThenNext(page);
    await page.getByLabel('اسم المنتج').fill('قميص تجربة رد ضايع');
    await page.getByLabel('النوع').selectOption({ label: 'قميص' });
    await page.getByRole('radio', { name: 'كحلي' }).check();
    await page.getByRole('button', { name: 'الشغل' }).click();
    // The first save reaches the server and is done there; its answer never reaches the phone.
    let lost = false;
    await page.route('**/admin/products/new**', async (route) => {
      if (route.request().method() !== 'POST' || lost) return route.continue();
      lost = true;
      await route.fetch();
      await route.abort('connectionreset');
    });
    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    await expect(page.getByText('ماتحفظش، النت ضعيف. جرّب تاني.')).toBeVisible();
    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible();
    await page.goto('/admin?q=' + encodeURIComponent('قميص تجربة رد ضايع'));
    await expect(page.getByRole('article')).toHaveCount(1);
  });

  test('save hidden with only a name, a type and a colour: not on the site, listed as مخفي', async ({
    page,
  }) => {
    await page.goto('/admin/products/new');
    await page.getByRole('link', { name: 'التالي' }).click();
    await page.getByLabel('اسم المنتج').fill('بليزر تجربة مخفي');
    await page.getByLabel('النوع').selectOption({ label: 'قميص' });
    await page.getByRole('radio', { name: 'كحلي' }).check();
    await expect(page.getByLabel('اللون', { exact: true })).toHaveValue('كحلي');
    await page.getByRole('button', { name: 'احفظه مخفي' }).click();
    await expect(page.getByText('اتحفظ ✓')).toBeVisible();
    const code = new URL(page.url()).searchParams.get('saved')!;
    const card = page.getByRole('article').filter({ hasText: code });
    await expect(card).toContainText('مخفي');
    const site = await page.context().newPage();
    const res = await site.goto(`/p/${code}`);
    expect(res?.status()).toBe(404);
  });

  test('a reload in the middle restores the form and the photos', async ({ page }) => {
    await photosThenNext(page);
    await page.getByLabel('اسم المنتج').fill('قميص تجربة رجوع');
    await page.getByLabel('النوع').selectOption({ label: 'قميص' });
    await page.getByLabel('اللون', { exact: true }).fill('أبيض');
    await page.getByRole('button', { name: 'كاجوال' }).click();
    let warned = false;
    page.on('dialog', (d) => {
      warned = d.type() === 'beforeunload';
      void d.accept();
    });
    await page.reload();
    await expect(page.getByText('رجّعنا اللي كنت كاتبه.')).toBeVisible();
    expect(warned).toBe(true);
    await expect(page.getByLabel('اسم المنتج')).toHaveValue('قميص تجربة رجوع');
    await expect(page.getByLabel('النوع')).toHaveValue('shirt');
    await expect(page.getByRole('radio', { name: 'أبيض' })).toBeChecked();
    await expect(page.getByRole('button', { name: 'كاجوال' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('link', { name: 'رجوع' }).click();
    await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(2);
  });

  test('publishing offline keeps everything on screen and says so', async ({ page, context }) => {
    await photosThenNext(page);
    await page.getByLabel('اسم المنتج').fill('قميص تجربة من غير نت');
    await page.getByLabel('النوع').selectOption({ label: 'قميص' });
    await page.getByLabel('اللون', { exact: true }).fill('رمادي');
    await page.getByRole('button', { name: 'الشتا' }).click();
    await context.setOffline(true);
    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    await expect(page.getByText('ماتحفظش، النت ضعيف. جرّب تاني.')).toBeVisible();
    await expect(page.getByLabel('اسم المنتج')).toHaveValue('قميص تجربة من غير نت');
    await expect(page.getByLabel('النوع')).toHaveValue('shirt');
    await expect(page.getByRole('radio', { name: 'رمادي', exact: true })).toBeChecked();
    await context.setOffline(false);
    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible();
  });

  test('"نظام تاني" adds a system with 28–32 and the range uses it', async ({ page }) => {
    await page.goto('/admin/products/new?step=2');
    await page.getByRole('radio', { name: 'نظام تاني' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('اسم النظام').fill('أطفال تجربة');
    await dialog.getByLabel('المقاسات بالترتيب، وبينهم فاصلة').fill('28، 29, 30, 31, 32');
    await dialog.getByRole('button', { name: 'ضيف النظام' }).click();
    await expect(page.getByRole('radio', { name: /أطفال تجربة/ })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByLabel('من', { exact: true })).toHaveValue('28');
    await expect(page.getByLabel('لـ', { exact: true })).toHaveValue('32');
    const sizes = page.getByRole('group', { name: 'المقاسات' });
    for (const s of ['28', '29', '30', '31', '32']) {
      await expect(sizes.getByRole('button', { name: s, exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }
  });

  test('a 16 MB photo shows the size message and the others still upload', async ({ page }) => {
    await page.goto('/admin/products/new');
    await page.getByLabel('اختار صور من الموبايل').setInputFiles([
      { name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(16 * 1024 * 1024, 0xff) },
      { name: 'shirt.jpg', mimeType: 'image/jpeg', buffer: readFileSync(fixture('rotated-gps.jpg')) },
    ]);
    await expect(page.getByText('الصورة أكبر من ١٥ ميجا. اختار صورة أصغر.')).toBeVisible();
    await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
  });
});

// ── Suggestions from the photos (P6, Task 8) ──
// The e2e worker runs each job against the stub (e2e/ai-stub.ts): 1.5 s, then a fixed suggestion,
// or bad_output for ai-dark.jpg. These upload as the owner: the editor's 60 uploads per 10 minutes
// go to the P5 specs.

/** What the stub suggests (e2e/ai-stub.ts). */
const S = {
  nameAr: 'قميص تجربة مقترح',
  descriptionAr: 'قميص بياقة كلاسيك وكم طويل.',
  colourAr: 'سماوي',
  nameEn: 'Suggested test shirt',
  descriptionEn: 'A shirt with a classic collar and long sleeves.',
  colourEn: 'Sky blue',
};
const PREPARING = 'بنجهّزلك الاسم والوصف…';
const PREPARING_2 = 'ممكن ياخد دقيقة. كمّل عادي، والاقتراحات هتظهر في الخطوة الجاية وإنت تراجعها.';
const BANNER = 'الحقول اللي عليها اقتراح اتملت من الصور. راجعها وعدّل اللي مش مظبوط.';
const FAILED = 'الاقتراحات ماشتغلتش المرة دي';
const FAILED_2 = 'مفيش مشكلة: الصور اتحفظت، واملا البيانات بإيدك عادي. أو جرّب الاقتراحات تاني.';
const ENGLISH_LATER = 'الترجمة الإنجليزي هتتعمل لما الاقتراحات ترجع تشتغل، أو اكتبها بإيدك من "الترجمة".';
/** The worker may be busy with photos from the specs beside this one. */
const AI_WAIT = { timeout: E2E_AI_WAIT_MS };

// By role: the accessible name leaves out the tag ("اقتراح" is the description), while
// getByLabel reads the label's raw text, tag included.
const name = (page: Page) => page.getByRole('textbox', { name: 'اسم المنتج', exact: true });
const description = (page: Page) => page.getByRole('textbox', { name: 'الوصف', exact: true });
const type = (page: Page) => page.getByRole('combobox', { name: 'النوع', exact: true });
const colourName = (page: Page) => page.getByRole('textbox', { name: 'اللون', exact: true });
const material = (page: Page) => page.getByRole('textbox', { name: 'الخامة', exact: true });
const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const english = (page: Page) => page.locator('details').filter({ has: page.locator('summary') });
const englishField = (page: Page, label: 'Name' | 'Description' | 'Colour') =>
  page.getByRole('textbox', { name: label, exact: true });
/** A suggested field's crimson edge (add.module.css `.suggested`, hashed by the CSS modules). */
const SUGGESTED = /(^|[\s_])suggested(\s|$)/;

/** English the AI wrote: the section open, titled as on the board, with "ترجمة تلقائية". */
async function expectEnglishShown(page: Page) {
  await expect(english(page)).toHaveAttribute('open', '');
  const summary = english(page).locator('summary');
  await expect(summary).toContainText('النسخة الإنجليزي');
  await expect(summary).toContainText('ترجمة تلقائية');
  await expect(summary).not.toContainText('(اختياري)');
}

/** Photos picked on step 1; resolves the upload ids once every one is stored. */
async function pickPhotos(page: Page, files: string[]): Promise<string[]> {
  const ids: string[] = [];
  const stored = new Promise<void>((resolve) => {
    const hear = async (r: import('@playwright/test').Response) => {
      if (!r.url().endsWith('/admin/api/uploads') || r.request().method() !== 'POST') return;
      ids.push(((await r.json()) as { id: string }).id);
      if (ids.length === files.length) {
        page.off('response', hear);
        resolve();
      }
    };
    page.on('response', hear);
  });
  await page.getByLabel('اختار صور من الموبايل').setInputFiles(files.map(fixture));
  await stored;
  return ids;
}

/** The photos' stored keys: a job keeps the keys (a save deletes the uploads rows). */
const keysOf = (ids: string[]) =>
  withDb(async (db) =>
    (await db.select({ key: uploads.publicKey }).from(uploads).where(inArray(uploads.id, ids))).map(
      (r) => r.key,
    ),
  );

/** Suggestion jobs made from any of these photos. */
const jobsFor = (keys: string[]) =>
  withDb(async (db) => {
    const rows = await db.select({ subject: aiJobs.subject }).from(aiJobs).where(eq(aiJobs.kind, 'SUGGEST'));
    return rows.filter((r) => r.subject.kind === 'SUGGEST' && r.subject.keys.some((k) => keys.includes(k)))
      .length;
  });

/** The photo keys each suggestion job touching these keys was made from, in job order. */
const jobKeysFor = (keys: string[]) =>
  withDb(async (db) => {
    const rows = await db
      .select({ subject: aiJobs.subject })
      .from(aiJobs)
      .where(eq(aiJobs.kind, 'SUGGEST'))
      .orderBy(aiJobs.createdAt);
    return rows.flatMap((r) =>
      r.subject.kind === 'SUGGEST' && r.subject.keys.some((k) => keys.includes(k)) ? [r.subject.keys] : [],
    );
  });

/** Until release(), the phone hears every job as still RUNNING (the job itself goes on). */
async function holdAnswers(page: Page): Promise<() => Promise<void>> {
  const pattern = '**/admin/api/ai/jobs/*';
  await page.route(pattern, (route) => route.fulfill({ json: { status: 'RUNNING' } }));
  return () => page.unroute(pattern);
}

const toStep2 = async (page: Page) => {
  await page.getByRole('link', { name: 'التالي' }).click();
  await expect(page.getByText('خطوة ٢ من ٢: البيانات والمقاسات')).toBeVisible();
};

test.describe('suggestions from the photos', () => {
  // Some tests wait on two jobs: 180 s covers two AI_WAITs and the rest.
  test.describe.configure({ timeout: 180_000 });
  test.beforeEach(async ({ page }) => {
    await loginAs(page, 'owner');
    await page.goto('/admin/products/new');
  });

  // Few uploads per test: the owner has 60 per 10 minutes for this spec and the AI specs after it.
  test('one photo starts nothing until "التالي"; then suggestions fill the empty fields, tagged اقتراح', async ({
    page,
  }) => {
    const keys = await keysOf(await pickPhotos(page, ['rotated-gps.jpg']));
    await page.waitForTimeout(3_000); // the old start came as soon as the upload settled
    expect(await jobsFor(keys)).toBe(0);
    await expect(status(page, PREPARING)).toHaveCount(0);
    await toStep2(page); // one photo: "التالي" starts the job (2026-12-06)
    await expect(name(page)).toHaveValue(S.nameAr, AI_WAIT);
    await expect(status(page, BANNER)).toBeVisible();
    expect(await jobKeysFor(keys)).toEqual([keys]);

    await expect(description(page)).toHaveValue(S.descriptionAr);
    await expect(type(page)).toHaveValue('shirt');
    await expect(colourName(page)).toHaveValue(S.colourAr);
    // The material is the person's: never suggested, though the stub sends one, as an old service
    // would (e2e/ai-stub.ts).
    await expect(material(page)).toHaveValue('');
    await expect(material(page)).toHaveAccessibleDescription('');
    await expect(page.locator('label', { hasText: 'الخامة' }).getByText('اقتراح')).toHaveCount(0);
    const occasions = page.getByRole('group', { name: 'يناسب أنهي مناسبة؟' });
    await expect(occasions.getByRole('button', { name: 'الشغل' })).toHaveAttribute('aria-pressed', 'true');
    for (const field of [name(page), description(page), type(page), colourName(page), occasions]) {
      await expect(field).toHaveAccessibleDescription('اقتراح');
    }
    // The type brings its sizes, as when it is picked by hand.
    await expect(page.getByText(/فالنظام أرقام والـ range ٣٦–٥٤ اتملى لوحده/)).toBeVisible();
    // Nothing is suggested for the price.
    const price = page.getByRole('textbox', { name: 'السعر (ج.م)' });
    await expect(price).toHaveValue('');
    await expect(price).toHaveAccessibleDescription('');

    // A ready colour's name picks its circle, as typing it does.
    await expect(page.getByRole('radio', { name: S.colourAr })).toBeChecked();
    // The English it wrote is open to read, without a tap.
    await expectEnglishShown(page);
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(S.nameEn);
    await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(
      S.descriptionEn,
    );
    await expect(page.getByRole('textbox', { name: 'Material', exact: true })).toHaveValue('');
    await expect(page.getByRole('textbox', { name: 'Colour', exact: true })).toHaveValue(S.colourEn);

    // Typing in a field takes its tag away; the others keep theirs.
    await name(page).fill('قميص تجربة متعدّل');
    await expect(name(page)).toHaveAccessibleDescription('');
    await expect(description(page)).toHaveAccessibleDescription('اقتراح');
  });

  test('three photos taken one at a time start the job once, with all three, without "التالي"; more photos start nothing', async ({
    page,
  }) => {
    const keys: string[] = [];
    for (const [n, file] of ['rotated-gps.jpg', 'transparent.png', 'rotated-gps.jpg'].entries()) {
      keys.push(...(await keysOf(await pickPhotos(page, [file]))));
      await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(n + 1);
      if (n < 2) {
        await page.waitForTimeout(2_000);
        expect(await jobsFor(keys)).toBe(0);
      }
    }
    // On the photos step while it works: "كمّل عادي" — the suggestions show on the next step.
    await expect(status(page, PREPARING)).toContainText(PREPARING_2);
    await expect.poll(() => jobsFor(keys)).toBe(1);
    const [job] = await jobKeysFor(keys);
    expect([...job!].sort()).toEqual([...keys].sort());
    // A 4th photo restarts nothing; nor do reordering and deleting.
    keys.push(...(await keysOf(await pickPhotos(page, ['transparent.png']))));
    await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(4);
    await page.getByRole('button', { name: 'خليها الغلاف' }).last().click();
    await page.getByRole('button', { name: 'امسح الصورة' }).last().click();
    await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(3);
    await toStep2(page);
    await expect(name(page)).toHaveValue(S.nameAr, AI_WAIT);
    await page.waitForTimeout(3_000); // more than a poll: anything started late would be in by now
    expect(await jobsFor(keys)).toBe(1);
  });

  // One upload for what were two tests (a typed name, a typed description): the owner's budget.
  test('step 2 says بنجهّزلك… while it works; a name and a description typed meanwhile are kept', async ({
    page,
  }) => {
    const release = await holdAnswers(page);
    await pickPhotos(page, ['rotated-gps.jpg']);
    await toStep2(page);
    // The approved title only: its second line ("…في الخطوة الجاية") is wrong on step 2.
    await expect(status(page, PREPARING)).toBeVisible();
    await expect(page.getByText(PREPARING_2)).toHaveCount(0);
    await name(page).fill('قميص تجربة اسمي');
    await description(page).fill('وصف تجربة كتبته بإيدي');
    await release();
    await expect(colourName(page)).toHaveValue(S.colourAr, AI_WAIT); // the suggestion is in
    await expect(status(page, PREPARING)).toHaveCount(0);
    await expect(status(page, BANNER)).toBeVisible();
    await expect(colourName(page)).toHaveAccessibleDescription('اقتراح');
    await expect(type(page)).toHaveAccessibleDescription('اقتراح');
    await expect(name(page)).toHaveValue('قميص تجربة اسمي');
    await expect(name(page)).toHaveAccessibleDescription('');
    await expect(description(page)).toHaveValue('وصف تجربة كتبته بإيدي');
    await expect(description(page)).toHaveAccessibleDescription('');
    // The AI's English translates its own Arabic, not the person's: beside typed Arabic it stays
    // empty, unmarked, for "ترجم تاني من العربي" (final review 2, Important 2).
    for (const label of ['Name', 'Description'] as const) {
      await expect(englishField(page, label)).toHaveValue('');
      await expect(englishField(page, label)).not.toHaveClass(SUGGESTED);
    }
    // The colour's pair came from the suggestion, so its English did too.
    await expect(englishField(page, 'Colour')).toHaveValue(S.colourEn);
    await expect(englishField(page, 'Colour')).toHaveClass(SUGGESTED);
  });

  test('a suggestion that arrives after انشر never changes the published product', async ({ page }) => {
    const release = await holdAnswers(page);
    const keys = await keysOf(await pickPhotos(page, ['rotated-gps.jpg']));
    await toStep2(page);
    const typedIn = { nameAr: 'جينز تجربة بعد النشر', descriptionAr: 'وصف تجربة كتبته قبل الاقتراح.' };
    await name(page).fill(typedIn.nameAr);
    await description(page).fill(typedIn.descriptionAr);
    await type(page).selectOption({ label: 'جينز' });
    await page.getByRole('radio', { name: 'كحلي' }).check();
    await page.getByRole('button', { name: 'كاجوال' }).click();
    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible({ timeout: 15_000 });
    const code = new URL(page.url()).searchParams.get('published')!;
    // The suggestion is ready in the job by now; the phone hears it only after the release.
    await expect
      .poll(
        () =>
          withDb(async (db) =>
            (await db.select({ status: aiJobs.status, subject: aiJobs.subject }).from(aiJobs)).filter(
              (r) => r.subject.kind === 'SUGGEST' && r.subject.keys.some((k) => keys.includes(k)),
            ),
          ).then((rows) => rows.map((r) => r.status)),
        AI_WAIT,
      )
      .toEqual(['DONE']);
    await release();
    await page.waitForTimeout(5_000); // two polls and more: time for anything late to land

    const [row] = await withDb((db) =>
      db
        .select({
          nameAr: products.nameAr,
          nameEn: products.nameEn,
          descriptionAr: products.descriptionAr,
          descriptionEn: products.descriptionEn,
          materialAr: products.materialAr,
          occasions: products.occasions,
          type: productTypes.key,
          colourAr: variants.colorNameAr,
        })
        .from(products)
        .innerJoin(productTypes, eq(productTypes.id, products.typeId))
        .innerJoin(variants, eq(variants.productId, products.id))
        .where(eq(products.code, code)),
    );
    expect(row).toMatchObject({ ...typedIn, occasions: ['CASUAL'], type: 'jeans', colourAr: 'كحلي' });
    expect(row!.nameEn ?? '').toBe('');
    expect(row!.descriptionEn ?? '').toBe('');
    expect(row!.materialAr ?? '').toBe('');

    const site = await page.context().newPage();
    await site.goto(`/p/${code}`);
    await expect(site.getByRole('heading', { level: 1 })).toHaveText(typedIn.nameAr);
    await expect(site.getByText(typedIn.descriptionAr)).toBeVisible();
    for (const ai of [S.nameAr, S.descriptionAr, S.colourAr]) await expect(site.getByText(ai)).toHaveCount(0);
    await site.goto('/collection');
    const card = site.locator(`a[href$="/p/${code}"]`).first();
    await expect(card).toContainText(typedIn.nameAr);
    await expect(card).not.toContainText(S.nameAr);
  });

  test('a failed suggestion shows the failed state and the product still publishes by hand', async ({
    page,
  }) => {
    await pickPhotos(page, ['ai-dark.jpg']);
    await toStep2(page);
    const failed = status(page, FAILED);
    await expect(failed).toBeVisible(AI_WAIT);
    await expect(failed).toContainText(FAILED_2);
    await expect(failed.getByRole('button', { name: 'جرّب تاني' })).toBeVisible();
    await expect(page.getByText(ENGLISH_LATER)).toBeVisible();
    // No English from the AI: P5's folded "النسخة الإنجليزي (اختياري)", no tag.
    await expect(english(page)).not.toHaveAttribute('open', '');
    await expect(english(page).locator('summary')).toHaveText('النسخة الإنجليزي (اختياري)');
    await expect(name(page)).toHaveValue('');
    await expect(name(page)).toHaveAccessibleDescription('');
    expect(await smallTargets(page, TOUCH_ADMIN_MIN)).toEqual([]);

    await name(page).fill('قميص تجربة بإيدي');
    await type(page).selectOption({ label: 'قميص' });
    await page.getByRole('radio', { name: 'كحلي' }).check();
    await page.getByRole('button', { name: 'الشغل' }).click();
    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible({ timeout: 15_000 });
    const code = new URL(page.url()).searchParams.get('published')!;
    const site = await page.context().newPage();
    await site.goto(`/p/${code}`);
    await expect(site.getByRole('heading', { level: 1 })).toHaveText('قميص تجربة بإيدي');
  });

  test('جرّب تاني starts one new job, however many taps', async ({ page }) => {
    const keys = await keysOf(await pickPhotos(page, ['ai-dark.jpg']));
    await toStep2(page);
    const failed = status(page, FAILED);
    await expect(failed).toBeVisible(AI_WAIT);
    expect(await jobsFor(keys)).toBe(1);

    let posts = 0;
    page.on('request', (r) => {
      if (r.method() === 'POST' && 'next-action' in r.headers()) posts += 1;
    });
    // Three taps in one go, faster than the screen can redraw between them.
    await failed.getByRole('button', { name: 'جرّب تاني' }).evaluate((b: HTMLButtonElement) => {
      b.click();
      b.click();
      b.click();
    });
    await expect(failed).toBeHidden();
    await expect(failed).toBeVisible(AI_WAIT); // the dark photo fails again
    expect(posts).toBe(1);
    expect(await jobsFor(keys)).toBe(2);
  });

  test('a reload mid-wait keeps waiting and then fills', async ({ page }) => {
    const release = await holdAnswers(page);
    const keys = await keysOf(await pickPhotos(page, ['rotated-gps.jpg']));
    page.on('dialog', (d) => void d.accept()); // "leave?" before the reload
    const polled = () => page.waitForRequest((r) => r.url().includes('/admin/api/ai/jobs/'));
    const first = polled();
    await toStep2(page); // one photo: "التالي" starts the job
    await first;
    await page.reload();
    await expect(page.getByText('رجّعنا اللي كنت كاتبه.')).toBeVisible();
    await polled(); // the same job, polled again
    await expect(name(page)).toHaveValue('');
    await release();
    await expect(name(page)).toHaveValue(S.nameAr, AI_WAIT);
    await expect(name(page)).toHaveAccessibleDescription('اقتراح');
    expect(await jobsFor(keys)).toBe(1);
    // Reloaded once filled: the tags and the open English section come back.
    await page.reload();
    await expect(page.getByText('رجّعنا اللي كنت كاتبه.')).toBeVisible();
    await expect(name(page)).toHaveAccessibleDescription('اقتراح');
    await expectEnglishShown(page);
  });

  test('nothing is published until انشر على الموقع', async ({ page }) => {
    const since = new Date(Date.now() - 1_000);
    const named = () =>
      withDb(
        async (db) =>
          (
            await db
              .select({ code: products.code })
              .from(products)
              .where(and(eq(products.nameAr, S.nameAr), gte(products.createdAt, since)))
          ).length,
      );
    const site = await page.context().newPage();
    const cards = () => site.getByRole('link', { name: new RegExp(S.nameAr) });
    await site.goto('/collection');
    const before = await cards().count();

    await pickPhotos(page, ['rotated-gps.jpg']);
    await toStep2(page);
    await expect(name(page)).toHaveValue(S.nameAr, AI_WAIT);
    await page.waitForTimeout(2_500); // a poll more: nothing else happens on its own
    expect(await named()).toBe(0);
    await site.goto('/collection');
    await expect(cards()).toHaveCount(before);

    // A ready colour: the suggestion picked its circle, so nothing else is needed to publish.
    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible({ timeout: 15_000 });
    const code = new URL(page.url()).searchParams.get('published')!;
    expect(await named()).toBe(1);
    await site.goto('/collection');
    await expect(site.locator(`a[href$="/p/${code}"]`).first()).toBeVisible();
    await site.goto(`/p/${code}`);
    await expect(site.getByRole('heading', { level: 1 })).toHaveText(S.nameAr);
  });

  /** A hidden product of this spec's own (no photos, so no job of its own), to add a colour to. */
  async function hiddenProduct(page: Page, nameAr: string) {
    await page.goto('/admin/products/new?step=2');
    await name(page).fill(nameAr);
    await type(page).selectOption({ label: 'قميص' });
    await page.getByRole('radio', { name: 'كحلي' }).check();
    await page.getByRole('button', { name: 'الشغل' }).click();
    await page.getByRole('button', { name: 'احفظه مخفي' }).click();
    await expect(page.getByText('اتحفظ ✓')).toBeVisible();
    return new URL(page.url()).searchParams.get('saved')!;
  }
  /** The stub's suggestion, with its colour names swapped as the poll brings it to the screen. */
  async function suggestingColour(page: Page, colorNameAr: string, colorNameEn: string) {
    await page.route('**/admin/api/ai/jobs/*', async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { status: string; result?: Record<string, unknown> };
      if (body.status === 'DONE' && body.result) body.result = { ...body.result, colorNameAr, colorNameEn };
      await route.fulfill({ response: res, json: body });
    });
  }
  const savedColour = (code: string, ar: string) =>
    withDb((db) =>
      db
        .select({ ar: variants.colorNameAr, en: variants.colorNameEn, hex: variants.colorHex })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(and(eq(products.code, code), eq(variants.colorNameAr, ar))),
    );

  test('the add-colour screen suggests only the colour name; a ready colour brings its own English', async ({
    page,
  }) => {
    const code = await hiddenProduct(page, 'قميص تجربة لون مقترح');
    // The suggestion's English is not the ready colour's: the ready colour's fixed English wins.
    await suggestingColour(page, S.colourAr, 'Baby blue');
    await page.goto(`/admin/products/${code}/colours/new`);
    const sizes = page.getByRole('group', { name: /المتوفر من اللون ده/ }).getByRole('button');
    const pressed = () => sizes.evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-pressed')));
    const sizesBefore = await pressed();
    await page.getByLabel('صوّر كمان').setInputFiles(fixture('rotated-gps.jpg'));
    const colour = page.getByRole('textbox', { name: 'اسم اللون', exact: true });
    await expect(colour).toHaveValue(S.colourAr, AI_WAIT);
    await expect(colour).toHaveAccessibleDescription('اقتراح');
    // The name and a ready colour's circle: the sizes as they were, no other line.
    await expect(page.getByRole('radio', { name: S.colourAr })).toBeChecked();
    expect(await pressed()).toEqual(sizesBefore);
    await expect(page.getByText(BANNER)).toHaveCount(0);
    await page.getByRole('button', { name: 'ضيف اللون' }).click();
    await expect(page.getByText('اتحفظ ✓')).toBeVisible();
    expect(await savedColour(code, S.colourAr)).toEqual([{ ar: S.colourAr, en: S.colourEn, hex: '#BFD4EA' }]);
  });

  test('a custom colour suggested on the add-colour screen saves no English name', async ({ page }) => {
    const code = await hiddenProduct(page, 'قميص تجربة لون مقترح خاص');
    const custom = 'لبني فاتح غامق';
    await suggestingColour(page, custom, 'Deep light blue');
    await page.goto(`/admin/products/${code}/colours/new`);
    await page.getByLabel('صوّر كمان').setInputFiles(fixture('rotated-gps.jpg'));
    const colour = page.getByRole('textbox', { name: 'اسم اللون', exact: true });
    await expect(colour).toHaveValue(custom, AI_WAIT);
    await expect(colour).toHaveAccessibleDescription('اقتراح');
    // Not a ready colour: no circle is picked. The person picks one with "لون تاني".
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    await page.getByLabel('لون تاني').fill('#7a9cc6');
    await page.getByRole('button', { name: 'ضيف اللون' }).click();
    await expect(page.getByText('اتحفظ ✓')).toBeVisible();
    const saved = await savedColour(code, custom);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ ar: custom, hex: '#7A9CC6' });
    expect(saved[0]!.en ?? '').toBe(''); // left for ترجم الناقص on the edit screen
  });

  test('a typed name on the add-colour screen loses the tag and keeps its text', async ({ page }) => {
    await page.goto('/admin');
    const edit = await page.getByRole('link', { name: 'تعديل' }).first().getAttribute('href');
    await page.goto(`${edit}/colours/new`);
    await page.getByLabel('صوّر كمان').setInputFiles(fixture('rotated-gps.jpg'));
    const colour = page.getByRole('textbox', { name: 'اسم اللون', exact: true });
    await expect(colour).toHaveValue(S.colourAr, AI_WAIT);
    await colour.fill('بيج');
    await expect(colour).toHaveAccessibleDescription('');
    await expect(page.getByRole('radio', { name: 'بيج' })).toBeChecked();
  });

  test('a tapped جرّب تاني with the session gone goes to the login screen', async ({ page, context }) => {
    await pickPhotos(page, ['ai-dark.jpg']);
    await toStep2(page);
    const failed = status(page, FAILED);
    await expect(failed).toBeVisible(AI_WAIT);
    // The session ends (logged out elsewhere); the cookie is still there, so the action answers login.
    await context.addCookies([{ name: 'nl_session', value: 'ended', domain: 'localhost', path: '/admin' }]);
    await failed.getByRole('button', { name: 'جرّب تاني' }).click();
    await expect(page).toHaveURL(/\/admin\/login$/);
  });
});
