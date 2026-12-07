import type { AiTranslation, SuggestibleForm } from '@newlook/core/ai';
import type { Review } from './suggestions';
import { copy } from './copy';
import {
  applyTranslation,
  asTranslation,
  colourTargets,
  confirmable,
  editFailure,
  englishTag,
  staleKeys,
  translateInto,
  formEnglish,
  translationDraft,
  translationSource,
  typedEnglish,
  withTranslation,
  type EnglishFields,
  type EnglishReview,
} from './translation';

const t: AiTranslation = {
  nameEn: 'Classic cotton shirt',
  descriptionEn: 'A classic cut.',
  materialEn: 'Cotton',
  colorNamesEn: ['White', 'Navy'],
};
const empty: EnglishFields = { nameEn: '', descriptionEn: '', materialEn: '', colours: { 0: '', 1: '' } };
/** The colours whose Arabic names were sent, in order. */
const ids = ['0', '1'];

describe('asTranslation: only a well-formed result is used', () => {
  test('a translation as the worker stores it', () => {
    expect(asTranslation(t)).toEqual(t);
    expect(asTranslation({ ...t, descriptionEn: null, colorNamesEn: [null, 'Navy'] })).not.toBeNull();
  });
  test('anything else is null', () => {
    for (const bad of [
      null,
      'x',
      [],
      { ...t, nameEn: 3 },
      { ...t, colorNamesEn: 'White' },
      { ...t, colorNamesEn: [1] },
      { nameEn: 'x', descriptionEn: null, materialEn: null }, // no colours
    ]) {
      expect(asTranslation(bad)).toBeNull();
    }
  });
});

describe('applyTranslation', () => {
  test('"ترجم الناقص" fills only the empty fields, each one listed', () => {
    const en = { nameEn: 'My shirt', descriptionEn: '', materialEn: '  ', colours: { 0: 'Ivory', 1: '' } };
    const r = applyTranslation(en, t, 'missing', [], ids);
    expect(r.english).toEqual({
      nameEn: 'My shirt',
      descriptionEn: 'A classic cut.',
      materialEn: 'Cotton',
      colours: { 0: 'Ivory', 1: 'Navy' },
    });
    expect(r.filled).toEqual(['descriptionEn', 'materialEn', 'colour:1']);
  });

  test('"ترجم الناقص" leaves a field the person emptied: it is theirs', () => {
    const r = applyTranslation(empty, t, 'missing', ['descriptionEn', 'colour:0'], ids);
    expect(r.english.descriptionEn).toBe('');
    expect(r.english.colours).toEqual({ 0: '', 1: 'Navy' });
    expect(r.filled).toEqual(['nameEn', 'materialEn', 'colour:1']);
  });

  test('"ترجم تاني" replaces every English field the translation has, typed or not', () => {
    const en = {
      nameEn: 'Old',
      descriptionEn: 'Old text',
      materialEn: 'Linen',
      colours: { 0: 'Ivory', 1: 'Blue' },
    };
    const r = applyTranslation(en, t, 'again', ['nameEn', 'colour:1'], ids);
    expect(r.english).toEqual({
      nameEn: 'Classic cotton shirt',
      descriptionEn: 'A classic cut.',
      materialEn: 'Cotton',
      colours: { 0: 'White', 1: 'Navy' },
    });
    expect(r.filled).toEqual(['nameEn', 'descriptionEn', 'materialEn', 'colour:0', 'colour:1']);
  });

  test('what the translation left empty is never cleared, in either mode', () => {
    const partial: AiTranslation = {
      nameEn: '  ',
      descriptionEn: null,
      materialEn: 'Wool',
      colorNamesEn: [null],
    };
    const en = {
      nameEn: 'Mine',
      descriptionEn: 'Mine too',
      materialEn: '',
      colours: { 0: 'Ivory', 1: 'Blue' },
    };
    for (const mode of ['again', 'missing'] as const) {
      const r = applyTranslation(en, partial, mode, [], ids);
      expect(r.english).toEqual({ ...en, materialEn: 'Wool' });
      expect(r.filled).toEqual(['materialEn']);
    }
  });

  test('each English colour name goes to the colour it was sent for; one no longer there is skipped', () => {
    const en = { ...empty, colours: { b: '', c: '' } }; // "a" was deleted while the job ran; "c" is new
    const r = applyTranslation(en, t, 'again', [], ['a', 'b']);
    expect(r.english.colours).toEqual({ b: 'Navy', c: '' });
    expect(r.filled).not.toContain('colour:a');
  });

  test('a field the person changed after the tap is theirs, in either mode (round 1)', () => {
    const atTap = { nameEn: 'Old', descriptionEn: '', materialEn: '', colours: { 0: 'Ivory', 1: '' } };
    // While the job ran: the name retyped, the description typed, colour 0 cleared.
    const now = { ...atTap, nameEn: 'Typed meanwhile', descriptionEn: 'Mine', colours: { 0: '', 1: '' } };
    const again = applyTranslation(now, t, 'again', [], ids, atTap);
    expect(again.english).toEqual({
      nameEn: 'Typed meanwhile',
      descriptionEn: 'Mine',
      materialEn: 'Cotton',
      colours: { 0: '', 1: 'Navy' },
    });
    expect(again.filled).toEqual(['materialEn', 'colour:1']);
    const missing = applyTranslation(now, t, 'missing', [], ids, atTap);
    expect(missing.filled).toEqual(['materialEn', 'colour:1']);
  });

  test('never changes what it was given', () => {
    const en = structuredClone(empty);
    applyTranslation(en, t, 'again', [], ids);
    expect(en).toEqual(empty);
  });
});

describe("translateInto and typedEnglish: the edit screen's English, tagged by how it came", () => {
  const start: EnglishReview = { english: empty, tags: {}, touched: [] };

  test('"ترجم الناقص" tags what it filled as a suggestion; "ترجم تاني" as an automatic translation', () => {
    const half = translateInto(
      { ...start, english: { ...empty, nameEn: 'Mine' } },
      { ...t, materialEn: null },
      'missing',
      ids,
    );
    expect(half.tags).toEqual({ descriptionEn: 'missing', 'colour:0': 'missing', 'colour:1': 'missing' });
    const again = translateInto(half, t, 'again', ids);
    expect(again.english.nameEn).toBe('Classic cotton shirt');
    expect(again.tags).toEqual({
      nameEn: 'again',
      descriptionEn: 'again',
      materialEn: 'again',
      'colour:0': 'again',
      'colour:1': 'again',
    });
  });

  test('a field the person types in loses its tag and is theirs: "ترجم الناقص" leaves it', () => {
    const filled = translateInto(start, t, 'missing', ids);
    const mine = typedEnglish(typedEnglish(filled, 'descriptionEn', ''), 'colour:1', 'Blue');
    expect(mine.tags.descriptionEn).toBeUndefined();
    expect(mine.tags['colour:1']).toBeUndefined();
    expect(mine.tags.nameEn).toBe('missing');
    expect(mine.touched).toEqual(['descriptionEn', 'colour:1']);
    const again = translateInto(mine, t, 'missing', ids);
    expect(again.english.descriptionEn).toBe('');
    expect(again.english.colours[1]).toBe('Blue');
  });

  test('"ترجم تاني" makes a typed field the translation\'s again', () => {
    const mine = typedEnglish(start, 'nameEn', 'Mine');
    const again = translateInto(mine, t, 'again', ids);
    expect(again.english.nameEn).toBe('Classic cotton shirt');
    expect(again.touched).toEqual([]);
  });

  test('"ترجم تاني": a field typed while the job ran keeps the typed text and no tag', () => {
    const atTap = { ...empty, nameEn: 'Old' };
    const r = typedEnglish({ ...start, english: atTap }, 'descriptionEn', 'Typed meanwhile');
    const again = translateInto(r, t, 'again', ids, atTap);
    expect(again.english.descriptionEn).toBe('Typed meanwhile');
    expect(again.tags.descriptionEn).toBeUndefined();
    expect(again.touched).toEqual(['descriptionEn']);
    expect(again.english.nameEn).toBe('Classic cotton shirt');
    expect(again.tags.nameEn).toBe('again');
  });

  test('typing the same value changes nothing', () => {
    const filled = translateInto(start, t, 'missing', ids);
    expect(typedEnglish(filled, 'nameEn', 'Classic cotton shirt')).toBe(filled);
  });
});

describe('withTranslation: "ترجم تاني من العربي" on the add form', () => {
  const blank: SuggestibleForm = {
    nameAr: '',
    descriptionAr: '',
    materialAr: '',
    nameEn: '',
    descriptionEn: '',
    materialEn: '',
    typeKey: '',
    occasions: [],
    colour: { nameAr: '', nameEn: '', hex: '' },
  };
  const review = (
    patch: Partial<SuggestibleForm>,
    r: Partial<Review<SuggestibleForm>> = {},
  ): Review<SuggestibleForm> => ({
    fields: { ...blank, ...patch },
    suggested: [],
    touched: [],
    ...r,
  });
  const one: AiTranslation = { ...t, colorNamesEn: ['Sky blue'] };

  test("replaces the English, the colour's too, and tags each field it wrote", () => {
    const r = withTranslation(
      review(
        { nameAr: 'قميص', nameEn: 'Typed', colour: { nameAr: 'سماوي', nameEn: 'Blue', hex: '#87CEEB' } },
        { suggested: ['nameAr'], touched: ['nameEn', 'colorNameEn', 'nameAr'] },
      ),
      one,
    );
    expect(r.fields).toMatchObject({
      nameAr: 'قميص',
      nameEn: 'Classic cotton shirt',
      descriptionEn: 'A classic cut.',
      materialEn: 'Cotton',
      colour: { nameAr: 'سماوي', nameEn: 'Sky blue', hex: '#87CEEB' },
    });
    expect([...r.suggested].sort()).toEqual(
      ['colorNameEn', 'descriptionEn', 'materialEn', 'nameAr', 'nameEn'].sort(),
    );
    expect(r.touched).toEqual(['nameAr']);
  });

  test('a field typed while the job ran keeps the typed text and is not tagged', () => {
    const before = review({ nameAr: 'قميص', nameEn: 'Old' });
    const atTap = formEnglish(before.fields);
    const meanwhile = { ...before, fields: { ...before.fields, descriptionEn: 'Typed meanwhile' } };
    const r = withTranslation(meanwhile, one, atTap);
    expect(r.fields.descriptionEn).toBe('Typed meanwhile');
    expect(r.suggested).not.toContain('descriptionEn');
    expect(r.fields.nameEn).toBe('Classic cotton shirt');
  });

  test('a ready colour with its circle chosen keeps its own English name', () => {
    const ready = { nameAr: 'سماوي', nameEn: 'Sky blue', hex: '#BFD4EA' };
    const r = withTranslation(review({ nameAr: 'قميص', colour: ready }), {
      ...one,
      colorNamesEn: ['Light blue'],
    });
    expect(r.fields.colour).toEqual(ready);
    expect(r.suggested).not.toContain('colorNameEn');
    expect(r.fields.nameEn).toBe('Classic cotton shirt');
  });

  test('keeps an English field the translation left empty', () => {
    const r = withTranslation(review({ descriptionEn: 'Mine' }), { ...one, descriptionEn: null });
    expect(r.fields.descriptionEn).toBe('Mine');
    expect(r.suggested).not.toContain('descriptionEn');
  });
});

describe('translationSource: what the edit screen asks to translate', () => {
  const saved = { nameAr: 'قميص', descriptionAr: 'وصف', materialAr: '' };
  test('the saved product while the Arabic on screen is as saved', () => {
    expect(translationSource('p1', saved, { ...saved }, ['أبيض'])).toEqual({ productId: 'p1' });
  });
  test("the Arabic on screen once the person changed it, with the colours' names", () => {
    const screen = { ...saved, nameAr: 'قميص كتان' };
    expect(translationSource('p1', saved, screen, ['أبيض', 'كحلي'])).toEqual({
      draft: { ...screen, colorNamesAr: ['أبيض', 'كحلي'] },
    });
  });
});

describe('translationDraft: what the add form sends', () => {
  const form = (colour: { nameAr: string; nameEn: string; hex: string }) => ({
    nameAr: 'قميص',
    descriptionAr: 'وصف',
    materialAr: '',
    nameEn: '',
    descriptionEn: '',
    materialEn: '',
    typeKey: '',
    occasions: [],
    colour,
  });
  test('the Arabic as typed, with a colour of its own', () => {
    expect(translationDraft(form({ nameAr: 'زيتي غامق', nameEn: '', hex: '#3B4A2F' }))).toEqual({
      nameAr: 'قميص',
      descriptionAr: 'وصف',
      materialAr: '',
      colorNamesAr: ['زيتي غامق'],
    });
  });
  test('no colour name for a ready colour with its circle chosen, or a colour without a name', () => {
    expect(
      translationDraft(form({ nameAr: 'سماوي', nameEn: 'Sky blue', hex: '#bfd4ea' })).colorNamesAr,
    ).toEqual([]);
    expect(translationDraft(form({ nameAr: ' ', nameEn: '', hex: '' })).colorNamesAr).toEqual([]);
  });
  test('a ready name on another circle is a colour of its own: it is sent', () => {
    expect(translationDraft(form({ nameAr: 'سماوي', nameEn: '', hex: '#123456' })).colorNamesAr).toEqual([
      'سماوي',
    ]);
  });
});

describe("colourTargets: the edit screen never replaces a ready colour's English name", () => {
  const navy = { id: 'v1', nameAr: 'كحلي', hex: '#1f2a44' };
  const own = { id: 'v2', nameAr: 'زيتي غامق', hex: '#3B4A2F' };
  const navyOtherCircle = { id: 'v3', nameAr: 'كحلي', hex: '#000080' };

  test('"ترجم تاني": a ready colour keeps its place in the answer and gets nothing', () => {
    const targets = colourTargets([navy, own, navyOtherCircle], 'again');
    expect(targets).toEqual([null, 'v2', 'v3']);
    const en = { ...empty, colours: { v1: 'Navy', v2: 'Olive', v3: 'Dark blue' } };
    const r = translateInto(
      { english: en, tags: {}, touched: [] },
      { ...t, colorNamesEn: ['Dark navy', 'Dark olive', 'Deep blue'] },
      'again',
      targets,
    );
    expect(r.english.colours).toEqual({ v1: 'Navy', v2: 'Dark olive', v3: 'Deep blue' });
    expect(r.tags['colour:v1']).toBeUndefined();
  });

  test('"ترجم الناقص" fills a ready colour\'s empty name, as any other', () => {
    expect(colourTargets([navy, own], 'missing')).toEqual(['v1', 'v2']);
  });
});

describe("the edit screen's field tags with a STALE translation (NLK-101)", () => {
  const field = { needed: true, value: 'Shirt', saved: 'Shirt', stale: false, reviewed: false };

  test('a field older than its Arabic is "قديمة" while it shows the saved English', () => {
    expect(englishTag({ ...field, stale: true })).toBe('stale');
    expect(englishTag({ ...field, stale: true, value: 'New shirt' })).toBeNull(); // being changed
  });

  test('a translation that wrote it, or an empty needed field, comes first', () => {
    expect(englishTag({ ...field, stale: true, tag: 'again' })).toBe('again');
    expect(englishTag({ ...field, stale: true, tag: 'missing' })).toBe('missing');
    expect(englishTag({ ...field, stale: true, value: '' })).toBe('empty');
    expect(englishTag({ ...field, needed: false, value: '' })).toBeNull();
  });

  test('after "الترجمة لسه صح" it is "راجعته", until it changes', () => {
    expect(englishTag({ ...field, reviewed: true })).toBe('reviewed');
    expect(englishTag({ ...field, reviewed: true, value: 'Other' })).toBeNull();
    expect(englishTag(field)).toBeNull();
  });

  test("staleKeys: the product's stale fields, then each stale colour by its id", () => {
    expect(
      staleKeys({
        staleFields: ['nameEn', 'materialEn'],
        colours: [
          { id: 'a', stale: false },
          { id: 'b', stale: true },
        ],
      }),
    ).toEqual(['nameEn', 'materialEn', 'colour:b']);
  });
});

describe('"الترجمة لسه صح" only while the screen shows the saved English (NLK-101)', () => {
  const saved = {
    nameEn: 'Old shirt',
    descriptionEn: 'Old description.',
    materialEn: '',
    colours: { c1: 'Old blue' },
  };
  const arabic = { nameAr: 'قميص', descriptionAr: 'وصف', materialAr: '' };
  const screen = (
    english = saved,
    tags: EnglishReview['tags'] = {},
    shownArabic = arabic,
  ): Parameters<typeof confirmable>[0] => ({
    stale: ['nameEn', 'colour:c1'],
    review: { english, tags, touched: [] },
    // The saved English by field, as the edit screen keeps it (a colour by its key).
    saved: {
      nameEn: saved.nameEn,
      descriptionEn: saved.descriptionEn,
      materialEn: saved.materialEn,
      'colour:c1': saved.colours.c1,
    },
    arabic: { shown: shownArabic, saved: arabic },
  });

  test('every stale field as saved: yes', () => {
    expect(confirmable(screen())).toBe(true);
  });

  test('a stale field typed over, or a stale colour typed over: no', () => {
    expect(confirmable(screen({ ...saved, nameEn: 'Typed shirt' }))).toBe(false);
    expect(confirmable(screen({ ...saved, colours: { c1: 'Navy' } }))).toBe(false);
  });

  test('written by a translation and not saved: no, even when its words are the same', () => {
    expect(confirmable(screen({ ...saved, nameEn: 'Translated test shirt' }, { nameEn: 'again' }))).toBe(
      false,
    );
    expect(confirmable(screen(saved, { nameEn: 'again' }))).toBe(false);
  });

  test('a field that is not stale may change; its Arabic on screen too', () => {
    expect(
      confirmable(screen({ ...saved, descriptionEn: 'New description.' }, { descriptionEn: 'again' })),
    ).toBe(true);
    expect(confirmable(screen(saved, {}, { ...arabic, descriptionAr: 'وصف تاني' }))).toBe(true);
  });

  test("a stale field's Arabic changed on screen and not saved: no", () => {
    expect(confirmable(screen(saved, {}, { ...arabic, nameAr: 'قميص تاني' }))).toBe(false);
  });

  test('nothing stale: no', () => {
    expect(confirmable({ ...screen(), stale: [] })).toBe(false);
  });
});

describe('what a refused edit says (NLK-101)', () => {
  test('"الترجمة لسه صح" from a screen the database no longer matches: refresh, and no reload', () => {
    expect(editFailure('changed')).toEqual({
      message: 'ماتحفظش. اعمل تحديث للصفحة وجرّب تاني.',
      reload: false,
    });
    expect(editFailure('changed').message).toBe(copy.toast.translationChanged);
    expect(editFailure('changed').message).not.toBe(copy.toast.offline);
  });

  test('every other refusal still says offline', () => {
    for (const reason of ['error', 'limit', 'last'] as const) {
      expect(editFailure(reason)).toEqual({ message: copy.toast.offline, reload: false });
    }
  });
});
