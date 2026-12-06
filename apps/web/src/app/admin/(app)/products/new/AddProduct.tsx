'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition, type MouseEvent } from 'react';
import { validateProductForm, type ProductField, type ProductFormInput } from '@newlook/core/admin';
import type { AiTranslation, Suggestion } from '@newlook/core/ai';
import { copy } from '@/lib/admin/copy';
import {
  ENGLISH_FIELDS,
  firstUploads,
  suggestionUploads,
  typed,
  withSuggestion,
  type Review,
} from '@/lib/admin/suggestions';
import { formEnglish, translationDraft, withTranslation, type EnglishFields } from '@/lib/admin/translation';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { useConfirm } from '@/components/admin/ConfirmDialog';
import { PhotoStep } from '@/components/admin/PhotoStep';
import {
  EMPTY_FIELDS,
  ProductForm,
  typePatch,
  type FormErrors,
  type ProductFields,
  type ProductType,
} from '@/components/admin/ProductForm';
import { rangeSizes, type SizeSystem } from '@/components/admin/SizeSystemPicker';
import {
  EnglishLater,
  SuggestionsFailed,
  TranslationFailed,
  SuggestionsFilled,
  SuggestionsPreparing,
} from '@/components/admin/SuggestionNotes';
import { useToast } from '@/components/admin/Toast';
import { TranslateAgain } from '@/components/admin/Translate';
import { clearDraft, loadDraft, saveDraft, type DraftAi } from '@/components/admin/draft';
import { newSaveKey } from '@/lib/admin/save-key';
import { usePhotoUploads, type Photo } from '@/components/admin/usePhotoUploads';
import { useSuggestions } from '@/components/admin/useSuggestions';
import { useTranslation } from '@/components/admin/useTranslation';
import styles from '@/components/admin/add.module.css';
import { createProductAction, type CreateResult } from './actions';

const STEP_1 = '/admin/products/new';
const STEP_2 = '/admin/products/new?step=2';

/** Which errors a change answers, so they go away as soon as the field is fixed. */
const CLEARS: Partial<Record<keyof ProductFields, ProductField[]>> = {
  nameAr: ['nameAr'],
  typeKey: ['typeKey', 'range', 'sizes'],
  colour: ['colour'],
  occasions: ['occasions'],
  systemKey: ['range', 'sizes'],
  rangeFrom: ['range', 'sizes'],
  rangeTo: ['range', 'sizes'],
  closed: ['sizes'],
  price: ['price'],
};

const EMPTY_JSON = JSON.stringify(EMPTY_FIELDS);
const hasInput = (fields: ProductFields, photos: Photo[]) =>
  photos.length > 0 || JSON.stringify(fields) !== EMPTY_JSON;

function toInput(f: ProductFields, photos: Photo[], systems: SizeSystem[]): ProductFormInput {
  const system = systems.find((s) => s.key === f.systemKey);
  return {
    nameAr: f.nameAr,
    descriptionAr: f.descriptionAr,
    materialAr: f.materialAr,
    nameEn: f.nameEn,
    descriptionEn: f.descriptionEn,
    materialEn: f.materialEn,
    typeKey: f.typeKey,
    occasions: f.occasions,
    colour: f.colour,
    uploadIds: photos.flatMap((p) => (p.status === 'done' && p.id ? [p.id] : [])),
    system: { key: system?.key ?? '', values: system?.values ?? [] },
    rangeFrom: f.rangeFrom,
    rangeTo: f.rangeTo,
    available: rangeSizes(system, f.rangeFrom, f.rangeTo).filter((s) => !f.closed.includes(s)),
    price: f.price,
    isNew: f.isNew,
  };
}

const OCCASION_KEYS: readonly string[] = copy.add.occasionNames.map(([key]) => key);

/**
 * A suggestion into the form (P6): empty, untouched fields only. A type it fills must be one the
 * form offers, and brings its sizes as a picked type does, unless a size system is already chosen.
 */
function suggestInto(
  r: Review<ProductFields>,
  s: Suggestion,
  types: ProductType[],
  systems: SizeSystem[],
): Review<ProductFields> {
  const known = {
    ...s,
    typeKey: types.some((t) => t.key === s.typeKey) ? s.typeKey : null,
    occasions: s.occasions.filter((o) => OCCASION_KEYS.includes(o)),
  };
  const next = withSuggestion(r, known);
  if (r.fields.typeKey !== '' || next.fields.typeKey === '' || r.fields.systemKey !== '') return next;
  return { ...next, fields: { ...next.fields, ...typePatch(next.fields.typeKey, types, systems) } };
}

const EMPTY_REVIEW: Review<ProductFields> = { fields: EMPTY_FIELDS, suggested: [], touched: [] };

type Props = { step: 1 | 2; types: ProductType[]; systems: SizeSystem[] };

/**
 * The two steps share this component, so moving between them (a link, ?step=2) keeps the photos
 * uploading and the fields typed. Everything is also kept in sessionStorage (draft.ts).
 */
export function AddProduct({ step, types, systems: firstSystems }: Props) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const uploads = usePhotoUploads();
  const { photos, restore, settled } = uploads;
  /** The fields, with what a suggestion filled and what the person changed (P6). */
  const [form, setForm] = useState(EMPTY_REVIEW);
  const { fields, suggested, touched } = form;
  const [systems, setSystems] = useState(firstSystems);
  const [rawErrors, setErrors] = useState<FormErrors>({});
  const [focusTick, setFocusTick] = useState(0);
  const [ready, setReady] = useState(false);
  const [pending, start] = useTransition();
  /** Saved or left on purpose: no draft and no "leave?" from here on. */
  const finished = useRef(false);
  /** The save key, made at the first tap and kept with the draft until a save succeeds. */
  const saveKey = useRef<string | undefined>(undefined);
  const suggestions = useSuggestions(
    useCallback((s: Suggestion) => setForm((r) => suggestInto(r, s, types, systems)), [types, systems]),
  );
  const { job, status: aiStatus, start: startSuggestions, resume } = suggestions;
  /** The English at the tap of "ترجم تاني من العربي": a field typed after it stays as typed. */
  const englishAtTap = useRef<EnglishFields | null>(null);
  /** "ترجم تاني من العربي" (P6, Task 10): the English replaced, for the person to review. */
  const translation = useTranslation(
    useCallback((t: AiTranslation) => {
      const atTap = englishAtTap.current;
      if (atTap) setForm((r) => withTranslation(r, t, atTap));
    }, []),
  );

  useEffect(() => {
    const draft = loadDraft();
    // Restoring after hydration (sessionStorage doesn't exist on the server): one setState, once.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (draft && hasInput({ ...EMPTY_FIELDS, ...draft.fields }, draft.photos)) {
      setForm({
        fields: {
          ...EMPTY_FIELDS,
          ...draft.fields,
          colour: { ...EMPTY_FIELDS.colour, ...draft.fields.colour },
        },
        suggested: draft.ai?.suggested ?? [],
        touched: draft.ai?.touched ?? [],
      });
      restore(draft.photos);
      // A job still waiting is polled again; one that ended stays ended (no second job).
      if (draft.ai?.job) resume(draft.ai.job);
      saveKey.current = draft.key;
      toast(copy.form.restored);
    }
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [restore, resume, toast]);

  // Suggestions start at three stored photos on the photos step, or on "التالي" (step 2) with at
  // least one, whichever comes first (2026-12-06), and only once for this form: photos added,
  // removed or moved later start nothing (only "جرّب تاني" does).
  useEffect(() => {
    if (!ready || finished.current || aiStatus !== 'idle') return;
    const ids = suggestionUploads(photos, step === 2);
    if (ids) void startSuggestions(ids);
  }, [ready, photos, step, aiStatus, startSuggestions]);

  useEffect(() => {
    if (!ready || finished.current) return;
    const stored = photos.filter((p) => p.status === 'done');
    const ai: DraftAi = { job, suggested, touched };
    if (hasInput(fields, stored)) saveDraft({ fields, photos: stored, key: saveKey.current, ai });
    else clearDraft();
  }, [ready, fields, photos, job, suggested, touched]);

  const dirty = hasInput(fields, photos);
  // A photo that arrives answers "ضيف صورة".
  const errors = photos.some((p) => p.status === 'done') ? { ...rawErrors, photos: undefined } : rawErrors;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (finished.current) return;
      e.preventDefault();
      e.returnValue = ''; // older browsers need it set; none shows our own text here
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = useCallback((patch: Partial<ProductFields>) => {
    setForm((r) => typed(r, patch));
    const cleared = Object.keys(patch).flatMap((k) => CLEARS[k as keyof ProductFields] ?? []);
    if (cleared.length)
      setErrors((e) =>
        Object.fromEntries(Object.entries(e).filter(([k]) => !cleared.includes(k as ProductField))),
      );
  }, []);

  /** "جرّب تاني": a new job; a tap with the session gone goes to login, as every P5 action does. */
  const retry = () =>
    void startSuggestions(firstUploads(photos)).then((why) => {
      if (why === 'login') router.push('/admin/login');
    });

  /** The Arabic as typed now (translationDraft: a ready colour's English name is fixed). */
  const translateAgain = () => {
    if (translation.status === 'waiting') return;
    englishAtTap.current = formEnglish(fields);
    void translation.translate({ draft: translationDraft(fields) }, 'again').then((why) => {
      if (why === 'login') router.push('/admin/login');
    });
  };

  const leave = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!dirty) return;
    e.preventDefault();
    void confirm(copy.form.unsavedLeave, copy.form.leave).then((yes) => {
      if (!yes) return;
      finished.current = true;
      clearDraft();
      router.push('/admin');
    });
  };

  const fail = (errs: FormErrors) => {
    setErrors(errs);
    setFocusTick((t) => t + 1);
  };

  // A tap while photos are still uploading waits for them (the buttons stay disabled), so a
  // slow photo is never left off the product (final review, Important #1).
  const submit = (mode: 'publish' | 'hidden') =>
    start(async () => {
      const settledPhotos = await settled();
      const input = toInput(fields, settledPhotos, systems);
      const checked = validateProductForm(input, mode);
      if (!checked.ok) {
        const errs = { ...checked.errors };
        if (!fields.systemKey) delete errs.range; // without a type there is no range yet to blame
        return fail(errs);
      }
      // Kept before sending: if the answer is lost, the next tap (or a reload) sends the same key.
      saveKey.current ??= newSaveKey();
      saveDraft({
        fields,
        photos: settledPhotos.filter((p) => p.status === 'done'),
        key: saveKey.current,
        ai: { job, suggested, touched },
      });
      let res: CreateResult;
      try {
        res = await createProductAction(input, mode, saveKey.current);
      } catch {
        toast(copy.toast.offline); // the request never arrived: everything stays on screen
        return;
      }
      if (res.ok) {
        finished.current = true;
        clearDraft();
        router.push(`/admin?${mode === 'publish' ? 'published' : 'saved'}=${res.code}`);
      } else if ('errors' in res) fail(res.errors);
      else if (res.reason === 'login') router.push('/admin/login');
      else toast(copy.toast.offline);
    });

  if (step === 1) {
    return (
      <>
        <AdminHeader
          title={copy.add.title}
          sub={copy.add.stepPhotos}
          back={{ href: '/admin', label: copy.add.cancel, onClick: leave }}
        />
        <div className={styles.progress} aria-hidden="true">
          <span className={styles.progressHalf} />
        </div>
        <PhotoStep
          uploads={uploads}
          nextHref={STEP_2}
          note={aiStatus === 'waiting' ? <SuggestionsPreparing /> : null}
        />
      </>
    );
  }
  return (
    <>
      <AdminHeader
        title={copy.add.title}
        sub={copy.add.stepDetails}
        back={{ href: STEP_1, label: copy.add.back }}
      />
      <div className={styles.progress} aria-hidden="true">
        <span className={styles.progressFull} />
      </div>
      <ProductForm
        mode="new"
        value={fields}
        onChange={change}
        types={types}
        systems={systems}
        onAddSystem={(s) => setSystems((all) => [...all, s])}
        errors={errors}
        focusTick={focusTick}
        onSubmit={submit}
        suggested={suggested}
        englishEnd={
          <>
            <TranslateAgain
              onTranslate={translateAgain}
              waiting={translation.status === 'waiting'}
              disabled={fields.nameAr.trim() === ''}
            />
            {/* One failed block on the screen: the suggestions' own, at the top, says it already. */}
            {translation.status === 'failed' && aiStatus !== 'failed' ? (
              <TranslationFailed onRetry={translateAgain} />
            ) : null}
          </>
        }
        top={
          <>
            {aiStatus === 'failed' ? (
              <SuggestionsFailed onRetry={retry} />
            ) : aiStatus === 'waiting' ? (
              <SuggestionsPreparing hint={false} />
            ) : suggested.some((f) => !ENGLISH_FIELDS.includes(f)) ? (
              <SuggestionsFilled />
            ) : null}
            {errors.photos ? (
              <p id="e-photos" tabIndex={-1} className={styles.fieldError}>
                {copy.error[errors.photos]}
              </p>
            ) : null}
          </>
        }
      >
        {aiStatus === 'failed' ? <EnglishLater /> : null}
        <div className={styles.saveBar}>
          <button type="submit" value="hidden" className={styles.saveHidden} disabled={pending}>
            {copy.add.saveHidden}
          </button>
          <button type="submit" value="publish" className={styles.publish} disabled={pending}>
            {copy.add.publish}
          </button>
        </div>
      </ProductForm>
    </>
  );
}
