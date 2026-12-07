'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState, useTransition } from 'react';
import { validateProductEdits, type ProductEditInput } from '@newlook/core/admin';
import type { AiTranslation } from '@newlook/core/ai';
import type { AdminProduct } from '@newlook/db/admin';
import { copy } from '@/lib/admin/copy';
import { newSaveKey } from '@/lib/admin/save-key';
import {
  colourTargets,
  confirmable,
  englishTag,
  staleKeys,
  translateInto,
  translationSource,
  typedEnglish,
  type EnglishFields,
  type EnglishKey,
  type EnglishReview,
  type TranslateMode,
} from '@/lib/admin/translation';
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
import { TranslationFailed } from '@/components/admin/SuggestionNotes';
import { useToast } from '@/components/admin/Toast';
import { TranslateAgain, TranslateMissing, TranslateStale } from '@/components/admin/Translate';
import { useTranslation } from '@/components/admin/useTranslation';
import styles from '@/components/admin/add.module.css';
import {
  confirmTranslationAction,
  saveTranslationAction,
  updateProductAction,
  type EditResult,
} from './actions';

/** `staleColours`: the ids of the colours whose English name is older than their Arabic name. */
export type EditableProduct = Omit<AdminProduct, 'variants'> & {
  colours: EditColour[];
  staleColours: string[];
};

/** The form's fields; the English ones live in the English section's own state (englishOf). */
const fieldsOf = (p: EditableProduct): ProductFields => ({
  ...EMPTY_FIELDS,
  nameAr: p.nameAr,
  descriptionAr: p.descriptionAr ?? '',
  materialAr: p.materialAr ?? '',
  typeKey: p.typeKey,
  occasions: p.occasions,
  systemKey: p.systemKey,
  rangeFrom: p.rangeFrom,
  rangeTo: p.rangeTo,
  price: p.price === null ? '' : String(p.price),
  isNew: p.isNew,
});

/** The English as saved, nothing tagged: the product's fields and each colour's name by its id. */
const englishOf = (p: EditableProduct): EnglishReview => ({
  english: {
    nameEn: p.nameEn ?? '',
    descriptionEn: p.descriptionEn ?? '',
    materialEn: p.materialEn ?? '',
    colours: Object.fromEntries(p.colours.map((c) => [c.id, c.nameEn ?? ''])),
  },
  tags: {},
  touched: [],
});

type Props = { product: EditableProduct; types: ProductType[]; systems: SizeSystem[] };

export function EditProduct({ product: p, types, systems: firstSystems }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [fields, setFields] = useState(() => fieldsOf(p));
  const [isVisible, setVisible] = useState(p.isVisible);
  /** The English section: what is typed, and how each field a translation wrote came (P6). */
  const [en, setEn] = useState(() => englishOf(p));
  const { english } = en;
  const [systems, setSystems] = useState(firstSystems);
  const [errors, setErrors] = useState<FormErrors>({});
  const [focusTick, setFocusTick] = useState(0);
  const [pending, start] = useTransition();
  /** The fields "الترجمة لسه صح" confirmed: tagged "راجعته" while they show the saved English. */
  const [reviewed, setReviewed] = useState<EnglishKey[]>([]);
  /** One key per press of "الترجمة لسه صح": a retry after a lost answer writes nothing more. */
  const confirmKey = useRef<string | null>(null);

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
      setEn((r) => ({ ...r, tags: {} })); // saved: the person has reviewed it
      router.refresh();
    } else if ('errors' in res) fail(res.errors);
    else if (res.reason === 'login') router.push('/admin/login');
    // "الترجمة لسه صح" from a screen the database no longer matches: nothing was written; read it again.
    else if (res.reason === 'changed') {
      toast(copy.toast.offline);
      router.refresh();
    }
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
      nameEn: english.nameEn,
      descriptionEn: english.descriptionEn,
      materialEn: english.materialEn,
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

  const colourNames = () => p.colours.map((c) => ({ variantId: c.id, nameEn: english.colours[c.id] ?? '' }));
  const saveEnglish = () =>
    send(() =>
      saveTranslationAction(p.code, {
        nameEn: english.nameEn,
        descriptionEn: english.descriptionEn,
        materialEn: english.materialEn,
        colours: colourNames(),
      }),
    );

  /**
   * At the tap: the colours whose Arabic names went with the job, in order (their English comes
   * back to them; a ready colour's is fixed for "ترجم تاني", colourTargets), and the English as
   * it was then. A field typed after the tap stays as typed.
   */
  const asked = useRef<{ colourIds: (string | null)[]; english: EnglishFields } | null>(null);
  const translation = useTranslation(
    useCallback((t: AiTranslation, mode: TranslateMode) => {
      const at = asked.current;
      if (at) setEn((r) => translateInto(r, t, mode, at.colourIds, at.english));
    }, []),
  );
  /**
   * "ترجم تاني من العربي" / "ترجم الناقص": the saved product's Arabic, or the Arabic on screen once
   * it was changed here. Nothing is saved: the English comes back to these fields for review.
   */
  const translate = (mode: TranslateMode) => {
    if (translation.status === 'waiting') return;
    asked.current = { colourIds: colourTargets(p.colours, mode), english };
    const saved = { nameAr: p.nameAr, descriptionAr: p.descriptionAr ?? '', materialAr: p.materialAr ?? '' };
    const screen = {
      nameAr: fields.nameAr,
      descriptionAr: fields.descriptionAr,
      materialAr: fields.materialAr,
    };
    const source = translationSource(
      p.id,
      saved,
      screen,
      p.colours.map((c) => c.nameAr),
    );
    void translation.translate(source, mode).then((why) => {
      if (why === 'login') router.push('/admin/login');
    });
  };
  const waiting = translation.status === 'waiting';

  const missing = p.translationStatus === 'MISSING';
  const outdated = p.translationStatus === 'STALE';
  const stale = staleKeys({
    staleFields: p.staleFields,
    colours: p.colours.map((c) => ({ id: c.id, stale: p.staleColours.includes(c.id) })),
  });
  const filled = (s: string) => s.trim() !== '';
  const type = (key: EnglishKey) => (v: string) => setEn((r) => typedEnglish(r, key, v));
  /** The English as saved, by field: what "قديمة" and "راجعته" stand for. */
  const saved: Record<EnglishKey, string> = {
    nameEn: p.nameEn ?? '',
    descriptionEn: p.descriptionEn ?? '',
    materialEn: p.materialEn ?? '',
    ...Object.fromEntries(p.colours.map((c) => [`colour:${c.id}`, c.nameEn ?? ''])),
  };
  const tagOf = (key: EnglishKey, value: string, needed: boolean) =>
    englishTag({
      tag: en.tags[key],
      needed,
      value,
      saved: saved[key] ?? '',
      stale: stale.includes(key),
      reviewed: reviewed.includes(key),
    });
  /** "الترجمة لسه صح" only while every stale field shows its saved English beside its saved Arabic. */
  const canConfirm = confirmable({
    stale,
    review: en,
    saved,
    arabic: {
      shown: { nameAr: fields.nameAr, descriptionAr: fields.descriptionAr, materialAr: fields.materialAr },
      saved: { nameAr: p.nameAr, descriptionAr: p.descriptionAr ?? '', materialAr: p.materialAr ?? '' },
    },
  });
  /**
   * "الترجمة لسه صح": the stale English stays as it is, and now stands for the Arabic it sits on.
   * It sends what the screen shows (canConfirm: the saved English and Arabic of each stale field);
   * the server writes nothing when the database no longer matches.
   */
  const confirm = () => {
    if (!canConfirm) return;
    const keys = stale;
    const arabicOf = { nameEn: p.nameAr, descriptionEn: p.descriptionAr, materialEn: p.materialAr };
    const seen = {
      fields: p.staleFields.map((field) => ({ field, en: english[field], ar: arabicOf[field] ?? '' })),
      colours: p.colours
        .filter((c) => p.staleColours.includes(c.id))
        .map((c) => ({ variantId: c.id, en: english.colours[c.id] ?? '', ar: c.nameAr })),
    };
    confirmKey.current ??= newSaveKey();
    send(async () => {
      const res = await confirmTranslationAction(p.code, seen, confirmKey.current!);
      if (res.ok) {
        confirmKey.current = null;
        setReviewed(keys);
      }
      return res;
    });
  };

  // Open by itself while the translation needs a look, and after "الترجمة لسه صح" so its tags show.
  const englishSection = (
    <details className={styles.english} open={missing || outdated || reviewed.length > 0 || undefined}>
      <summary>{copy.english.title}</summary>
      <div className={styles.englishFields}>
        {missing ? (
          <div className={styles.missing}>
            <strong>{copy.translation.missingTitle}</strong>
            <span>{copy.translation.missingBody}</span>
            <TranslateMissing onTranslate={() => translate('missing')} waiting={waiting} />
          </div>
        ) : outdated ? (
          <div className={styles.missing}>
            <strong>{copy.translation.staleTitle}</strong>
            <span>{copy.translation.staleBody}</span>
            <TranslateStale
              onTranslate={() => translate('again')}
              onConfirm={confirm}
              waiting={waiting}
              confirming={pending}
              canConfirm={canConfirm}
            />
          </div>
        ) : null}
        <EnglishField
          id="t-name"
          label={copy.translation.nameEn}
          value={english.nameEn}
          tag={tagOf('nameEn', english.nameEn, true)}
          suggested={!!en.tags.nameEn}
          onChange={type('nameEn')}
        />
        <EnglishField
          id="t-description"
          label={copy.translation.descriptionEn}
          value={english.descriptionEn}
          tag={tagOf('descriptionEn', english.descriptionEn, filled(fields.descriptionAr))}
          suggested={!!en.tags.descriptionEn}
          multiline
          onChange={type('descriptionEn')}
        />
        <EnglishField
          id="t-material"
          label={copy.translation.materialEn}
          value={english.materialEn}
          tag={tagOf('materialEn', english.materialEn, filled(fields.materialAr))}
          suggested={!!en.tags.materialEn}
          onChange={type('materialEn')}
        />
        {p.colours.map((c) => (
          <EnglishField
            key={c.id}
            id={`t-colour-${c.id}`}
            label={`${copy.translation.colourEn} · ${c.nameAr}`}
            value={english.colours[c.id] ?? ''}
            tag={tagOf(`colour:${c.id}`, english.colours[c.id] ?? '', true)}
            suggested={!!en.tags[`colour:${c.id}`]}
            onChange={type(`colour:${c.id}`)}
          />
        ))}
        <TranslateAgain onTranslate={() => translate('again')} waiting={waiting} />
        {translation.status === 'failed' ? (
          <TranslationFailed onRetry={() => translate(translation.mode)} />
        ) : null}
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
          english={englishSection}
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

/**
 * A field's tag (StateMissingTranslation's board, and NLK-101): how a translation wrote it, or
 * "ناقصة", "قديمة", "راجعته" (englishTag).
 */
const TAG_TEXT: Record<NonNullable<ReturnType<typeof englishTag>>, string> = {
  again: copy.ai.autoTranslated,
  missing: copy.ai.tag,
  empty: copy.translation.missing,
  stale: copy.translation.stale,
  reviewed: copy.translation.reviewed,
};

/**
 * One English field, with its tag. The tag is the field's description (aria-describedby), not
 * part of its name. `suggested`: a translation wrote it (its own look).
 */
function EnglishField(p: {
  id: string;
  label: string;
  value: string;
  tag: ReturnType<typeof englishTag>;
  suggested: boolean;
  multiline?: boolean;
  onChange: (v: string) => void;
}) {
  const tag = p.tag ? TAG_TEXT[p.tag] : null;
  const tagId = `${p.id}-tag`;
  const field = {
    id: p.id,
    lang: 'en',
    dir: 'ltr' as const,
    value: p.value,
    className: p.suggested ? styles.suggested : undefined,
    ...(tag ? { 'aria-describedby': tagId } : {}),
    onChange: (e: { target: { value: string } }) => p.onChange(e.target.value),
  };
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor={p.id}>{p.label}</label>
        {tag ? (
          <span id={tagId} className={styles.tagMissing}>
            {tag}
          </span>
        ) : null}
      </div>
      {p.multiline ? <textarea rows={3} {...field} /> : <input type="text" {...field} />}
    </div>
  );
}
