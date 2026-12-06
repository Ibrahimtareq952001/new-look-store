/** A colour's name as the person types it (P5, plan Choice 2), shared with suggestions (P6). */
import { COLOUR_PRESETS, presetForName } from '@newlook/core/admin';

export type Colour = { nameAr: string; nameEn: string; hex: string };

const PRESET_EN = new Set(COLOUR_PRESETS.map((c) => c.nameEn));

/** The English name follows the preset unless someone typed their own. */
export const englishFor = (current: string, next: string) =>
  current === '' || PRESET_EN.has(current) ? next : current;

/** The colour named `nameAr`: the name of a ready colour picks its circle and its English name. */
export function colourNamed(value: Colour, nameAr: string): Colour {
  const known = presetForName(nameAr);
  return known
    ? { nameAr, hex: known.hex, nameEn: englishFor(value.nameEn, known.nameEn) }
    : { ...value, nameAr };
}

/**
 * A ready colour with its circle chosen: one of the presets, named and coloured as it is. Its
 * English name is the preset's, fixed (a translation never replaces it, P6 Task 10).
 */
export function isReadyColour(c: Pick<Colour, 'nameAr' | 'hex'>): boolean {
  const known = presetForName(c.nameAr);
  return !!known && known.hex.toUpperCase() === c.hex.trim().toUpperCase();
}
