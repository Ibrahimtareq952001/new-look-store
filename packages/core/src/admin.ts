/**
 * Admin input rules (P5): what the family types, read the way they mean it.
 * Pure functions only; the database writes live in packages/db/src/admin.ts.
 */
import { normalizeArabic, OCCASIONS, type Occasion } from './catalog';
import type { OpeningHours } from './shop';
import { asciiDigits, cleanSize, expandRange, InvalidRangeError, UnknownSizeError } from './sizes';

const MAX_PRICE = 999_999;

/**
 * A whole price in pounds. Empty is `null` ("اسأل عن السعر"). Accepts Arabic digits, thousands
 * separators in groups of three, spaces and a trailing "ج.م".
 */
export function parsePrice(input: string): number | null | 'invalid' {
  const s = asciiDigits(input)
    .replace(/ج\.?\s*م\.?|جنيه/g, '')
    .replace(/\s+/g, '');
  if (s === '') return null;
  if (!/^\d+$/.test(s) && !/^\d{1,3}([,٬]\d{3})+$/.test(s)) return 'invalid';
  const n = Number(s.replace(/[,٬]/g, ''));
  return n >= 1 && n <= MAX_PRICE ? n : 'invalid';
}

/** An Egyptian mobile in any common form → "20" + 10 digits, for wa.me links. */
export function normalizeWhatsapp(input: string): string | null {
  const s = asciiDigits(input).replace(/[\s\-().‎‏]/g, '');
  const m = /^(?:\+20|0020|20)?0?(1[0125]\d{8})$/.exec(s);
  return m ? `20${m[1]}` : null;
}

const MAX_SIZES = 40;

/** A new size system's values, typed as a list: "28, 29 ،30". */
export function parseSizeList(input: string): string[] | 'invalid' {
  const parts = input.split(/[,،\s]+/).filter((p) => p !== '');
  if (parts.length === 0 || parts.length > MAX_SIZES) return 'invalid';
  const sizes = parts.map(cleanSize);
  if (sizes.some((s) => s === '') || new Set(sizes).size !== sizes.length) return 'invalid';
  return sizes;
}

export type SizeState = { size: string; available: boolean };

/**
 * A colour's sizes after its product's range changes: `wanted` order, a kept size keeps its
 * state, a new size starts closed (so the site never shows a size nobody checked).
 */
export function reconcileSizes(current: readonly SizeState[], wanted: readonly string[]): SizeState[] {
  const state = new Map(current.map((s) => [s.size, s.available]));
  return wanted.map((size) => ({ size, available: state.get(size) ?? false }));
}

export type ColourPreset = { key: string; nameAr: string; nameEn: string; hex: string };

/** The ready colours under "اسم اللون" (plan Choice 2). The demo colours use the same values. */
export const COLOUR_PRESETS: readonly ColourPreset[] = [
  { key: 'white', nameAr: 'أبيض', nameEn: 'White', hex: '#F4F2EC' },
  { key: 'off-white', nameAr: 'أوف وايت', nameEn: 'Off-white', hex: '#EAE3D2' },
  { key: 'beige', nameAr: 'بيج', nameEn: 'Beige', hex: '#D9C9A8' },
  { key: 'khaki', nameAr: 'كاكي', nameEn: 'Khaki', hex: '#A8936A' },
  { key: 'camel', nameAr: 'جملي', nameEn: 'Camel', hex: '#B07D48' },
  { key: 'brown', nameAr: 'بني', nameEn: 'Brown', hex: '#5C4033' },
  { key: 'sky-blue', nameAr: 'سماوي', nameEn: 'Sky blue', hex: '#BFD4EA' },
  { key: 'blue', nameAr: 'أزرق', nameEn: 'Blue', hex: '#2F5D8A' },
  { key: 'dark-blue', nameAr: 'أزرق غامق', nameEn: 'Dark blue', hex: '#22324F' },
  { key: 'navy', nameAr: 'كحلي', nameEn: 'Navy', hex: '#1F2A44' },
  { key: 'light-grey', nameAr: 'رمادي فاتح', nameEn: 'Light grey', hex: '#B9B7B2' },
  { key: 'grey', nameAr: 'رمادي', nameEn: 'Grey', hex: '#8A8D91' },
  { key: 'charcoal', nameAr: 'رمادي فحمي', nameEn: 'Charcoal', hex: '#3A3A3C' },
  { key: 'black', nameAr: 'أسود', nameEn: 'Black', hex: '#1C1C1C' },
  { key: 'burgundy', nameAr: 'نبيتي', nameEn: 'Burgundy', hex: '#6B1E2E' },
  { key: 'olive', nameAr: 'زيتي', nameEn: 'Olive', hex: '#556B2F' },
];

/** The preset a typed colour name means ("كحلى" → كحلي), or null. */
export function presetForName(nameAr: string): ColourPreset | null {
  const key = normalizeArabic(nameAr);
  if (key === '') return null;
  return COLOUR_PRESETS.find((c) => normalizeArabic(c.nameAr) === key) ?? null;
}

/** Keys of the `error.*` copy (docs/plans/2026-12-04-p5-admin.md, New copy). */
export type ErrorKey = 'name' | 'type' | 'occasion' | 'colour' | 'photo' | 'size' | 'price' | 'range';

export type ProductField =
  'nameAr' | 'typeKey' | 'occasions' | 'colour' | 'photos' | 'sizes' | 'price' | 'range';

/** The form as typed: raw strings and arrays. */
export type ProductFormInput = {
  nameAr: string;
  descriptionAr: string;
  materialAr: string;
  nameEn: string;
  descriptionEn: string;
  materialEn: string;
  typeKey: string;
  occasions: string[];
  colour: { nameAr: string; nameEn: string; hex: string };
  uploadIds: string[];
  system: { key: string; values: string[] };
  rangeFrom: string;
  rangeTo: string;
  /** Sizes marked available for the first colour. */
  available: string[];
  price: string;
  isNew: boolean;
};

/** A checked form, ready to write. */
export type ProductDraft = {
  nameAr: string;
  descriptionAr: string | null;
  materialAr: string | null;
  nameEn: string | null;
  descriptionEn: string | null;
  materialEn: string | null;
  typeKey: string;
  occasions: Occasion[];
  colour: { nameAr: string; nameEn: string | null; hex: string };
  uploadIds: string[];
  systemKey: string;
  rangeFrom: string;
  rangeTo: string;
  /** Every size of the range, in order, with the first colour's state. */
  sizes: SizeState[];
  price: number | null;
  isNew: boolean;
};

export type ProductFormResult =
  { ok: true; value: ProductDraft } | { ok: false; errors: Partial<Record<ProductField, ErrorKey>> };

const optional = (s: string): string | null => (s.trim() === '' ? null : s.trim());
const HEX = /^#[0-9A-F]{6}$/i;
const OCCASION_KEYS = new Set<string>(OCCASIONS.map((o) => o.key));

function rangeOf(system: ProductFormInput['system'], from: string, to: string): string[] | null {
  // expandRange reads only the key and the values; the kind doesn't matter here.
  const def = { key: system.key, kind: 'numbers' as const, values: system.values };
  try {
    return expandRange(def, from, to);
  } catch (e) {
    if (e instanceof InvalidRangeError || e instanceof UnknownSizeError) return null;
    throw e;
  }
}

/**
 * "انشر" needs the name, the type, an occasion, the colour, a photo and an available size.
 * "احفظه مخفي" needs only the name, the type and the colour (plan Choice 3).
 */
export function validateProductForm(input: ProductFormInput, mode: 'publish' | 'hidden'): ProductFormResult {
  const errors: Partial<Record<ProductField, ErrorKey>> = {};
  const nameAr = input.nameAr.trim();
  const typeKey = input.typeKey.trim();
  const colourName = input.colour.nameAr.trim();
  const hex = input.colour.hex.trim().toUpperCase();
  const occasions = [...new Set(input.occasions)].filter((o): o is Occasion => OCCASION_KEYS.has(o));
  const price = parsePrice(input.price);
  const rangeFrom = cleanSize(input.rangeFrom);
  const rangeTo = cleanSize(input.rangeTo);
  const range = rangeOf(input.system, rangeFrom, rangeTo);
  const available = new Set(input.available.map(cleanSize));
  const sizes = (range ?? []).map((size) => ({ size, available: available.has(size) }));

  if (nameAr === '') errors.nameAr = 'name';
  if (typeKey === '') errors.typeKey = 'type';
  if (colourName === '' || !HEX.test(hex)) errors.colour = 'colour';
  if (range === null) errors.range = 'range';
  if (price === 'invalid') errors.price = 'price';
  if (mode === 'publish') {
    if (occasions.length === 0) errors.occasions = 'occasion';
    if (input.uploadIds.length === 0) errors.photos = 'photo';
    if (range !== null && !sizes.some((s) => s.available)) errors.sizes = 'size';
  }
  if (Object.keys(errors).length > 0 || price === 'invalid' || range === null) return { ok: false, errors };

  return {
    ok: true,
    value: {
      nameAr,
      descriptionAr: optional(input.descriptionAr),
      materialAr: optional(input.materialAr),
      nameEn: optional(input.nameEn),
      descriptionEn: optional(input.descriptionEn),
      materialEn: optional(input.materialEn),
      typeKey,
      occasions,
      colour: { nameAr: colourName, nameEn: optional(input.colour.nameEn), hex },
      uploadIds: input.uploadIds,
      systemKey: input.system.key,
      rangeFrom,
      rangeTo,
      sizes,
      price,
      isNew: input.isNew,
    },
  };
}

/** The edit form as typed: the product's own fields, without a colour, photos or sizes. */
export type ProductEditInput = Omit<ProductFormInput, 'colour' | 'uploadIds' | 'available'> & {
  isVisible: boolean;
};

/** A checked edit form, ready for updateProduct. */
export type ProductEditDraft = Omit<ProductDraft, 'colour' | 'uploadIds' | 'sizes'> & { isVisible: boolean };

export type ProductEditResult =
  { ok: true; value: ProductEditDraft } | { ok: false; errors: Partial<Record<ProductField, ErrorKey>> };

/**
 * "احفظ التعديلات": the same rules as the add form for the fields it has. Colours, photos and
 * sizes are edited on their own, so only a product shown on the site needs an occasion.
 */
export function validateProductEdits(input: ProductEditInput): ProductEditResult {
  const checked = validateProductForm(
    { ...input, colour: { nameAr: '-', nameEn: '', hex: '#000000' }, uploadIds: [], available: [] },
    'hidden',
  );
  const errors = checked.ok ? {} : { ...checked.errors };
  const occasions = [...new Set(input.occasions)].filter((o) => OCCASION_KEYS.has(o));
  if (input.isVisible && occasions.length === 0) errors.occasions = 'occasion';
  if (!checked.ok || Object.keys(errors).length > 0) return { ok: false, errors };
  const v = checked.value;
  return {
    ok: true,
    value: {
      nameAr: v.nameAr,
      descriptionAr: v.descriptionAr,
      materialAr: v.materialAr,
      nameEn: v.nameEn,
      descriptionEn: v.descriptionEn,
      materialEn: v.materialEn,
      typeKey: v.typeKey,
      occasions: v.occasions,
      systemKey: v.systemKey,
      rangeFrom: v.rangeFrom,
      rangeTo: v.rangeTo,
      price: v.price,
      isNew: v.isNew,
      isVisible: input.isVisible,
    },
  };
}

type Text = string | null;
const filled = (s: Text): boolean => s !== null && s.trim() !== '';

/** The product's English texts that can grow older than their Arabic. */
export type StaleField = 'nameEn' | 'descriptionEn' | 'materialEn';

/**
 * The fingerprints of the Arabic as it is now (packages/db's arabicFingerprint): the product's
 * texts, and each colour's name in the order of the colours given beside them.
 */
export type ArabicFingerprints = {
  nameAr: Text;
  descriptionAr: Text;
  materialAr: Text;
  colours: readonly Text[];
};

/** A product's texts; the `*From` records (what each English was translated from) are optional. */
type ProductTexts = {
  nameEn: Text;
  nameEnFrom?: Text;
  descriptionAr: Text;
  descriptionEn: Text;
  descriptionEnFrom?: Text;
  materialAr: Text;
  materialEn: Text;
  materialEnFrom?: Text;
};
type ColourTexts = { colorNameEn: Text; colorNameEnFrom?: Text };

/** The product's English fields translated from Arabic that has changed since (isStale). */
export function staleFieldsOf(p: ProductTexts, now: ArabicFingerprints): StaleField[] {
  const out: StaleField[] = [];
  if (isStale(p.nameEn, p.nameEnFrom ?? null, now.nameAr)) out.push('nameEn');
  if (isStale(p.descriptionEn, p.descriptionEnFrom ?? null, now.descriptionAr)) out.push('descriptionEn');
  if (isStale(p.materialEn, p.materialEnFrom ?? null, now.materialAr)) out.push('materialEn');
  return out;
}

/**
 * COMPLETE when the English name, every colour's English name, and each set Arabic text's twin are
 * filled. MISSING when one is empty; else STALE when one is older than its Arabic, which needs the
 * fingerprints of the Arabic now (`now`). MISSING wins over STALE.
 */
export function translationStatusOf(
  p: ProductTexts,
  colours: readonly ColourTexts[],
  now?: ArabicFingerprints,
): 'COMPLETE' | 'MISSING' | 'STALE' {
  const complete =
    filled(p.nameEn) &&
    colours.every((c) => filled(c.colorNameEn)) &&
    (!filled(p.descriptionAr) || filled(p.descriptionEn)) &&
    (!filled(p.materialAr) || filled(p.materialEn));
  if (!complete) return 'MISSING';
  if (!now) return 'COMPLETE';
  const stale =
    staleFieldsOf(p, now).length > 0 ||
    colours.some((c, i) => isStale(c.colorNameEn, c.colorNameEnFrom ?? null, now.colours[i] ?? null));
  return stale ? 'STALE' : 'COMPLETE';
}

/**
 * The Arabic fingerprint to record beside an English text after a write: none when the English
 * is blank, the fresh one when the English changed, the old record when it did not.
 */
export function nextSource(prevEn: Text, prevFrom: Text, nextEn: Text, fingerprintNow: Text): string | null {
  if (!filled(nextEn)) return null;
  return nextEn !== prevEn ? fingerprintNow : prevFrom;
}

/** The English was translated from Arabic that has since changed. A null record is unknown, never stale. */
export function isStale(en: Text, from: Text, fingerprintNow: Text): boolean {
  return filled(en) && from !== null && from !== fingerprintNow;
}

/** A login name: lowercase latin letters, digits, ".", "_" or "-", 3 to 30 of them. */
export function normalizeUsername(input: string): string | null {
  const s = input.trim().toLowerCase();
  return /^[a-z0-9._-]{3,30}$/.test(s) ? s : null;
}

const MIN_PASSWORD = 10;

export function passwordProblem(pw: string): 'short' | null {
  return [...pw].length < MIN_PASSWORD ? 'short' : null;
}

// ── shop settings (Task 8) ──────────────────────────────────────────────────

/** The "بيفتح / بيقفل" choices: every half hour, "00:00" to "24:00". */
export const CLOCK_STEPS: readonly string[] = Array.from(
  { length: 49 },
  (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
);

export type ShopSettingsInput = {
  whatsapp: string;
  addressAr: string;
  addressEn: string;
  mapsUrl: string;
  open: string;
  close: string;
};

export type ShopSettingsField = 'whatsapp' | 'addressAr' | 'addressEn' | 'mapsUrl' | 'hours';

export type ShopSettingsValue = {
  /** Only when the owner saves: the number is theirs alone. */
  whatsappNumber?: string;
  addressAr: string;
  addressEn: string;
  mapsUrl: string | null;
  openingHours: OpeningHours;
};

export type ShopSettingsResult =
  { ok: true; value: ShopSettingsValue } | { ok: false; errors: Partial<Record<ShopSettingsField, true>> };

/** An https link with a host and no spaces (core has no URL class: it runs anywhere). */
function httpsUrl(input: string): string | null {
  return /^https:\/\/[^\s/?#@:]+\.[^\s/?#@:]+(?::\d+)?(?:[/?#]\S*)?$/i.test(input) ? input : null;
}

/** "بيانات المحل" before it is saved. An editor's form never carries the WhatsApp number. */
export function validateShopSettings(input: ShopSettingsInput, who: { owner: boolean }): ShopSettingsResult {
  const errors: Partial<Record<ShopSettingsField, true>> = {};
  const whatsappNumber = who.owner ? normalizeWhatsapp(input.whatsapp) : undefined;
  if (whatsappNumber === null) errors.whatsapp = true;
  const addressAr = input.addressAr.trim();
  const addressEn = input.addressEn.trim();
  if (addressAr === '') errors.addressAr = true;
  if (addressEn === '') errors.addressEn = true;
  const map = input.mapsUrl.trim();
  const mapsUrl = map === '' ? null : httpsUrl(map);
  if (map !== '' && mapsUrl === null) errors.mapsUrl = true;
  const { open, close } = input;
  if (!CLOCK_STEPS.includes(open) || open === '24:00' || !CLOCK_STEPS.includes(close) || open === close) {
    errors.hours = true;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      ...(whatsappNumber ? { whatsappNumber } : {}),
      addressAr,
      addressEn,
      mapsUrl,
      openingHours: { daily: { open, close } },
    },
  };
}
