'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { logWalkInAction, undoWalkInAction } from '@/app/admin/(app)/actions';
import { copy } from '@/lib/admin/copy';
import { useToast } from './Toast';
import { WalkInIcon } from './icons';
import styles from './admin.module.css';

/** How long "تراجع" stays on screen: 10 seconds (approved plan). The server allows 10 minutes. */
const UNDO_MS = 10_000;

/** "زبون جه من النت": one tap per customer who came because of the site, with an undo. */
export function WalkInButton({ today: initial }: { today: number }) {
  const [today, setToday] = useState(initial);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const router = useRouter();

  const failed = (reason: 'login' | 'error') =>
    reason === 'login' ? router.push('/admin/login') : toast(copy.toast.offline);

  const undo = (id: string) =>
    startTransition(async () => {
      const r = await undoWalkInAction(id).catch(() => ({ ok: false as const, reason: 'error' as const }));
      if (r.ok) setToday(r.today);
      else failed(r.reason);
    });

  const log = () =>
    startTransition(async () => {
      const r = await logWalkInAction().catch(() => ({ ok: false as const, reason: 'error' as const }));
      if (!r.ok) return failed(r.reason);
      setToday(r.today);
      toast(copy.toast.walkIn, { label: copy.toast.undo, onClick: () => undo(r.id) }, UNDO_MS);
    });

  // Disabled while saving: a double tap is one customer, not two.
  return (
    <button type="button" className={styles.walkIn} onClick={log} disabled={pending}>
      <span className={styles.walkInLabel}>
        <WalkInIcon />
        {copy.list.walkIn}
      </span>
      <span className={styles.walkInCount}>{copy.list.walkInToday(today)}</span>
    </button>
  );
}
