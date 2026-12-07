/**
 * Translation to English on request (P6, Task 10), without React: what a translation may fill,
 * and how each field it wrote is tagged. "ترجم تاني من العربي" replaces the English fields;
 * "ترجم الناقص" fills only the empty ones the person has not touched. Nothing here saves: the
 * person reviews, then presses "احفظ" or "احفظ الترجمة".
 */
import type { StaleField } from '@newlook/core/admin';
import type { AiTranslation, FormField, SuggestibleForm } from '@newlook/core/ai';
import { copy } from './copy';
import { isReadyColour } from './colour';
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
 * A translation into the English fields. `again` replaces each field the translation has, as it
 * was at the tap, typed or not (the person asked for it); `missing` fills only an empty field
 * nobody touched. Either way a field the person changed after the tap (its value is no longer
 * the one in `atTap`) is theirs and is left alone. What the translation left empty is never
 * cleared. `colourIds` are the colours whose Arabic names were sent, in that order: the n-th
 * English name is theirs. A colour no longer on the screen is skipped. Never changes `en`.
 */
export function applyTranslation(
  en: EnglishFields,
  t: AiTranslation,
  mode: TranslateMode,
  touched: readonly EnglishKey[],
  colourIds: readonly (string | null)[],
  atTap: EnglishFields = en,
): { english: EnglishFields; filled: EnglishKey[] } {
  const english: EnglishFields = { ...en, colours: { ...en.colours } };
  const filled: EnglishKey[] = [];
  const may = (
    key: EnglishKey,
    now: string,
    then: string | undefined,
    v: string | null | undefined,
  ): v is string => !blank(v) && now === then && (mode === 'again' || (blank(now) && !touched.includes(key)));

  for (const k of ['nameEn', 'descriptionEn', 'materialEn'] as const) {
    const v = t[k];
    if (may(k, en[k], atTap[k], v)) {
      english[k] = v;
      filled.push(k);
    }
  }
  colourIds.forEach((id, i) => {
    if (id === null) return; // sent, but not to be written (colourTargets)
    const now = en.colours[id];
    const v = t.colorNamesEn[i];
    if (now !== undefined && may(`colour:${id}`, now, atTap.colours[id], v)) {
      english.colours[id] = v;
      filled.push(`colour:${id}`);
    }
  });
  return { english, filled };
}

/**
 * The edit screen's colours, in the order their Arabic names are sent, as applyTranslation's
 * `colourIds`. "ترجم تاني" never replaces a ready colour's English name (a preset with its circle
 * chosen; controller ruling, Task 10 round 1): that one is null, so its place in the answer is
 * kept and nothing is written to it. "ترجم الناقص" fills it only while it is empty, as any other.
 */
export function colourTargets(
  colours: readonly { id: string; nameAr: string; hex: string }[],
  mode: TranslateMode,
): (string | null)[] {
  return colours.map((c) => (mode === 'again' && isReadyColour(c) ? null : c.id));
}

/** The edit screen's English: each field a translation wrote is tagged with how it came. */
export type EnglishReview = {
  english: EnglishFields;
  tags: Partial<Record<EnglishKey, TranslateMode>>;
  touched: EnglishKey[];
};

/**
 * A translation into the edit screen, against the English as it was at the tap (`atTap`). A
 * replaced field is the translation's again, not the person's.
 */
export function translateInto(
  r: EnglishReview,
  t: AiTranslation,
  mode: TranslateMode,
  colourIds: readonly (string | null)[],
  atTap: EnglishFields = r.english,
): EnglishReview {
  const { english, filled } = applyTranslation(r.english, t, mode, r.touched, colourIds, atTap);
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

/** The add form's English fields, as applyTranslation reads them (its one colour by FORM_COLOUR). */
export function formEnglish(f: SuggestibleForm): EnglishFields {
  return {
    nameEn: f.nameEn,
    descriptionEn: f.descriptionEn,
    materialEn: f.materialEn,
    colours: { [FORM_COLOUR]: f.colour.nameEn },
  };
}

/**
 * What "ترجم تاني من العربي" on the add form sends: the Arabic as typed now. The colour's name
 * goes only when it has one and is not a ready colour with its circle chosen: that one's English
 * name is fixed (controller ruling, Task 10 round 1).
 */
export function translationDraft(f: SuggestibleForm): TranslationDraft {
  const colour = f.colour.nameAr.trim();
  return {
    nameAr: f.nameAr,
    descriptionAr: f.descriptionAr,
    materialAr: f.materialAr,
    colorNamesAr: colour && !isReadyColour(f.colour) ? [colour] : [],
  };
}

/**
 * "ترجم تاني من العربي" on the add form: the English fields as they were at the tap (`atTap`,
 * formEnglish then) replaced, the colour's name too unless it is a ready colour's, and each one
 * it wrote tagged (the section then shows "ترجمة تلقائية"). A field changed after the tap stays.
 */
export function withTranslation<F extends SuggestibleForm>(
  r: Review<F>,
  t: AiTranslation,
  atTap: EnglishFields = formEnglish(r.fields),
): Review<F> {
  const f = r.fields;
  const colourIds = isReadyColour(f.colour) ? [] : [FORM_COLOUR];
  const { english, filled } = applyTranslation(formEnglish(f), t, 'again', [], colourIds, atTap);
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

/** The English fields older than their Arabic (NLK-101): the product's, then each stale colour's. */
export function staleKeys(p: {
  staleFields: readonly StaleField[];
  colours: readonly { id: string; stale: boolean }[];
}): EnglishKey[] {
  return [...p.staleFields, ...p.colours.filter((c) => c.stale).map((c) => `colour:${c.id}` as const)];
}

/**
 * "الترجمة لسه صح" may vouch for the screen (NLK-101): something is stale, and every stale field,
 * the colours' names included, shows its saved English (englishTag "stale": not typed over, not
 * written by a translation) beside its saved Arabic (not changed on screen and not saved).
 */
export function confirmable(s: {
  stale: readonly EnglishKey[];
  review: EnglishReview;
  saved: Partial<Record<EnglishKey, string>>;
  arabic: { shown: ArabicText; saved: ArabicText };
}): boolean {
  const arabicKey = { nameEn: 'nameAr', descriptionEn: 'descriptionAr', materialEn: 'materialAr' } as const;
  const shown = (key: EnglishKey) =>
    key.startsWith('colour:')
      ? (s.review.english.colours[key.slice('colour:'.length)] ?? '')
      : s.review.english[key as StaleField];
  return (
    s.stale.length > 0 &&
    s.stale.every((key) => {
      const ar = key.startsWith('colour:') ? null : arabicKey[key as StaleField];
      if (ar && s.arabic.shown[ar] !== s.arabic.saved[ar]) return false;
      const tag = englishTag({
        tag: s.review.tags[key],
        needed: true,
        value: shown(key),
        saved: s.saved[key] ?? '',
        stale: true,
        reviewed: false,
      });
      return tag === 'stale';
    })
  );
}

/**
 * An English field's tag on the edit screen: how a translation wrote it (its mode), else "ناقصة"
 * (empty) while it is empty and needed, else, while it shows the saved English, "قديمة" (stale)
 * when that is older than its Arabic, or "راجعته" (reviewed) after "الترجمة لسه صح".
 */
export function englishTag(f: {
  tag?: TranslateMode;
  needed: boolean;
  value: string;
  saved: string;
  stale: boolean;
  reviewed: boolean;
}): TranslateMode | 'empty' | 'stale' | 'reviewed' | null {
  if (f.tag) return f.tag;
  if (f.value.trim() === '') return f.needed ? 'empty' : null;
  if (f.value !== f.saved) return null;
  if (f.stale) return 'stale';
  return f.reviewed ? 'reviewed' : null;
}

/**
 * What a refused edit says. "الترجمة لسه صح" from a screen the database no longer matches
 * (`changed`) tells the person to refresh, so the page must not reload by itself and wipe it.
 */
export function editFailure(reason: 'error' | 'limit' | 'last' | 'changed'): {
  message: string;
  reload: boolean;
} {
  return {
    message: reason === 'changed' ? copy.toast.translationChanged : copy.toast.offline,
    reload: false,
  };
}
