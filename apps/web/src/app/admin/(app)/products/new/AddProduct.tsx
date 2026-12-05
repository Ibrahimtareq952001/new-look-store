'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition, type MouseEvent } from 'react';
import { validateProductForm, type ProductField, type ProductFormInput } from '@newlook/core/admin';
import { copy } from '@/lib/admin/copy';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { useConfirm } from '@/components/admin/ConfirmDialog';
import { PhotoStep } from '@/components/admin/PhotoStep';
import {
  EMPTY_FIELDS,
  ProductForm,
  type FormErrors,
  type ProductFields,
  type ProductType,
} from '@/components/admin/ProductForm';
import { rangeSizes, type SizeSystem } from '@/components/admin/SizeSystemPicker';
import { useToast } from '@/components/admin/Toast';
import { clearDraft, loadDraft, saveDraft } from '@/components/admin/draft';
import { newSaveKey } from '@/lib/admin/save-key';
import { usePhotoUploads, type Photo } from '@/components/admin/usePhotoUploads';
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
  const [fields, setFields] = useState<ProductFields>(EMPTY_FIELDS);
  const [systems, setSystems] = useState(firstSystems);
  const [rawErrors, setErrors] = useState<FormErrors>({});
  const [focusTick, setFocusTick] = useState(0);
  const [ready, setReady] = useState(false);
  const [pending, start] = useTransition();
  /** Saved or left on purpose: no draft and no "leave?" from here on. */
  const finished = useRef(false);
  /** The save key, made at the first tap and kept with the draft until a save succeeds. */
  const saveKey = useRef<string | undefined>(undefined);

  useEffect(() => {
    const draft = loadDraft();
    // Restoring after hydration (sessionStorage doesn't exist on the server): one setState, once.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (draft && hasInput({ ...EMPTY_FIELDS, ...draft.fields }, draft.photos)) {
      setFields({
        ...EMPTY_FIELDS,
        ...draft.fields,
        colour: { ...EMPTY_FIELDS.colour, ...draft.fields.colour },
      });
      restore(draft.photos);
      saveKey.current = draft.key;
      toast(copy.form.restored);
    }
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [restore, toast]);

  useEffect(() => {
    if (!ready || finished.current) return;
    const stored = photos.filter((p) => p.status === 'done');
    if (hasInput(fields, stored)) saveDraft({ fields, photos: stored, key: saveKey.current });
    else clearDraft();
  }, [ready, fields, photos]);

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
    setFields((f) => ({ ...f, ...patch }));
    const cleared = Object.keys(patch).flatMap((k) => CLEARS[k as keyof ProductFields] ?? []);
    if (cleared.length)
      setErrors((e) =>
        Object.fromEntries(Object.entries(e).filter(([k]) => !cleared.includes(k as ProductField))),
      );
  }, []);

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
      saveDraft({ fields, photos: settledPhotos.filter((p) => p.status === 'done'), key: saveKey.current });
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
        <PhotoStep uploads={uploads} nextHref={STEP_2} />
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
        top={
          errors.photos ? (
            <p id="e-photos" tabIndex={-1} className={styles.fieldError}>
              {copy.error[errors.photos]}
            </p>
          ) : null
        }
      >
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
