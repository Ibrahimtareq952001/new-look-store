'use client';

import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { copy } from '@/lib/admin/copy';
import type { Photo } from './usePhotoUploads';
import styles from './add.module.css';

type Props = {
  photos: Photo[];
  onRetry: (key: string) => void;
  onRemove: (key: string) => void;
  onMove: (key: string, to: number) => void;
};

/**
 * The photos in order; the first is the cover. Drag a photo (pointer events, so a finger works)
 * or focus it and use the arrow keys to move it. In a right-to-left grid, ← moves it later.
 */
export function PhotoGrid({ photos, onRetry, onRemove, onMove }: Props) {
  const dragging = useRef<string | null>(null);

  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>, key: string, index: number) => {
    const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    if (step === 0 || e.target !== e.currentTarget) return;
    e.preventDefault();
    onMove(key, index + step);
    // Keep the focus on the photo that moved.
    requestAnimationFrame(() =>
      (document.querySelector(`[data-photo="${key}"]`) as HTMLElement | null)?.focus(),
    );
  };

  const onPointerMove = (e: PointerEvent<HTMLUListElement>) => {
    const key = dragging.current;
    if (!key) return;
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-photo]');
    const to = over ? photos.findIndex((p) => p.key === over.dataset.photo) : -1;
    if (to >= 0 && photos[to]!.key !== key) onMove(key, to);
  };
  const stop = () => {
    dragging.current = null;
  };

  // "صورة ١", "صورة ٢", … count only the photos that arrived.
  const number = new Map(photos.filter((p) => p.status === 'done').map((p, i) => [p.key, i + 1]));
  return (
    <ul className={styles.photos} onPointerMove={onPointerMove} onPointerUp={stop} onPointerCancel={stop}>
      {photos.map((p, i) => {
        return (
          <li
            key={p.key}
            data-photo={p.key}
            className={styles.photo}
            tabIndex={p.status === 'done' ? 0 : -1}
            aria-roledescription={p.status === 'done' ? 'صورة تتحرك' : undefined}
            onKeyDown={(e) => onKeyDown(e, p.key, i)}
            onPointerDown={(e) => {
              if (p.status !== 'done' || (e.target as HTMLElement).closest('button')) return;
              dragging.current = p.key;
              (e.currentTarget.parentElement as HTMLElement).setPointerCapture?.(e.pointerId);
            }}
          >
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
          </li>
        );
      })}
    </ul>
  );
}
