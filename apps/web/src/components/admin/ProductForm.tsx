'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ErrorKey, ProductField } from '@newlook/core/admin';
import type { FormField } from '@newlook/core/ai';
import { copy, digits } from '@/lib/admin/copy';
import { ENGLISH_FIELDS } from '@/lib/admin/suggestions';
import { ColourPicker, type Colour } from './ColourPicker';
import { NewSizeSystemDialog } from './NewSizeSystemDialog';
import { SizeSystemPicker, type SizeSystem } from './SizeSystemPicker';
import { SuggestedTag } from './SuggestionNotes';
import styles from './add.module.css';

/** Everything the form holds, as typed. Saved whole in the draft. */
export type ProductFields = {
  nameAr: string;
  descriptionAr: string;
  materialAr: string;
  nameEn: string;
  descriptionEn: string;
  materialEn: string;
  typeKey: string;
  occasions: string[];
  colour: Colour;
  systemKey: string;
  rangeFrom: string;
  rangeTo: string;
  /** Sizes of the range closed for the first colour (a new product starts with all open). */
  closed: string[];
  /** The system and range came from the type (the hint line shows while this holds). */
  autoFilled: boolean;
  price: string;
  isNew: boolean;
};

export const EMPTY_FIELDS: ProductFields = {
  nameAr: '',
  descriptionAr: '',
  materialAr: '',
  nameEn: '',
  descriptionEn: '',
  materialEn: '',
  typeKey: '',
  occasions: [],
  colour: { nameAr: '', nameEn: '', hex: '' },
  systemKey: '',
  rangeFrom: '',
  rangeTo: '',
  closed: [],
  autoFilled: false,
  price: '',
  isNew: true, // checked on the frozen board
};

export type ProductType = {
  key: string;
  nameAr: string;
  systemKey: string;
  defaultFrom: string;
  defaultTo: string;
};
export type FormErrors = Partial<Record<ProductField, ErrorKey>>;

/** Picking a type brings its size system and range (the hint line then says so). */
export function typePatch(
  typeKey: string,
  types: ProductType[],
  systems: SizeSystem[],
): Partial<ProductFields> {
  const t = types.find((x) => x.key === typeKey);
  const s = t && systems.find((x) => x.key === t.systemKey);
  return t && s
    ? {
        typeKey: t.key,
        systemKey: s.key,
        rangeFrom: t.defaultFrom,
        rangeTo: t.defaultTo,
        closed: [],
        autoFilled: true,
      }
    : { typeKey };
}

/** Where focus goes for each error, in the order the fields appear. */
const FOCUS: readonly (readonly [ProductField, string])[] = [
  ['photos', 'e-photos'],
  ['nameAr', 'f-name'],
  ['typeKey', 'f-type'],
  ['colour', 'f-colour'],
  ['occasions', 'f-occasions'],
  ['range', 'f-from'],
  ['sizes', 'f-sizes'],
  ['price', 'f-price'],
];

type Props = {
  mode: 'new' | 'edit';
  value: ProductFields;
  onChange: (patch: Partial<ProductFields>) => void;
  types: ProductType[];
  systems: SizeSystem[];
  onAddSystem: (s: SizeSystem) => void;
  errors: FormErrors;
  /** Bumped after each failed save, to move the focus to the first error. */
  focusTick: number;
  onSubmit: (mode: 'publish' | 'hidden') => void;
  /** Above the fields (the photos error on the add screen). */
  top?: ReactNode;
  /** In place of the English details (the edit screen's translation fields). */
  english?: ReactNode;
  /** At the end of the add form's English fields: "ترجم تاني من العربي" (P6). */
  englishEnd?: ReactNode;
  /** The buttons, inside the form. */
  children: ReactNode;
  /** Fields a suggestion filled and nobody changed since (P6): each shows "اقتراح". */
  suggested?: readonly FormField[];
};

/** aria-describedby from what applies: a field's "اقتراح" tag, its error. */
const describedBy = (...ids: (string | false | undefined)[]) => {
  const list = ids.filter(Boolean).join(' ');
  return list ? { 'aria-describedby': list } : {};
};

const describe = (field: ProductField, errors: FormErrors, tag?: string | false) => ({
  ...(errors[field] ? { 'aria-invalid': true as const } : {}),
  ...describedBy(tag, errors[field] && `e-${field}`),
});

function ErrorLine({ field, errors }: { field: ProductField; errors: FormErrors }) {
  const key = errors[field];
  return key ? (
    <p id={`e-${field}`} className={styles.fieldError}>
      {copy.error[key]}
    </p>
  ) : null;
}

/**
 * AdminAddReview's fields, in its order. Shared by the add screen and the edit screen (Task 7);
 * the add screen also passes the fields a suggestion filled (P6), and each shows "اقتراح".
 */
export function ProductForm({
  mode,
  value: v,
  onChange,
  types,
  systems,
  onAddSystem,
  errors,
  focusTick,
  onSubmit,
  top,
  english,
  englishEnd,
  children,
  suggested = [],
}: Props) {
  const [otherOpen, setOtherOpen] = useState(false);
  /** A suggested field's tag id, for its label and its aria-describedby; false when it has none. */
  const tagId = (f: FormField) => suggested.includes(f) && `t-${f}`;
  const tag = (f: FormField) => (suggested.includes(f) ? <SuggestedTag id={`t-${f}`} /> : null);
  const mark = (f: FormField) => (suggested.includes(f) ? styles.suggested : undefined);
  const autoTranslated = ENGLISH_FIELDS.some((f) => suggested.includes(f));
  const englishRef = useRef<HTMLDetailsElement>(null);
  // English the AI wrote is shown, not left folded away (AdminAddReview): the section opens when a
  // suggestion fills it, and again after a reload. It never folds itself while someone types.
  useEffect(() => {
    if (autoTranslated && englishRef.current) englishRef.current.open = true;
  }, [autoTranslated]);

  useEffect(() => {
    if (focusTick === 0) return;
    const first = FOCUS.find(([field]) => errors[field]);
    if (first) document.getElementById(first[1])?.focus();
    // Only a new failed save moves the focus, not every change of the errors.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTick]);

  const type = types.find((t) => t.key === v.typeKey);
  const system = systems.find((s) => s.key === v.systemKey);
  const hint =
    v.autoFilled && type && system
      ? copy.add.sizesAutoFilled(type.nameAr, system.nameAr, digits(type.defaultFrom), digits(type.defaultTo))
      : null;

  const typeField = (
    <div className={styles.field}>
      <label htmlFor="f-type" className={styles.labelRow}>
        {copy.add.type}
        {tag('typeKey')}
      </label>
      <select
        id="f-type"
        value={v.typeKey}
        className={mark('typeKey')}
        {...describe('typeKey', errors, tagId('typeKey'))}
        onChange={(e) => onChange(typePatch(e.target.value, types, systems))}
      >
        <option value="">{copy.add.chooseType}</option>
        {types.map((t) => (
          <option key={t.key} value={t.key}>
            {t.nameAr}
          </option>
        ))}
      </select>
      <ErrorLine field="typeKey" errors={errors} />
    </div>
  );

  const pickSystem = (s: SizeSystem) =>
    onChange({
      systemKey: s.key,
      rangeFrom: s.values[0] ?? '',
      rangeTo: s.values.at(-1) ?? '',
      closed: [],
      autoFilled: false,
    });

  return (
    <>
      <form
        className={styles.form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent).submitter;
          onSubmit(submitter?.getAttribute('value') === 'hidden' ? 'hidden' : 'publish');
        }}
        onKeyDown={(e) => {
          // Enter in a one-line field must not save the product.
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
        }}
      >
        {top}
        <label className={styles.field}>
          <span className={styles.labelRow}>
            {copy.add.name}
            {tag('nameAr')}
          </span>
          <input
            id="f-name"
            type="text"
            value={v.nameAr}
            className={mark('nameAr')}
            onChange={(e) => onChange({ nameAr: e.target.value })}
            {...describe('nameAr', errors, tagId('nameAr'))}
          />
        </label>
        <ErrorLine field="nameAr" errors={errors} />

        <label className={styles.field}>
          <span className={styles.labelRow}>
            {copy.add.description}
            {tag('descriptionAr')}
          </span>
          <textarea
            rows={3}
            value={v.descriptionAr}
            className={mark('descriptionAr')}
            onChange={(e) => onChange({ descriptionAr: e.target.value })}
            {...describedBy(tagId('descriptionAr'))}
          />
        </label>

        {/* Edit: the colours have their own section, so the type stands alone. */}
        {mode === 'new' ? (
          <ColourPicker
            value={v.colour}
            onChange={(colour) => onChange({ colour })}
            error={errors.colour ? copy.error[errors.colour] : undefined}
            beside={typeField}
            suggested={suggested.includes('colorNameAr')}
          />
        ) : (
          typeField
        )}

        <fieldset
          className={styles.group}
          {...describedBy(tagId('occasions'), errors.occasions && 'e-occasions')}
        >
          <legend className={`${styles.legendSmall} ${styles.legendRow}`}>
            {copy.add.occasions}
            {tag('occasions')}
          </legend>
          <div className={styles.chips}>
            {copy.add.occasionNames.map(([key, label], i) => {
              const on = v.occasions.includes(key);
              return (
                <button
                  key={key}
                  id={i === 0 ? 'f-occasions' : undefined}
                  type="button"
                  aria-pressed={on}
                  className={styles.chip}
                  onClick={() =>
                    onChange({ occasions: on ? v.occasions.filter((o) => o !== key) : [...v.occasions, key] })
                  }
                >
                  {on ? <span aria-hidden="true">✓ </span> : null}
                  {label}
                </button>
              );
            })}
          </div>
          <ErrorLine field="occasions" errors={errors} />
        </fieldset>

        {english ?? (
          <details ref={englishRef} className={styles.english}>
            <summary>
              {autoTranslated ? copy.ai.englishTitle : copy.english.title}
              {autoTranslated ? <span className={styles.tag}>{copy.ai.autoTranslated}</span> : null}
            </summary>
            <div className={styles.englishFields}>
              <p className={styles.note}>{copy.english.hint}</p>
              <label className={styles.field}>
                <span>{copy.english.name}</span>
                <input
                  type="text"
                  lang="en"
                  dir="ltr"
                  value={v.nameEn}
                  className={mark('nameEn')}
                  onChange={(e) => onChange({ nameEn: e.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>{copy.english.description}</span>
                <textarea
                  rows={3}
                  lang="en"
                  dir="ltr"
                  value={v.descriptionEn}
                  className={mark('descriptionEn')}
                  onChange={(e) => onChange({ descriptionEn: e.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>{copy.english.material}</span>
                <input
                  type="text"
                  lang="en"
                  dir="ltr"
                  value={v.materialEn}
                  className={mark('materialEn')}
                  onChange={(e) => onChange({ materialEn: e.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>{copy.english.colour}</span>
                <input
                  type="text"
                  lang="en"
                  dir="ltr"
                  value={v.colour.nameEn}
                  className={mark('colorNameEn')}
                  onChange={(e) => onChange({ colour: { ...v.colour, nameEn: e.target.value } })}
                />
              </label>
              {englishEnd}
            </div>
          </details>
        )}

        <SizeSystemPicker
          systems={systems}
          systemKey={v.systemKey}
          rangeFrom={v.rangeFrom}
          rangeTo={v.rangeTo}
          closed={v.closed}
          showSizes={mode === 'new'}
          hint={hint}
          rangeError={errors.range ? copy.error[errors.range] : undefined}
          sizesError={errors.sizes ? copy.error[errors.sizes] : undefined}
          onPick={pickSystem}
          onRange={(rangeFrom, rangeTo) => onChange({ rangeFrom, rangeTo })}
          onToggle={(size) =>
            onChange({
              closed: v.closed.includes(size) ? v.closed.filter((s) => s !== size) : [...v.closed, size],
            })
          }
          onOther={() => setOtherOpen(true)}
        />

        <div className={styles.pair}>
          <div className={styles.fieldCell}>
            <label className={styles.field}>
              <span>{copy.add.price}</span>
              <input
                id="f-price"
                type="text"
                inputMode="numeric"
                placeholder={copy.add.optional}
                value={v.price}
                onChange={(e) => onChange({ price: e.target.value })}
                {...describe('price', errors)}
              />
            </label>
            <ErrorLine field="price" errors={errors} />
          </div>
          <label className={styles.field}>
            <span className={styles.labelRow}>
              {copy.add.material}
              {tag('materialAr')}
            </span>
            <input
              type="text"
              value={v.materialAr}
              className={mark('materialAr')}
              onChange={(e) => onChange({ materialAr: e.target.value })}
              {...describedBy(tagId('materialAr'))}
            />
          </label>
        </div>
        <p className={styles.note}>{copy.add.priceHint}</p>

        <label className={styles.check}>
          {copy.add.markNew}
          <input type="checkbox" checked={v.isNew} onChange={(e) => onChange({ isNew: e.target.checked })} />
        </label>

        {children}
      </form>
      {/* Outside the form: a form can't hold another one. */}
      <NewSizeSystemDialog
        open={otherOpen}
        onClose={() => setOtherOpen(false)}
        onAdded={(s) => {
          onAddSystem(s);
          pickSystem(s);
          setOtherOpen(false);
        }}
      />
    </>
  );
}
