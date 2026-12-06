'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { validateProductEdits, type ProductEditInput } from '@newlook/core/admin';
import type { AdminProduct } from '@newlook/db/admin';
import { copy } from '@/lib/admin/copy';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { ColoursSection, type EditColour } from '@/components/admin/ColoursSection';
import {
  EMPTY_FIELDS,
  ProductForm,
  type FormErrors,
  type ProductFields,
  type ProductType,
} from '@/components/admin/ProductForm';
import type { SizeSystem } from '@/components/admin/SizeSystemPicker';
import { useToast } from '@/components/admin/Toast';
import styles from '@/components/admin/add.module.css';
import { saveTranslationAction, updateProductAction, type EditResult } from './actions';

export type EditableProduct = Omit<AdminProduct, 'id' | 'variants'> & { colours: EditColour[] };

const fieldsOf = (p: EditableProduct): ProductFields => ({
  ...EMPTY_FIELDS,
  nameAr: p.nameAr,
  descriptionAr: p.descriptionAr ?? '',
  materialAr: p.materialAr ?? '',
  nameEn: p.nameEn ?? '',
  descriptionEn: p.descriptionEn ?? '',
  materialEn: p.materialEn ?? '',
  typeKey: p.typeKey,
  occasions: p.occasions,
  systemKey: p.systemKey,
  rangeFrom: p.rangeFrom,
  rangeTo: p.rangeTo,
  price: p.price === null ? '' : String(p.price),
  isNew: p.isNew,
});

type Props = { product: EditableProduct; types: ProductType[]; systems: SizeSystem[] };

export function EditProduct({ product: p, types, systems: firstSystems }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [fields, setFields] = useState(() => fieldsOf(p));
  const [isVisible, setVisible] = useState(p.isVisible);
  const [coloursEn, setColoursEn] = useState<Record<string, string>>(() =>
    Object.fromEntries(p.colours.map((c) => [c.id, c.nameEn ?? ''])),
  );
  const [systems, setSystems] = useState(firstSystems);
  const [errors, setErrors] = useState<FormErrors>({});
  const [focusTick, setFocusTick] = useState(0);
  const [pending, start] = useTransition();

  const change = (patch: Partial<ProductFields>) => {
    setFields((f) => ({ ...f, ...patch }));
    if (Object.keys(errors).length) setErrors({});
  };
  const fail = (errs: FormErrors) => {
    setErrors(errs);
    setFocusTick((t) => t + 1);
  };

  /** A save's answer: "اتحفظ ✓" and the screen read again, or what went wrong. */
  const settle = (res: EditResult | { ok: false; errors: FormErrors }) => {
    if (res.ok) {
      toast(copy.toast.saved);
      router.refresh();
    } else if ('errors' in res) fail(res.errors);
    else if (res.reason === 'login') router.push('/admin/login');
    // The add form's own words for what a shown product needs; the switch stays as typed.
    else if (res.reason === 'needs') toast(copy.error[res.needs]);
    else toast(copy.toast.offline);
  };
  const send = (call: () => Promise<EditResult | { ok: false; errors: FormErrors }>) =>
    start(async () => {
      try {
        settle(await call());
      } catch {
        toast(copy.toast.offline); // the request never arrived: everything stays on screen
      }
    });

  const save = () => {
    const system = systems.find((s) => s.key === fields.systemKey);
    const input: ProductEditInput = {
      nameAr: fields.nameAr,
      descriptionAr: fields.descriptionAr,
      materialAr: fields.materialAr,
      nameEn: fields.nameEn,
      descriptionEn: fields.descriptionEn,
      materialEn: fields.materialEn,
      typeKey: fields.typeKey,
      occasions: fields.occasions,
      system: { key: system?.key ?? '', values: system?.values ?? [] },
      rangeFrom: fields.rangeFrom,
      rangeTo: fields.rangeTo,
      price: fields.price,
      isNew: fields.isNew,
      isVisible,
    };
    const checked = validateProductEdits(input);
    if (!checked.ok) return fail(checked.errors);
    send(() => updateProductAction(p.code, input, colourNames()));
  };

  const colourNames = () => p.colours.map((c) => ({ variantId: c.id, nameEn: coloursEn[c.id] ?? '' }));
  const saveEnglish = () =>
    send(() =>
      saveTranslationAction(p.code, {
        nameEn: fields.nameEn,
        descriptionEn: fields.descriptionEn,
        materialEn: fields.materialEn,
        colours: colourNames(),
      }),
    );

  const missing = p.translationStatus !== 'COMPLETE';
  const filled = (s: string) => s.trim() !== '';
  const english = (
    <details className={styles.english} open={missing || undefined}>
      <summary>{copy.english.title}</summary>
      <div className={styles.englishFields}>
        {missing ? (
          <div className={styles.missing}>
            <strong>{copy.translation.missingTitle}</strong>
            <span>{copy.translation.missingBody}</span>
          </div>
        ) : null}
        <EnglishField
          id="t-name"
          label={copy.translation.nameEn}
          value={fields.nameEn}
          needed
          onChange={(nameEn) => change({ nameEn })}
        />
        <EnglishField
          id="t-description"
          label={copy.translation.descriptionEn}
          value={fields.descriptionEn}
          needed={filled(fields.descriptionAr)}
          multiline
          onChange={(descriptionEn) => change({ descriptionEn })}
        />
        <EnglishField
          id="t-material"
          label={copy.translation.materialEn}
          value={fields.materialEn}
          needed={filled(fields.materialAr)}
          onChange={(materialEn) => change({ materialEn })}
        />
        {p.colours.map((c) => (
          <EnglishField
            key={c.id}
            id={`t-colour-${c.id}`}
            label={`${copy.translation.colourEn} · ${c.nameAr}`}
            value={coloursEn[c.id] ?? ''}
            needed
            onChange={(v) => setColoursEn((all) => ({ ...all, [c.id]: v }))}
          />
        ))}
        <button type="button" className={styles.saveEnglish} onClick={saveEnglish} disabled={pending}>
          {copy.translation.save}
        </button>
      </div>
    </details>
  );

  return (
    <>
      <AdminHeader title={copy.edit.title} sub={p.code} back={{ href: '/admin', label: copy.add.back }} />
      <main className={styles.edit}>
        <ColoursSection code={p.code} colours={p.colours} />
        <ProductForm
          mode="edit"
          value={fields}
          onChange={change}
          types={types}
          systems={systems}
          onAddSystem={(s) => setSystems((all) => [...all, s])}
          errors={errors}
          focusTick={focusTick}
          onSubmit={save}
          english={english}
        >
          <label className={styles.check}>
            {copy.edit.visible}
            <input type="checkbox" checked={isVisible} onChange={(e) => setVisible(e.target.checked)} />
          </label>
          <div className={styles.saveBarOne}>
            <button type="submit" className={styles.publish} disabled={pending}>
              {copy.edit.save}
            </button>
          </div>
        </ProductForm>
      </main>
    </>
  );
}

/** One English field, with "ناقصة" while it is empty and needed (StateMissingTranslation). */
function EnglishField(p: {
  id: string;
  label: string;
  value: string;
  needed: boolean;
  multiline?: boolean;
  onChange: (v: string) => void;
}) {
  const field = {
    id: p.id,
    lang: 'en',
    dir: 'ltr' as const,
    value: p.value,
    onChange: (e: { target: { value: string } }) => p.onChange(e.target.value),
  };
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor={p.id}>{p.label}</label>
        {p.needed && p.value.trim() === '' ? (
          <span className={styles.tagMissing}>{copy.translation.missing}</span>
        ) : null}
      </div>
      {p.multiline ? <textarea rows={3} {...field} /> : <input type="text" {...field} />}
    </div>
  );
}
