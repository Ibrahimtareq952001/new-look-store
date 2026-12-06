'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { copy } from '@/lib/admin/copy';
import { NewSizeSystemDialog } from '@/components/admin/NewSizeSystemDialog';
import { useToast } from '@/components/admin/Toast';
import styles from '../settings.module.css';

type System = { key: string; nameAr: string; values: string[]; inUse: boolean };

/** The list and "+ نظام جديد", which opens the add form's "نظام تاني" dialog (Task 6). */
export function SizeSystems({ systems }: { systems: System[] }) {
  const [adding, setAdding] = useState(false);
  const toast = useToast();
  const router = useRouter();
  return (
    <>
      <ul className={styles.systems}>
        {systems.map((s) => (
          <li key={s.key} className={styles.system}>
            <span className={styles.systemName}>{s.nameAr}</span>
            <span dir="ltr" className={styles.systemValues}>
              {s.values.join(', ')}
            </span>
            {s.inUse ? <span className={styles.role}>{copy.sizes.inUse}</span> : null}
          </li>
        ))}
      </ul>
      <button type="button" className={styles.addAccount} onClick={() => setAdding(true)}>
        {copy.sizes.add}
      </button>
      <NewSizeSystemDialog
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={() => {
          setAdding(false);
          toast(copy.toast.saved);
          router.refresh();
        }}
      />
    </>
  );
}
