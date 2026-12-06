'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ChangeEvent } from 'react';
import { copy } from '@/lib/admin/copy';
import {
  addImagesAction,
  deleteImageAction,
  deleteVariantAction,
  reorderImagesAction,
  type EditResult,
} from '@/app/admin/(app)/products/[code]/actions';
import { useConfirm } from './ConfirmDialog';
import { PhotoGrid } from './PhotoGrid';
import { UploadIcon } from './PhotoStep';
import { useToast } from './Toast';
import { PHOTO_ACCEPT, usePhotoUploads, type Photo } from './usePhotoUploads';
import styles from './add.module.css';

export type EditColour = {
  id: string;
  nameAr: string;
  nameEn: string | null;
  hex: string;
  images: { id: string; previewUrl: string }[];
};

/** "الألوان والصور" on the edit screen: each colour with its photos, then "+ لون جديد". */
export function ColoursSection({ code, colours }: { code: string; colours: EditColour[] }) {
  return (
    <section className={styles.colours} aria-labelledby="colours-title">
      <div className={styles.coloursHead}>
        <h2 id="colours-title" className={styles.sectionTitle}>
          {copy.edit.colours}
        </h2>
        <Link href={`/admin/products/${code}/colours/new`} className={styles.addColourLink}>
          {copy.edit.addColour}
        </Link>
      </div>
      {colours.map((c) => (
        <ColourCard key={c.id} colour={c} canDelete={colours.length > 1} />
      ))}
    </section>
  );
}

/** Answers that need the person: log in again, too many photos, or "try again". */
function useAnswer() {
  const router = useRouter();
  const toast = useToast();
  return async (call: () => Promise<EditResult>): Promise<boolean> => {
    let res: EditResult;
    try {
      res = await call();
    } catch {
      toast(copy.toast.offline);
      return false;
    }
    if (res.ok) return true;
    if (res.reason === 'login') router.push('/admin/login');
    else toast(res.reason === 'limit' ? copy.photo.limit : copy.toast.offline);
    return false;
  };
}

function ColourCard({ colour: c, canDelete }: { colour: EditColour; canDelete: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const answer = useAnswer();
  /** The order shown while a reorder is on its way; null is the stored order. */
  const [order, setOrder] = useState<string[] | null>(null);
  const saving = useRef<ReturnType<typeof setTimeout>>(undefined);

  const uploads = usePhotoUploads(async (photo) => {
    // Each photo joins the colour as soon as it is stored, then shows as one of its photos.
    const joined = await answer(() => addImagesAction(c.id, [photo.id!]));
    if (joined) router.refresh();
    return joined;
  });

  const stored = order
    ? [
        ...order.flatMap((id) => c.images.filter((i) => i.id === id)),
        ...c.images.filter((i) => !order.includes(i.id)),
      ]
    : c.images;
  const photos: Photo[] = [
    ...stored.map((i) => ({
      key: i.id,
      status: 'done' as const,
      progress: 1,
      id: i.id,
      previewUrl: i.previewUrl,
    })),
    ...uploads.photos,
  ];
  const isStored = (key: string) => c.images.some((i) => i.id === key);

  const move = (key: string, to: number) => {
    if (!isStored(key) || to >= stored.length) return; // only stored photos have a place yet
    const ids = stored.map((i) => i.id).filter((id) => id !== key);
    ids.splice(to, 0, key);
    setOrder(ids);
    // One save after the last of a few quick taps on ↑ ↓, not one per tap.
    clearTimeout(saving.current);
    saving.current = setTimeout(() => {
      void answer(() => reorderImagesAction(c.id, ids)).then((ok) =>
        ok ? router.refresh() : setOrder(null),
      );
    }, 500);
  };

  const remove = async (key: string) => {
    if (!isStored(key)) return uploads.remove(key);
    if (!(await confirm(`${copy.photo.delete}؟`))) return;
    if (await answer(() => deleteImageAction(key))) {
      setOrder(null);
      toast(copy.toast.saved);
      router.refresh();
    }
  };

  const deleteColour = async () => {
    if (!(await confirm(copy.edit.deleteColourConfirm(c.nameAr)))) return;
    if (await answer(() => deleteVariantAction(c.id))) {
      toast(copy.toast.saved);
      router.refresh();
    }
  };

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) uploads.add(e.target.files);
    e.target.value = '';
  };

  return (
    <section className={styles.colourCard} aria-labelledby={`colour-${c.id}`}>
      <h3 id={`colour-${c.id}`} className={styles.colourTitle}>
        <span className={styles.dotSmall} style={{ backgroundColor: c.hex }} aria-hidden="true" />
        {c.nameAr}
      </h3>
      {photos.length > 0 ? (
        <PhotoGrid photos={photos} onRetry={uploads.retry} onRemove={(k) => void remove(k)} onMove={move} />
      ) : null}
      {uploads.limitHit ? (
        <p className={styles.fieldError} role="alert">
          {copy.photo.limit}
        </p>
      ) : null}
      <label className={styles.gallery}>
        <input type="file" accept={PHOTO_ACCEPT} multiple onChange={pick} className={styles.fileInput} />
        <UploadIcon />
        <span>{copy.addColour.morePhotos}</span>
      </label>
      {canDelete ? (
        <button type="button" className={styles.deleteColour} onClick={() => void deleteColour()}>
          {copy.edit.deleteColour}
        </button>
      ) : null}
    </section>
  );
}
