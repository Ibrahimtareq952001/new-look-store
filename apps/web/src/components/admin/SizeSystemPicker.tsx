'use client';

import { copy } from '@/lib/admin/copy';
import styles from './add.module.css';

export type SizeSystem = { key: string; nameAr: string; values: string[] };

type Props = {
  systems: SizeSystem[];
  systemKey: string;
  rangeFrom: string;
  rangeTo: string;
  /** Sizes of the range closed for this colour; every other size in the range is available. */
  closed: string[];
  hint: string | null;
  /** The add screen marks the first colour's sizes; on the edit screen each colour has its own. */
  showSizes: boolean;
  rangeError?: string;
  sizesError?: string;
  onPick: (s: SizeSystem) => void;
  onRange: (from: string, to: string) => void;
  onToggle: (size: string) => void;
  onOther: () => void;
};

/** The sizes in the range, in the system's order ([] when "من" comes after "لـ"). */
export function rangeSizes(system: SizeSystem | undefined, from: string, to: string): string[] {
  if (!system) return [];
  const a = system.values.indexOf(from);
  const b = system.values.indexOf(to);
  return a < 0 || b < 0 || a > b ? [] : system.values.slice(a, b + 1);
}

/** "المقاسات" on AdminAddReview: the system, the range, then which sizes are in the shop now. */
export function SizeSystemPicker(p: Props) {
  const system = p.systems.find((s) => s.key === p.systemKey);
  const sizes = rangeSizes(system, p.rangeFrom, p.rangeTo);
  const described = [p.rangeError ? 'e-range' : '', p.sizesError ? 'e-sizes' : ''].filter(Boolean).join(' ');
  return (
    <fieldset className={styles.group} aria-describedby={described || undefined}>
      <legend className={styles.legend}>{copy.add.sizes}</legend>
      {p.hint ? <p className={styles.note}>{p.hint}</p> : null}
      <div role="radiogroup" aria-label={copy.add.sizeSystem} className={styles.systems}>
        {p.systems.map((s) => (
          <button
            key={s.key}
            type="button"
            role="radio"
            aria-checked={s.key === p.systemKey}
            className={styles.system}
            onClick={() => p.onPick(s)}
          >
            {copy.add.systemLabel(s.nameAr, s.values[0] ?? '', s.values.at(-1) ?? '')}
          </button>
        ))}
        <button type="button" role="radio" aria-checked={false} className={styles.system} onClick={p.onOther}>
          {copy.add.otherSystem}
        </button>
      </div>
      {system ? (
        <>
          <div className={styles.pair}>
            <div className={styles.field}>
              {/* Not wrapped: a label around a select adds the chosen size to its name. */}
              <label htmlFor="f-from">{copy.add.from}</label>
              <select
                id="f-from"
                value={p.rangeFrom}
                aria-invalid={p.rangeError ? true : undefined}
                aria-describedby={p.rangeError ? 'e-range' : undefined}
                onChange={(e) => p.onRange(e.target.value, p.rangeTo)}
              >
                {system.values.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="f-to">{copy.add.to}</label>
              <select
                id="f-to"
                value={p.rangeTo}
                aria-invalid={p.rangeError ? true : undefined}
                aria-describedby={p.rangeError ? 'e-range' : undefined}
                onChange={(e) => p.onRange(p.rangeFrom, e.target.value)}
              >
                {system.values.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {p.rangeError ? (
            <p id="e-range" className={styles.fieldError}>
              {p.rangeError}
            </p>
          ) : null}
          {p.showSizes && sizes.length > 0 ? (
            <>
              <p className={styles.note}>{copy.add.availableNow}</p>
              <div className={styles.sizeGrid}>
                {sizes.map((size, i) => {
                  const open = !p.closed.includes(size);
                  return (
                    <button
                      key={size}
                      id={i === 0 ? 'f-sizes' : undefined}
                      type="button"
                      aria-pressed={open}
                      className={styles.sizeButton}
                      onClick={() => p.onToggle(size)}
                    >
                      {size}
                    </button>
                  );
                })}
              </div>
            </>
          ) : null}
        </>
      ) : null}
      {p.sizesError ? (
        <p id="e-sizes" className={styles.fieldError}>
          {p.sizesError}
        </p>
      ) : null}
    </fieldset>
  );
}
