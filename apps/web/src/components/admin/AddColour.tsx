'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useTransition, type ChangeEvent, type FormEvent } from 'react';
import type { FormField, Suggestion } from '@newlook/core/ai';
import { copy, digits } from '@/lib/admin/copy';
import { settledUploads, suggestColourName } from '@/lib/admin/suggestions';
import { addVariantAction } from '@/app/admin/(app)/products/[code]/actions';
import { AdminHeader } from './AdminHeader';
import { ColourPicker, type Colour } from './ColourPicker';
import { PhotoGrid } from './PhotoGrid';
import { CameraIcon } from './PhotoStep';
import { useToast } from './Toast';
import { PHOTO_ACCEPT, usePhotoUploads } from './usePhotoUploads';
import { useUploadStyles } from './useUploadStyles';
import { useSuggestions } from './useSuggestions';
import styles from './add.module.css';
import { newSaveKey } from '@/lib/admin/save-key';

type Props = {
  code: string;
  name: string;
  existing: { id: string; nameAr: string; hex: string }[];
  /** The product's sizes, from its range: the new colour gets these. */
  sizes: string[];
};

/** The colour as typed, whether its name is a suggestion nobody changed, and what was changed. */
type ColourState = { colour: Colour; suggested: boolean; touched: FormField[] };

/**
 * The frozen "لون جديد" screen: photos, the colour, and which of the product's sizes are in. Its
 * photos also make a suggestion (P6), and only the colour's Arabic name is taken from it.
 */
export function AddColour({ code, name, existing, sizes }: Props) {
  const router = useRouter();
  const toast = useToast();
  const uploads = usePhotoUploads();
  const shownPhotos = useUploadStyles(uploads.photos); // with their cleaning tags (P6)
  const [state, setState] = useState<ColourState>({
    colour: { nameAr: '', nameEn: '', hex: '' },
    suggested: false,
    touched: [],
  });
  const { colour } = state;
  const { status: aiStatus, start: startSuggestions } = useSuggestions(
    useCallback(
      (s: Suggestion) =>
        setState((st) => {
          const r = suggestColourName(st.colour, s, st.touched);
          return { ...st, colour: r.colour, suggested: st.suggested || r.suggested };
        }),
      [],
    ),
  );
  /** The person's change: a name they change is theirs from now on; a new Arabic one loses its tag. */
  const setColour = (next: Colour) =>
    setState((st) => {
      const changed: FormField[] = [];
      if (next.nameAr !== st.colour.nameAr) changed.push('colorNameAr');
      if (next.nameEn !== st.colour.nameEn) changed.push('colorNameEn');
      return {
        colour: next,
        suggested: st.suggested && !changed.includes('colorNameAr'),
        touched: [...new Set([...st.touched, ...changed])],
      };
    });
  const [closed, setClosed] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  /** One key for this screen's save: a retry after a lost answer doesn't add the colour twice. */
  const [saveKey] = useState(newSaveKey);

  // One job, once the uploads settle; later photos start nothing. This screen has no "التالي", so
  // the add form's start at three photos (2026-12-06) is not used here: a colour's name needs one.
  useEffect(() => {
    if (aiStatus !== 'idle') return;
    const ids = settledUploads(uploads.photos);
    if (ids) void startSuggestions(ids);
  }, [uploads.photos, aiStatus, startSuggestions]);

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) uploads.add(e.target.files);
    e.target.value = '';
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (colour.nameAr.trim() === '' || colour.hex === '') {
      setError(true);
      document.getElementById('f-colour')?.focus();
      return;
    }
    start(async () => {
      // Photos still uploading are waited for, so none is left off the colour.
      const uploadIds = (await uploads.settled()).flatMap((p) => (p.status === 'done' && p.id ? [p.id] : []));
      let res: Awaited<ReturnType<typeof addVariantAction>>;
      try {
        res = await addVariantAction(
          code,
          {
            colour,
            uploadIds,
            available: sizes.filter((s) => !closed.includes(s)),
          },
          saveKey,
        );
      } catch {
        toast(copy.toast.offline);
        return;
      }
      if (res.ok) router.push(`/admin?saved=${code}`);
      else if ('errors' in res) setError(true);
      else if (res.reason === 'login') router.push('/admin/login');
      else toast(res.reason === 'limit' ? copy.photo.limit : copy.toast.offline);
    });
  };

  return (
    <>
      <AdminHeader
        title={copy.addColour.title}
        sub={copy.addColour.sub(name, code)}
        back={{ href: '/admin', label: copy.addColour.back }}
      />
      <main className={styles.step}>
        <section className={styles.block}>
          <p className={styles.blockTitle}>{copy.addColour.existing}</p>
          <ul className={styles.existing}>
            {existing.map((c) => (
              <li key={c.id}>
                <span className={styles.dotSmall} style={{ backgroundColor: c.hex }} aria-hidden="true" />
                {c.nameAr}
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.block}>
          <p className={styles.blockTitle}>{copy.addColour.photos}</p>
          {uploads.photos.length > 0 ? (
            <PhotoGrid
              photos={shownPhotos}
              onRetry={uploads.retry}
              onRemove={uploads.remove}
              onMove={uploads.move}
            />
          ) : null}
          {uploads.limitHit ? (
            <p className={styles.fieldError} role="alert">
              {copy.photo.limit}
            </p>
          ) : null}
          <label className={styles.gallery}>
            <input type="file" accept={PHOTO_ACCEPT} multiple onChange={pick} className={styles.fileInput} />
            <CameraIcon />
            <span>{copy.addColour.morePhotos}</span>
          </label>
        </section>

        <form id="add-colour" className={styles.blockForm} onSubmit={submit} noValidate>
          <ColourPicker
            label={copy.addColour.name}
            value={colour}
            suggested={state.suggested}
            onChange={(c) => {
              setColour(c);
              setError(false);
            }}
            error={error ? copy.error.colour : undefined}
          />
          <fieldset className={styles.group}>
            <legend className={styles.legend}>
              {copy.addColour.available(digits(sizes[0] ?? ''), digits(sizes.at(-1) ?? ''))}
            </legend>
            <div className={styles.sizeGrid}>
              {sizes.map((size) => {
                const open = !closed.includes(size);
                return (
                  <button
                    key={size}
                    type="button"
                    aria-pressed={open}
                    className={styles.sizeButton}
                    onClick={() => setClosed((c) => (open ? [...c, size] : c.filter((s) => s !== size)))}
                  >
                    {size}
                  </button>
                );
              })}
            </div>
            <p className={styles.note}>{copy.addColour.sizesFromProduct}</p>
          </fieldset>
        </form>
      </main>
      <div className={styles.bar}>
        <button type="submit" form="add-colour" className={styles.next} disabled={pending}>
          {copy.addColour.submit}
        </button>
      </div>
    </>
  );
}
