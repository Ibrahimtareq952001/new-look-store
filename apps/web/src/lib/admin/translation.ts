/**
 * Translation to English on request (P6, Task 10), without React: what a translation may fill,
 * and how each field it wrote is tagged. "ترجم تاني من العربي" replaces the English fields;
 * "ترجم الناقص" fills only the empty ones the person has not touched. Nothing here saves: the
 * person reviews, then presses "احفظ" or "احفظ الترجمة".
 */
import type { AiTranslation, FormField, SuggestibleForm } from '@newlook/core/ai';
import type { Review } from './suggestions';

/** "ترجم تاني من العربي" (again: tagged "ترجمة تلقائية") or "ترجم الناقص" (missing: tagged "اقتراح"). */
export type TranslateMode = 'again' | 'missing';

/** An English field on a screen; a colour's by the colour's id. */
export type EnglishKey = 'nameEn' | 'descriptionEn' | 'materialEn' | `colour:${string}`;

/** The English fields as typed; each colour's English name by the colour's id. */
export type EnglishFields = {
  nameEn: string;
  descriptionEn: string;
  materialEn: string;
  colours: Record<string, string>;
};

export type ArabicText = { nameAr: string; descriptionAr: string; materialAr: string };
/** The Arabic as on screen (the add form, or an edit screen whose Arabic was changed). */
export type TranslationDraft = ArabicText & { colorNamesAr: string[] };
/** What startTranslationAction translates: a saved product's Arabic, or a draft's. */
export type TranslationSource = { productId: string } | { draft: TranslationDraft };

const isText = (v: unknown) => v === null || typeof v === 'string';
const blank = (v: string | null | undefined) => v == null || v.trim() === '';

/** A job's result as stored (the bare AiTranslation), or null when it is anything else. */
export function asTranslation(x: unknown): AiTranslation | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const t = x as Record<string, unknown>;
  if (!isText(t.nameEn) || !isText(t.descriptionEn) || !isText(t.materialEn)) return null;
  if (!Array.isArray(t.colorNamesEn) || !t.colorNamesEn.every(isText)) return null;
  return x as AiTranslation;
}

/**
 * A translation into the English fields. `again` replaces each field the translation has, typed
 * or not (the person asked for it); `missing` fills only an empty field nobody touched. What the
 * translation left empty is never cleared. `colourIds` are the colours whose Arabic names were
 * sent, in that order: the n-th English name is theirs. A colour no longer on the screen is
 * skipped. Never changes `en`.
 */
export function applyTranslation(
  en: EnglishFields,
  t: AiTranslation,
  mode: TranslateMode,
  touched: readonly EnglishKey[],
  colourIds: readonly string[],
): { english: EnglishFields; filled: EnglishKey[] } {
  const english: EnglishFields = { ...en, colours: { ...en.colours } };
  const filled: EnglishKey[] = [];
  const may = (key: EnglishKey, now: string, v: string | null | undefined): v is string =>
    !blank(v) && (mode === 'again' || (blank(now) && !touched.includes(key)));

  for (const k of ['nameEn', 'descriptionEn', 'materialEn'] as const) {
    const v = t[k];
    if (may(k, en[k], v)) {
      english[k] = v;
      filled.push(k);
    }
  }
  colourIds.forEach((id, i) => {
    const now = en.colours[id];
    const v = t.colorNamesEn[i];
    if (now !== undefined && may(`colour:${id}`, now, v)) {
      english.colours[id] = v;
      filled.push(`colour:${id}`);
    }
  });
  return { english, filled };
}

/** The edit screen's English: each field a translation wrote is tagged with how it came. */
export type EnglishReview = {
  english: EnglishFields;
  tags: Partial<Record<EnglishKey, TranslateMode>>;
  touched: EnglishKey[];
};

/** A translation into the edit screen. A replaced field is the translation's again, not the person's. */
export function translateInto(
  r: EnglishReview,
  t: AiTranslation,
  mode: TranslateMode,
  colourIds: readonly string[],
): EnglishReview {
  const { english, filled } = applyTranslation(r.english, t, mode, r.touched, colourIds);
  const tags = { ...r.tags };
  for (const k of filled) tags[k] = mode;
  return { english, tags, touched: r.touched.filter((k) => !filled.includes(k)) };
}

/** A change by the person: the field loses its tag and is theirs from now on. */
export function typedEnglish(r: EnglishReview, key: EnglishKey, value: string): EnglishReview {
  const english = { ...r.english, colours: { ...r.english.colours } };
  if (key.startsWith('colour:')) {
    const id = key.slice('colour:'.length);
    if (english.colours[id] === value) return r;
    english.colours[id] = value;
  } else {
    const k = key as Exclude<EnglishKey, `colour:${string}`>;
    if (english[k] === value) return r;
    english[k] = value;
  }
  const tags = { ...r.tags };
  delete tags[key];
  return { english, tags, touched: r.touched.includes(key) ? r.touched : [...r.touched, key] };
}

/** The add form's English fields as FormFields; its one colour goes by this id. */
const FORM_COLOUR = 'new';
const FORM_FIELD: Record<string, FormField> = {
  nameEn: 'nameEn',
  descriptionEn: 'descriptionEn',
  materialEn: 'materialEn',
  [`colour:${FORM_COLOUR}`]: 'colorNameEn',
};

/**
 * "ترجم تاني من العربي" on the add form: the English fields replaced, the colour's name too,
 * and each one it wrote tagged (the section then shows "ترجمة تلقائية").
 */
export function withTranslation<F extends SuggestibleForm>(r: Review<F>, t: AiTranslation): Review<F> {
  const f = r.fields;
  const en = {
    nameEn: f.nameEn,
    descriptionEn: f.descriptionEn,
    materialEn: f.materialEn,
    colours: { [FORM_COLOUR]: f.colour.nameEn },
  };
  const { english, filled } = applyTranslation(en, t, 'again', [], [FORM_COLOUR]);
  const wrote = filled.map((k) => FORM_FIELD[k]!);
  return {
    fields: {
      ...f,
      nameEn: english.nameEn,
      descriptionEn: english.descriptionEn,
      materialEn: english.materialEn,
      colour: { ...f.colour, nameEn: english.colours[FORM_COLOUR]! },
    },
    suggested: [...new Set([...r.suggested, ...wrote])],
    touched: r.touched.filter((k) => !wrote.includes(k)),
  };
}

/**
 * What the edit screen asks to translate: the saved product while the Arabic on screen is as
 * saved, or the Arabic as on screen once the person changed it (and did not save yet).
 */
export function translationSource(
  productId: string,
  saved: ArabicText,
  screen: ArabicText,
  colorNamesAr: string[],
): TranslationSource {
  const same = (['nameAr', 'descriptionAr', 'materialAr'] as const).every((k) => saved[k] === screen[k]);
  return same ? { productId } : { draft: { ...screen, colorNamesAr } };
}
