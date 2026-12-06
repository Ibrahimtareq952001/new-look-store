/**
 * Translation to English on request (P6, Task 10): "ترجم الناقص" and "ترجم تاني من العربي" on the
 * edit screen, and "ترجم تاني من العربي" on the add form. The e2e worker runs each job against the
 * stub (e2e/ai-stub.ts): fixed English, or bad_output for an Arabic name with "بتفشل" in it.
 * Nothing is saved until a person presses a save button. These run as the owner: the editor's
 * 60 uploads per 10 minutes go to the P5 specs.
 */
import { test, expect, type Page } from '@playwright/test';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { aiJobs, products, users, variants } from '@newlook/db';
import { E2E_AI_WAIT_MS } from './ai-env';
import { withDb } from './db';
import { E2E_USER } from './global-setup';
import { aiOff, loginAs, saveAndWait, smallTargets, TOUCH_ADMIN_MIN } from './helpers';

const fixture = (name: string) => new URL(`../src/lib/admin/fixtures/${name}`, import.meta.url).pathname;

/** What the stub translates to (e2e/ai-stub.ts). */
const T = {
  nameEn: 'Translated test shirt',
  descriptionEn: 'A translated description.',
  materialEn: 'Cotton',
  colourEn: 'Translated colour',
};
/** The suggestions' failed block (StateAIFailed), which a failed translation must not borrow. */
const FAILED = 'الاقتراحات ماشتغلتش المرة دي';
const FAILED_2 = 'مفيش مشكلة: الصور اتحفظت، واملا البيانات بإيدك عادي. أو جرّب الاقتراحات تاني.';
/** A failed translation's own line (approved 2026-12-06). */
const TRANSLATION_FAILED = 'الترجمة ماشتغلتش المرة دي. اكتبها بإيدك، أو جرّب تاني.';
const AGAIN_HELP = 'مش لازم تعدّل حاجة هنا. لو العربي اتغيّر، دوس "ترجم تاني".';
/** The worker may be busy with photos from the specs beside this one. */
const AI_WAIT = { timeout: E2E_AI_WAIT_MS };
const JOBS = '**/admin/api/ai/jobs/*';

// Some tests wait on two jobs: 180 s covers two AI_WAITs and the rest.
test.describe.configure({ timeout: 180_000 });

type English = {
  nameEn: string | null;
  descriptionEn: string | null;
  materialEn: string | null;
  colours: (string | null)[];
  status: 'COMPLETE' | 'MISSING' | 'STALE';
};

/** The product's English as stored, and its translation status. */
const englishOf = (code: string) =>
  withDb(async (db): Promise<English> => {
    const [p] = await db.select().from(products).where(eq(products.code, code));
    const vs = await db
      .select({ nameEn: variants.colorNameEn })
      .from(variants)
      .where(and(eq(variants.productId, p!.id), isNull(variants.deletedAt)))
      .orderBy(asc(variants.position), asc(variants.id));
    return {
      nameEn: p!.nameEn,
      descriptionEn: p!.descriptionEn,
      materialEn: p!.materialEn,
      colours: vs.map((v) => v.nameEn),
      status: p!.translationStatus,
    };
  });

/** Set the product's English and status straight in the database (STALE has no writer in P6). */
const setEnglish = (code: string, e: English) =>
  withDb(async (db) => {
    const [p] = await db
      .update(products)
      .set({
        nameEn: e.nameEn,
        descriptionEn: e.descriptionEn,
        materialEn: e.materialEn,
        translationStatus: e.status,
      })
      .where(eq(products.code, code))
      .returning({ id: products.id });
    await db
      .update(variants)
      .set({ colorNameEn: e.colours[0] ?? null })
      .where(eq(variants.productId, p!.id));
  });

/** The Arabic of the owner's latest translation job. */
const lastTranslateSubject = () =>
  withDb(async (db) => {
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.username, E2E_USER.username));
    const [job] = await db
      .select({ subject: aiJobs.subject })
      .from(aiJobs)
      .where(and(eq(aiJobs.kind, 'TRANSLATE'), eq(aiJobs.createdBy, u!.id)))
      .orderBy(desc(aiJobs.createdAt))
      .limit(1);
    return job?.subject ?? null;
  });

/** The status of the owner's latest translation job for this Arabic name. */
const jobStatusOf = (nameAr: string) =>
  withDb(async (db) => {
    const rows = await db
      .select({ status: aiJobs.status, subject: aiJobs.subject })
      .from(aiJobs)
      .where(eq(aiJobs.kind, 'TRANSLATE'))
      .orderBy(desc(aiJobs.createdAt))
      .limit(20);
    const row = rows.find((r) => r.subject.kind === 'TRANSLATE' && r.subject.nameAr === nameAr);
    return row?.status ?? null;
  });

/** A product with one photo, a description and a material, added by hand and published. */
async function publish(page: Page, nameAr: string): Promise<string> {
  await aiOff(page); // filled by hand: a suggestion landing halfway is admin-add's to test
  await page.goto('/admin/products/new');
  await page.getByLabel('اختار صور من الموبايل').setInputFiles([fixture('rotated-gps.jpg')]);
  await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
  await page.getByRole('link', { name: 'التالي' }).click();
  await page.getByRole('textbox', { name: 'اسم المنتج', exact: true }).fill(nameAr);
  await page.getByRole('textbox', { name: 'الوصف', exact: true }).fill('قميص بياقة كلاسيك.');
  await page.getByRole('textbox', { name: 'الخامة', exact: true }).fill('قطن');
  await page.getByLabel('النوع').selectOption({ label: 'قميص' });
  await page.getByRole('radio', { name: 'كحلي' }).check();
  await page.getByRole('button', { name: 'الشغل' }).click();
  await page.getByRole('button', { name: 'انشر على الموقع' }).click();
  await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible({ timeout: 15_000 });
  await page.unroute(JOBS); // the AI is on again for the screen under test
  return new URL(page.url()).searchParams.get('published')!;
}

/** The edit screen's English fields, by their labels (the tag is each one's description). */
const en = (page: Page) => ({
  name: page.getByRole('textbox', { name: 'الاسم بالإنجليزي', exact: true }),
  description: page.getByRole('textbox', { name: 'الوصف بالإنجليزي', exact: true }),
  material: page.getByRole('textbox', { name: 'الخامة بالإنجليزي', exact: true }),
  colour: page.getByRole('textbox', { name: /^اسم اللون بالإنجليزي/ }),
});
const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

test.beforeEach(async ({ page }) => {
  await loginAs(page, 'owner');
});

test('ترجم الناقص fills only the empty fields', async ({ page }) => {
  const code = await publish(page, 'قميص تجربة ترجم الناقص');
  const before: English = {
    nameEn: 'My own shirt',
    descriptionEn: null,
    materialEn: null,
    colours: [null],
    status: 'MISSING',
  };
  await setEnglish(code, before);
  await page.goto(`/admin/products/${code}`);
  await expect(page.getByText('الترجمة الإنجليزي ناقصة')).toBeVisible();
  const f = en(page);
  await f.material.fill('Linen'); // typed by the person before asking: theirs

  await page.getByRole('button', { name: 'ترجم الناقص' }).click();
  await expect(f.description).toHaveValue(T.descriptionEn, AI_WAIT);
  await expect(f.description).toHaveAccessibleDescription('اقتراح');
  await expect(f.colour).toHaveValue(T.colourEn);
  await expect(f.colour).toHaveAccessibleDescription('اقتراح');
  await expect(f.name).toHaveValue('My own shirt');
  await expect(f.name).toHaveAccessibleDescription('');
  await expect(f.material).toHaveValue('Linen');
  await expect(f.material).toHaveAccessibleDescription('');
  expect(await englishOf(code)).toEqual(before); // nothing saved yet
  expect(await smallTargets(page, TOUCH_ADMIN_MIN)).toEqual([]);

  await page.getByRole('button', { name: 'احفظ الترجمة' }).click();
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  expect(await englishOf(code)).toEqual({
    nameEn: 'My own shirt',
    descriptionEn: T.descriptionEn,
    materialEn: 'Linen',
    colours: [T.colourEn],
    status: 'COMPLETE',
  });
});

test('ترجم الناقص translates a material the person typed', async ({ page }) => {
  const code = await publish(page, 'قميص تجربة ترجم خامة'); // typed الخامة: قطن
  await setEnglish(code, {
    nameEn: 'My own shirt',
    descriptionEn: 'My description.',
    materialEn: null,
    colours: ['My blue'],
    status: 'MISSING',
  });
  await page.goto(`/admin/products/${code}`);
  const f = en(page);
  await expect(f.material).toHaveValue('');
  await page.getByRole('button', { name: 'ترجم الناقص' }).click();
  await expect(f.material).toHaveValue(T.materialEn, AI_WAIT);
  await expect(f.material).toHaveAccessibleDescription('اقتراح');
  await expect(f.name).toHaveValue('My own shirt');
});

test('ترجم تاني replaces the English and the product leaves STALE after احفظ', async ({ page }) => {
  const nameAr = 'قميص تجربة ترجم تاني';
  const code = await publish(page, nameAr);
  const stale: English = {
    nameEn: 'Old shirt',
    descriptionEn: 'Old description.',
    materialEn: 'Old cotton',
    colours: ['Old blue'],
    status: 'STALE',
  };
  await setEnglish(code, stale);
  await page.goto(`/admin/products/${code}`);
  await expect(page.getByText(AGAIN_HELP)).toBeVisible();
  const f = en(page);
  await expect(f.name).toHaveValue('Old shirt');

  await page.getByRole('button', { name: 'ترجم تاني من العربي' }).click();
  await expect(f.name).toHaveValue(T.nameEn, AI_WAIT);
  await expect(f.description).toHaveValue(T.descriptionEn);
  await expect(f.material).toHaveValue(T.materialEn);
  for (const field of [f.name, f.description, f.material]) {
    await expect(field).toHaveAccessibleDescription('ترجمة تلقائية');
  }
  // كحلي is a ready colour, its circle picked: its English name is not replaced.
  await expect(f.colour).toHaveValue('Old blue');
  await expect(f.colour).toHaveAccessibleDescription('');
  // The saved product's Arabic was translated, every colour with it.
  expect(await lastTranslateSubject()).toEqual({
    kind: 'TRANSLATE',
    nameAr,
    descriptionAr: 'قميص بياقة كلاسيك.',
    materialAr: 'قطن',
    colorNamesAr: ['كحلي'],
  });
  expect(await englishOf(code)).toEqual(stale); // nothing saved yet
  expect(await smallTargets(page, TOUCH_ADMIN_MIN)).toEqual([]);

  await saveAndWait(page, () => page.getByRole('button', { name: 'احفظ التعديلات' }).click());
  await expect(page.getByText('اتحفظ ✓')).toBeVisible();
  expect(await englishOf(code)).toEqual({
    nameEn: T.nameEn,
    descriptionEn: T.descriptionEn,
    materialEn: T.materialEn,
    colours: ['Old blue'],
    status: 'COMPLETE',
  });
});

test('a failed translation changes nothing', async ({ page }) => {
  const nameAr = 'قميص تجربة ترجمته بتفشل';
  const code = await publish(page, nameAr);
  const before: English = {
    nameEn: null,
    descriptionEn: null,
    materialEn: null,
    colours: ['Navy'],
    status: 'MISSING',
  };
  await setEnglish(code, before);
  await page.goto(`/admin/products/${code}`);
  const f = en(page);

  await page.getByRole('button', { name: 'ترجم الناقص' }).click();
  const failed = status(page, TRANSLATION_FAILED);
  await expect(failed).toBeVisible(AI_WAIT);
  await expect(failed).toHaveText(new RegExp(`^\\s*${TRANSLATION_FAILED}\\s*جرّب تاني\\s*$`));
  await expect(page.getByText(FAILED)).toHaveCount(0);
  await expect(page.getByText(FAILED_2)).toHaveCount(0);
  await expect(failed.getByRole('button', { name: 'جرّب تاني' })).toBeVisible();
  await expect(f.name).toHaveValue('');
  await expect(f.name).toHaveAccessibleDescription('ناقصة');
  await expect(f.description).toHaveValue('');
  await expect(f.material).toHaveValue('');
  await expect(f.colour).toHaveValue('Navy');
  expect(await englishOf(code)).toEqual(before);
  expect(await smallTargets(page, TOUCH_ADMIN_MIN)).toEqual([]);

  // P5 holds: /en shows the product with its Arabic name.
  const site = await page.context().newPage();
  await site.goto(`/en/p/${code}`);
  await expect(site.getByRole('heading', { level: 1 })).toHaveText(nameAr);
});

test.describe('the add form', () => {
  /** What the stub suggests (e2e/ai-stub.ts): سماوي is a ready colour, its circle picked. */
  const S = { nameAr: 'قميص تجربة مقترح', nameEn: 'Suggested test shirt', colourEn: 'Sky blue' };
  const english = (page: Page) => page.locator('details').filter({ has: page.locator('summary') });

  /** Until release(), the phone hears every job as still RUNNING (the job itself goes on). */
  async function holdAnswers(page: Page): Promise<() => Promise<void>> {
    await page.route(JOBS, (route) => route.fulfill({ json: { status: 'RUNNING' } }));
    return () => page.unroute(JOBS);
  }

  test('ترجم تاني من العربي translates the Arabic as typed, and only انشر saves it', async ({ page }) => {
    await page.goto('/admin/products/new');
    await page.getByLabel('اختار صور من الموبايل').setInputFiles([fixture('rotated-gps.jpg')]);
    await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
    await page.getByRole('link', { name: 'التالي' }).click();
    const name = page.getByRole('textbox', { name: 'اسم المنتج', exact: true });
    await expect(name).toHaveValue(S.nameAr, AI_WAIT);
    const section = english(page);
    const nameEn = section.getByRole('textbox', { name: 'Name', exact: true });
    const descriptionEn = section.getByRole('textbox', { name: 'Description', exact: true });
    const colourEn = section.getByRole('textbox', { name: 'Colour', exact: true });
    await expect(nameEn).toHaveValue(S.nameEn);
    await expect(colourEn).toHaveValue(S.colourEn);
    await expect(section.getByText(AGAIN_HELP)).toBeVisible();

    const nameAr = 'قميص تجربة مترجم من العربي';
    await name.fill(nameAr);
    // The material is never suggested: the person types it, and the translation covers it.
    await page.getByRole('textbox', { name: 'الخامة', exact: true }).fill('قطن');
    const release = await holdAnswers(page);
    await section.getByRole('button', { name: 'ترجم تاني من العربي' }).click();
    // Typed while the translation is on its way: the person's, and the result leaves it.
    const typed = 'Typed while it translates';
    await descriptionEn.fill(typed);
    await release();
    await expect(nameEn).toHaveValue(T.nameEn, AI_WAIT);
    await expect(descriptionEn).toHaveValue(typed);
    await expect(section.getByRole('textbox', { name: 'Material', exact: true })).toHaveValue(T.materialEn);
    // A ready colour's English name is fixed: its name is not sent, and nothing replaces it.
    await expect(colourEn).toHaveValue(S.colourEn);
    await expect(section).toHaveAttribute('open', '');
    await expect(section.locator('summary')).toContainText('ترجمة تلقائية');
    expect(await lastTranslateSubject()).toMatchObject({
      kind: 'TRANSLATE',
      nameAr,
      materialAr: 'قطن',
      colorNamesAr: [],
    });
    const saved = () =>
      withDb(async (db) =>
        db.select({ code: products.code }).from(products).where(eq(products.nameAr, nameAr)),
      );
    expect(await saved()).toEqual([]);
    expect(await smallTargets(page, TOUCH_ADMIN_MIN)).toEqual([]);

    await page.getByRole('button', { name: 'انشر على الموقع' }).click();
    await expect(page.getByText('اتنشر على الموقع ✓')).toBeVisible({ timeout: 15_000 });
    const [row] = await saved();
    expect(await englishOf(row!.code)).toEqual({
      nameEn: T.nameEn,
      descriptionEn: typed,
      materialEn: T.materialEn,
      colours: [S.colourEn],
      status: 'COMPLETE',
    });
  });

  test('a failed suggestion and a failed translation show one failed block, not two', async ({ page }) => {
    await page.goto('/admin/products/new');
    await page.getByLabel('اختار صور من الموبايل').setInputFiles([fixture('ai-dark.jpg')]);
    await expect(page.getByRole('img', { name: /صورة/ })).toHaveCount(1);
    await page.getByRole('link', { name: 'التالي' }).click();
    const failed = status(page, FAILED);
    await expect(failed).toHaveCount(1, AI_WAIT); // the suggestion failed (the dark photo)
    const nameAr = 'قميص تجربة ترجمته بتفشل في الإضافة';
    await page.getByRole('textbox', { name: 'اسم المنتج', exact: true }).fill(nameAr);
    const section = english(page);
    await section.locator('summary').click();
    const again = section.getByRole('button', { name: 'ترجم تاني من العربي' });
    await again.click();
    // The translation fails too (the stub's "بتفشل"): the button is back once the job is over.
    await expect.poll(() => jobStatusOf(nameAr), AI_WAIT).toBe('FAILED');
    await expect(again).toBeEnabled();
    await expect(failed).toHaveCount(1);
    await expect(page.getByText(FAILED_2)).toHaveCount(1);
    await expect(page.getByText(TRANSLATION_FAILED)).toHaveCount(0); // the suggestions' block is the one
  });
});
