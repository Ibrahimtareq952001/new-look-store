/**
 * Size systems are data (they live in the database and can be edited in the admin).
 * These helpers work on any system; LETTERS and NUMBERS are the shop's real ones (NLK-18),
 * exported so the seed and the tests share one source.
 */

export type SizeSystemDef = {
  readonly key: string;
  readonly kind: 'letters' | 'numbers';
  readonly values: readonly string[];
};

export const LETTERS: SizeSystemDef = {
  key: 'letters',
  kind: 'letters',
  values: ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'],
};

export const NUMBERS: SizeSystemDef = {
  key: 'numbers',
  kind: 'numbers',
  values: Array.from({ length: 25 }, (_, i) => String(30 + i)), // 30 … 54
};

export class UnknownSizeError extends Error {
  constructor(
    readonly input: string,
    readonly systemKey: string,
  ) {
    super(`"${input}" is not a size in the ${systemKey} system`);
    this.name = 'UnknownSizeError';
  }
}

export class InvalidRangeError extends Error {
  constructor(
    readonly from: string,
    readonly to: string,
  ) {
    super(`range start ${from} comes after its end ${to}`);
    this.name = 'InvalidRangeError';
  }
}

const ALIASES: Record<string, string> = { XXL: '2XL', XXXL: '3XL', XXXXL: '4XL' };

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits → ASCII. */
export function asciiDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0xf));
}

/** The cleaning and alias part of normalizeSize, with no system check: "xxl " → "2XL", "٤٢" → "42". */
export function cleanSize(input: string): string {
  // Arabic keyboards slip in direction marks (LRM, RLM, ALM); they are invisible, so drop them.
  const cleaned = asciiDigits(input)
    .replace(/[\u200B-\u200F\u061C\u202A-\u202E\u2066-\u2069\uFEFF\s]+/g, '')
    .toUpperCase();
  return ALIASES[cleaned] ?? cleaned;
}

export function normalizeSize(input: string, system: SizeSystemDef): string {
  const size = cleanSize(input);
  if (!system.values.includes(size)) throw new UnknownSizeError(input, system.key);
  return size;
}

function indexOf(system: SizeSystemDef, size: string): number {
  return system.values.indexOf(normalizeSize(size, system));
}

export function compareSizes(system: SizeSystemDef, a: string, b: string): number {
  return indexOf(system, a) - indexOf(system, b);
}

export function expandRange(system: SizeSystemDef, from: string, to: string): string[] {
  const start = indexOf(system, from);
  const end = indexOf(system, to);
  if (start > end) throw new InvalidRangeError(from, to);
  return system.values.slice(start, end + 1);
}

/** "M – 3XL" for display under a product; one size shows alone. */
export function formatRange(sizes: readonly string[]): string {
  if (sizes.length === 0) return '';
  const first = sizes[0] as string;
  const last = sizes[sizes.length - 1] as string;
  return sizes.length === 1 ? first : `${first} – ${last}`;
}
