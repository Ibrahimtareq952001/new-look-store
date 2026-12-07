'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { copy } from '@/lib/admin/copy';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { useConfirm } from '@/components/admin/ConfirmDialog';
import { BadImageIcon, RetryIcon } from '@/components/admin/icons';
import { useToast } from '@/components/admin/Toast';
import styles from '@/components/admin/add.module.css';
import { deleteImageAction, keepOriginalAction, restyleAction, type EditResult } from '../../actions';

type Props = {
  edit: string;
  name: string;
  colour: string;
  imageId: string;
  originalUrl: string;
  /** The rejected styled copy, through the admin-only route; null when none was kept. */
  rejectedUrl: string | null;
};

/**
 * The frozen StateBadImage board. Its example sentence is left out until NLK-98 (after launch).
 * The two photos sit side by side as on the board: "بعد المعالجة", the styled copy the colour check
 * rejected, in a crimson frame, then "الأصلية", the clean copy the site shows (Task 9b). A photo
 * with no rejected copy (an older one, or its copy failed to store) shows the original alone.
 */
export function BadImage({ edit, name, colour, imageId, originalUrl, rejectedUrl }: Props) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, start] = useTransition();

  /**
   * Each choice is saved, then back to the edit screen with "اتحفظ ✓", as a P5 photo edit.
   * `back`: the choice changes the photo even when it answers an error (a restyle with the worker or
   * the queue down leaves it FAILED, decision 2026-12-07), so it goes back to the edit screen then
   * too, where the photo shows as stored, with its "جرّب تاني".
   */
  const act = (call: () => Promise<EditResult>, back = false) =>
    start(async () => {
      let res: EditResult;
      try {
        res = await call();
      } catch {
        toast(copy.toast.offline);
        return;
      }
      if (res.ok) {
        toast(copy.toast.saved);
        router.replace(edit);
      } else if (res.reason === 'login') router.push('/admin/login');
      else {
        toast(copy.toast.offline);
        if (back) router.replace(edit);
      }
    });

  const remove = async () => {
    if (await confirm(`${copy.photo.delete}؟`)) act(() => deleteImageAction(imageId));
  };

  return (
    <>
      <AdminHeader
        title={name}
        sub={copy.styled.badSub(colour)}
        back={{ href: edit, label: copy.add.back }}
      />
      <main className={styles.bad}>
        <section role="status" className={styles.badAlert}>
          <div className={styles.badTitle}>
            <BadImageIcon />
            {copy.styled.badTitle}
          </div>
          <div className={styles.badBody}>{copy.styled.badBody}</div>
        </section>
        <section className={styles.badPhotos}>
          {rejectedUrl && (
            <figure className={styles.badFigure}>
              <div className={`${styles.badFrame} ${styles.badFrameRejected}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a private copy, served by the admin route */}
                <img src={rejectedUrl} alt={copy.styled.rejected} />
              </div>
              <figcaption className={styles.badCaption}>
                <b>{copy.styled.rejected}</b>
                <span>{copy.styled.rejectedHint}</span>
              </figcaption>
            </figure>
          )}
          <figure className={styles.badFigure}>
            <div className={styles.badFrame}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a preview from our own storage */}
              <img src={originalUrl} alt={copy.styled.original} />
            </div>
            <figcaption className={styles.badCaption}>
              <b>{copy.styled.original}</b>
              <span>{copy.styled.originalHint}</span>
            </figcaption>
          </figure>
        </section>
        <section className={styles.badActions}>
          <button
            type="button"
            className={styles.badKeep}
            disabled={pending}
            onClick={() => act(() => keepOriginalAction(imageId))}
          >
            {copy.styled.useOriginal}
          </button>
          <button
            type="button"
            className={styles.badRetry}
            disabled={pending}
            onClick={() => act(() => restyleAction(imageId), true)}
          >
            <RetryIcon />
            {copy.styled.restyle}
          </button>
          <button type="button" className={styles.badDelete} disabled={pending} onClick={() => void remove()}>
            {copy.styled.delete}
          </button>
        </section>
        <p className={styles.badNote}>{copy.styled.note}</p>
      </main>
    </>
  );
}
