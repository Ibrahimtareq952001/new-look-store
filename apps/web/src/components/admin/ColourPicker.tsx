'use client';

import type { ReactNode } from 'react';
import { COLOUR_PRESETS, presetForName } from '@newlook/core/admin';
import { copy } from '@/lib/admin/copy';
import { SuggestedTag } from './SuggestionNotes';
import styles from './add.module.css';

export type Colour = { nameAr: string; nameEn: string; hex: string };

type Props = {
  value: Colour;
  onChange: (c: Colour) => void;
  /** Shown before the name, in the same row (the frozen board puts "النوع" there). */
  beside?: ReactNode;
  error?: string;
  /** "اللون" on the add screen, "اسم اللون" on "لون جديد". */
  label?: string;
  /** The name came from a suggestion and nobody changed it since (P6): "اقتراح". */
  suggested?: boolean;
};

const TAG_ID = 't-colorNameAr';

const PRESET_EN = new Set(COLOUR_PRESETS.map((c) => c.nameEn));
/** The English name follows the preset unless someone typed their own. */
const englishFor = (current: string, next: string) =>
  current === '' || PRESET_EN.has(current) ? next : current;

/**
 * The colour's name, then its circle on the site (plan Choice 2): typing a known name picks
 * its circle; picking a circle fills an empty name and the English one; "لون تاني" is any hex.
 */
export function ColourPicker({ value, onChange, beside, error, label = copy.add.colour, suggested }: Props) {
  const hex = value.hex.toUpperCase();
  const preset = COLOUR_PRESETS.find((c) => c.hex === hex);
  const custom = hex !== '' && !preset;
  return (
    <>
      <div className={beside ? styles.pair : styles.single}>
        {beside}
        <label className={styles.field}>
          <span className={styles.labelRow}>
            {label}
            {suggested ? <SuggestedTag id={TAG_ID} /> : null}
          </span>
          <input
            id="f-colour"
            type="text"
            value={value.nameAr}
            className={suggested ? styles.suggested : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={
              [suggested && TAG_ID, error && 'e-colour'].filter(Boolean).join(' ') || undefined
            }
            onChange={(e) => {
              const nameAr = e.target.value;
              const known = presetForName(nameAr);
              onChange(
                known
                  ? { nameAr, hex: known.hex, nameEn: englishFor(value.nameEn, known.nameEn) }
                  : { ...value, nameAr },
              );
            }}
          />
        </label>
      </div>
      <fieldset className={styles.swatches}>
        <legend className={styles.smallLegend}>{copy.colour.swatch}</legend>
        <div className={styles.swatchGrid}>
          {COLOUR_PRESETS.map((c) => (
            <label key={c.key} className={styles.swatch}>
              <input
                type="radio"
                name="swatch"
                value={c.key}
                checked={preset?.key === c.key}
                onChange={() =>
                  onChange({
                    nameAr: value.nameAr.trim() === '' ? c.nameAr : value.nameAr,
                    nameEn: englishFor(value.nameEn, c.nameEn),
                    hex: c.hex,
                  })
                }
              />
              <span className={styles.dot} style={{ backgroundColor: c.hex }} aria-hidden="true" />
              <span className={styles.visuallyHidden}>{c.nameAr}</span>
            </label>
          ))}
          <label className={custom ? `${styles.otherColour} ${styles.otherOn}` : styles.otherColour}>
            <input
              type="color"
              value={/^#[0-9A-F]{6}$/.test(hex) ? hex.toLowerCase() : '#1c1c1c'}
              onChange={(e) => onChange({ ...value, hex: e.target.value.toUpperCase() })}
            />
            <span>{copy.colour.other}</span>
          </label>
        </div>
      </fieldset>
      {error ? (
        <p id="e-colour" className={styles.fieldError}>
          {error}
        </p>
      ) : null}
    </>
  );
}
