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

type Props = { edit: string; name: string; colour: string; imageId: string; originalUrl: string };

/**
 * The frozen StateBadImage board. Its example sentence is left out until Ibrahim approves a line
 * that can be filled in (preflight B9), and so is the cleaned photo: a photo whose colour moved is
 * not kept (apps/worker, handleStyle), so only the clean copy, "الأصلية", is shown.
 */
export function BadImage({ edit, name, colour, imageId, originalUrl }: Props) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, start] = useTransition();

  /** Each choice is saved, then back to the edit screen with "اتحفظ ✓", as a P5 photo edit. */
  const act = (call: () => Promise<EditResult>) =>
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
      else toast(copy.toast.offline);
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
            onClick={() => act(() => restyleAction(imageId))}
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
