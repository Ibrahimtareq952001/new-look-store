'use client';

import Link from 'next/link';
import type { ChangeEvent, ReactNode } from 'react';
import { copy } from '@/lib/admin/copy';
import { PhotoGrid } from './PhotoGrid';
import { PHOTO_ACCEPT as ACCEPT, type usePhotoUploads } from './usePhotoUploads';
import { useUploadStyles } from './useUploadStyles';
import styles from './add.module.css';

type Props = {
  uploads: ReturnType<typeof usePhotoUploads>;
  nextHref: string;
  /** Under the photos (P6: "بنجهّزلك الاسم والوصف…" while the suggestions are made). */
  note?: ReactNode;
};

/** Step 1 (AdminAddPhotos): take or pick photos; each one uploads as soon as it is chosen. */
export function PhotoStep({ uploads, nextHref, note }: Props) {
  const { photos, limitHit, add, retry, remove, move } = uploads;
  const shown = useUploadStyles(photos); // each photo with its "اتنضّفت" / "بتتنضّف…" tag (P6)
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) add(e.target.files);
    e.target.value = ''; // the same photo can be picked again after a delete
  };
  const ready = photos.filter((p) => p.status === 'done').length;
  return (
    <>
      <main className={styles.step}>
        <section className={styles.pickers}>
          <label className={styles.camera}>
            <input
              type="file"
              accept={ACCEPT}
              capture="environment"
              onChange={pick}
              className={styles.fileInput}
            />
            <CameraIcon />
            <span>{copy.add.takePhoto}</span>
          </label>
          <label className={styles.gallery}>
            <input type="file" accept={ACCEPT} multiple onChange={pick} className={styles.fileInput} />
            <UploadIcon />
            <span>{copy.add.pickPhotos}</span>
          </label>
        </section>

        {photos.length > 0 ? (
          <section className={styles.photosSection}>
            <p className={styles.photosHead}>{copy.add.photosCount(ready)}</p>
            <PhotoGrid photos={shown} onRetry={retry} onRemove={remove} onMove={move} />
          </section>
        ) : null}
        {limitHit ? (
          <p className={styles.fieldError} role="alert">
            {copy.photo.limit}
          </p>
        ) : null}
        {note}

        <section className={styles.tips}>
          <span className={styles.tipsTitle}>{copy.add.tipsTitle}</span>
          {copy.add.tips.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </section>
      </main>
      <div className={styles.bar}>
        {/* Always open: a product can be saved hidden before it has photos (plan Choice 3). */}
        <Link href={nextHref} className={styles.next}>
          {copy.add.next}
        </Link>
      </div>
    </>
  );
}

const svg = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

export function CameraIcon() {
  return (
    <svg {...svg} width={40} height={40} strokeWidth={1.6}>
      <path d="M5 7h1a2 2 0 0 0 2-2 1 1 0 0 1 1-1h6a1 1 0 0 1 1 1 2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  );
}

export function UploadIcon() {
  return (
    <svg {...svg} width={22} height={22} strokeWidth={2}>
      <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 9l5-5 5 5M12 4v12" />
    </svg>
  );
}
