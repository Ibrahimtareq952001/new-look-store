'use client';

import Link from 'next/link';
import { copy } from '@/lib/admin/copy';
import { photoTag } from '@/lib/admin/styled';
import { CheckIcon } from './icons';
import type { Photo } from './usePhotoUploads';
import styles from './add.module.css';

type Props = {
  photos: Photo[];
  onRetry: (key: string) => void;
  onRemove: (key: string) => void;
  onMove: (key: string, to: number) => void;
  /**
   * The edit screen's photos (P6): "جرّب تاني" on a photo whose styling failed, and "جرّب المعالجة
   * تاني" on a photo whose clean copy was kept.
   */
  onRestyle?: (key: string) => void;
  /** The edit screen's photos: "استخدم الأصلية" on a cleaned photo (final review 2, Important 1). */
  onKeepOriginal?: (key: string) => void;
  /** The edit screen's photos: true while a photo's own button is on its way; that button is off. */
  busy?: (key: string) => boolean;
  /** The edit screen's photos (P6): StateBadImage for a photo whose colour moved. */
  badImageHref?: (key: string) => string;
};

type Step = 'earlier' | 'later' | 'cover';

/**
 * The photos in order; the first is the cover. Each stored photo has ↑ (one step nearer the
 * cover), ↓ (one step away) and, unless it is the cover, "خليها الغلاف" (NLK-70: buttons, not a
 * drag, so a finger can move a photo across rows; Ibrahim, 2026-12-06).
 */
export function PhotoGrid({
  photos,
  onRetry,
  onRemove,
  onMove,
  onRestyle,
  onKeepOriginal,
  badImageHref,
  busy = () => false,
}: Props) {
  const move = (key: string, to: number, step: Step) => {
    onMove(key, to);
    // Keep the focus on the photo that moved: on the same button, or the other arrow once that
    // one is off (↑ on the cover, ↓ on the last photo).
    requestAnimationFrame(() => {
      const buttons = [step, step === 'later' ? 'earlier' : 'later'].map((s) =>
        document.querySelector<HTMLButtonElement>(`[data-move="${key}:${s}"]`),
      );
      buttons.find((b) => b && !b.disabled)?.focus();
    });
  };

  // "صورة ١", "صورة ٢", … count only the photos that arrived.
  const number = new Map(photos.filter((p) => p.status === 'done').map((p, i) => [p.key, i + 1]));
  return (
    <ul className={styles.photos}>
      {photos.map((p, i) => {
        return (
          <li key={p.key} className={styles.photo}>
            <div
              className={i === 0 && p.status === 'done' ? `${styles.frame} ${styles.cover}` : styles.frame}
            >
              {p.status === 'done' ? (
                // eslint-disable-next-line @next/next/no-img-element -- a preview from our own storage
                <img src={p.previewUrl} alt={copy.add.photoAlt(number.get(p.key)!)} draggable={false} />
              ) : null}
              {p.status === 'uploading' ? (
                <span className={styles.uploading}>
                  {copy.photo.uploading}
                  <progress value={p.progress} max={1} aria-label={copy.photo.uploading} />
                </span>
              ) : null}
              {i === 0 && p.status === 'done' ? (
                <span className={styles.coverBadge}>{copy.add.cover}</span>
              ) : null}
              {p.status === 'done' ? <StyleTag photo={p} /> : null}
              {p.status !== 'uploading' ? (
                <button
                  type="button"
                  className={styles.remove}
                  aria-label={copy.photo.delete}
                  onClick={() => onRemove(p.key)}
                >
                  <span aria-hidden="true">×</span>
                </button>
              ) : null}
            </div>
            {p.status === 'failed' ? (
              <div className={styles.photoError} role="alert">
                <span>
                  {p.error === 'tooBig'
                    ? copy.photo.tooBig
                    : p.error === 'type'
                      ? copy.photo.type
                      : copy.photo.failed}
                </span>
                {p.error === 'failed' ? (
                  <button type="button" className={styles.retry} onClick={() => onRetry(p.key)}>
                    {copy.photo.retry}
                  </button>
                ) : null}
              </div>
            ) : null}
            {p.status === 'done' ? (
              <>
                <div className={styles.order}>
                  <button
                    type="button"
                    className={styles.move}
                    data-move={`${p.key}:earlier`}
                    aria-label={copy.photo.earlier(number.get(p.key)!)}
                    disabled={i === 0}
                    onClick={() => move(p.key, i - 1, 'earlier')}
                  >
                    <span aria-hidden="true">↑</span>
                  </button>
                  <button
                    type="button"
                    className={styles.move}
                    data-move={`${p.key}:later`}
                    aria-label={copy.photo.later(number.get(p.key)!)}
                    disabled={photos[i + 1]?.status !== 'done'}
                    onClick={() => move(p.key, i + 1, 'later')}
                  >
                    <span aria-hidden="true">↓</span>
                  </button>
                </div>
                {i > 0 ? (
                  <button
                    type="button"
                    className={styles.makeCover}
                    data-move={`${p.key}:cover`}
                    onClick={() => move(p.key, 0, 'cover')}
                  >
                    {copy.photo.makeCover}
                  </button>
                ) : null}
                {/* After ↑ ↓ and "خليها الغلاف", so they stay where they are (NLK-70). One per state. */}
                {onRestyle && p.styleStatus === 'FAILED' ? (
                  <button
                    type="button"
                    className={styles.retry}
                    disabled={busy(p.key)}
                    onClick={() => onRestyle(p.key)}
                  >
                    {copy.photo.retry}
                  </button>
                ) : null}
                {onKeepOriginal && p.styleStatus === 'READY' && !p.useOriginal ? (
                  <button
                    type="button"
                    className={styles.retry}
                    disabled={busy(p.key)}
                    onClick={() => onKeepOriginal(p.key)}
                  >
                    {copy.styled.useOriginal}
                  </button>
                ) : null}
                {onRestyle &&
                p.useOriginal &&
                (p.styleStatus === 'READY' || p.styleStatus === 'COLOR_CHANGED') ? (
                  <button
                    type="button"
                    className={styles.retry}
                    disabled={busy(p.key)}
                    onClick={() => onRestyle(p.key)}
                  >
                    {copy.styled.restyle}
                  </button>
                ) : null}
                {badImageHref && p.styleStatus === 'COLOR_CHANGED' && !p.useOriginal ? (
                  <Link href={badImageHref(p.key)} className={styles.badLink}>
                    {copy.styled.badTitle}
                  </Link>
                ) : null}
              </>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** "اتنضّفت" / "صورة أصلية" / "بتتنضّف…" on the photo itself (AdminAddPhotos, P6). */
function StyleTag({ photo }: { photo: Photo }) {
  const tag = photoTag(photo);
  if (!tag) return null;
  return (
    <span className={tag === 'cleaned' ? `${styles.styleTag} ${styles.styleTagCleaned}` : styles.styleTag}>
      {tag === 'cleaned' ? <CheckIcon /> : null}
      {copy.styled.tag[tag]}
    </span>
  );
}
