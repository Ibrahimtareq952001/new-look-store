import type { AiTranslation, SuggestibleForm } from '@newlook/core/ai';
import type { Review } from './suggestions';
import {
  applyTranslation,
  asTranslation,
  translateInto,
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
