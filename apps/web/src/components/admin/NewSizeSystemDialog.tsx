'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { copy } from '@/lib/admin/copy';
import { createSizeSystemAction } from '@/app/admin/(app)/products/new/actions';
import type { SizeSystem } from './SizeSystemPicker';
import { useToast } from './Toast';
import adminStyles from './admin.module.css';
import styles from './add.module.css';

type Props = { open: boolean; onClose: () => void; onAdded: (s: SizeSystem) => void };

/** "نظام تاني": a name and the sizes in order, e.g. "28, 29, 30". */
export function NewSizeSystemDialog({ open, onClose, onAdded }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [values, setValues] = useState('');
  const [error, setError] = useState<'name' | 'values' | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const save = () =>
    start(async () => {
      let res: Awaited<ReturnType<typeof createSizeSystemAction>>;
      try {
        res = await createSizeSystemAction(name, values);
      } catch {
        toast(copy.toast.offline);
        return;
      }
      if (res.ok) {
        setName('');
        setValues('');
        setError(null);
        onAdded(res.system);
      } else if (res.reason === 'name' || res.reason === 'values') setError(res.reason);
      else if (res.reason === 'login') router.push('/admin/login');
      else toast(copy.toast.offline);
    });

  return (
    <dialog ref={dialog} className={adminStyles.dialog} onClose={onClose} aria-labelledby="new-system-title">
      <form
        method="dialog"
        className={styles.dialogForm}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <h2 id="new-system-title" className={styles.dialogTitle}>
          {copy.add.otherSystem}
        </h2>
        <label className={styles.field}>
          <span>{copy.sizes.name}</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={error === 'name' ? true : undefined}
            aria-describedby={error === 'name' ? 'e-system-name' : undefined}
          />
        </label>
        {error === 'name' ? (
          <p id="e-system-name" className={styles.fieldError}>
            {copy.sizes.nameMissing}
          </p>
        ) : null}
        <label className={styles.field}>
          <span>{copy.sizes.values}</span>
          <input
            type="text"
            dir="ltr"
            placeholder={copy.sizes.hint}
            value={values}
            onChange={(e) => setValues(e.target.value)}
            aria-invalid={error === 'values' ? true : undefined}
            aria-describedby={error === 'values' ? 'e-system-values' : undefined}
          />
        </label>
        {error === 'values' ? (
          <p id="e-system-values" className={styles.fieldError}>
            {copy.sizes.invalid}
          </p>
        ) : null}
        <div className={adminStyles.dialogButtons}>
          <button type="button" className={adminStyles.button} onClick={onClose}>
            {copy.add.cancel}
          </button>
          <button
            type="submit"
            className={`${adminStyles.button} ${adminStyles.buttonDark}`}
            disabled={pending}
          >
            {copy.sizes.save}
          </button>
        </div>
      </form>
    </dialog>
  );
}
