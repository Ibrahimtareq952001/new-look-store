'use client';

import { useOptimistic, useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setSizeAction, type ActionResult } from '@/app/admin/(app)/actions';
import { copy } from '@/lib/admin/copy';
import { useToast } from './Toast';
import styles from './admin.module.css';

/**
 * One size of one colour. A tap shows the new state at once and saves it; a failed save puts
 * the old state back and says so. Quick taps each send the state the person asked for, so the
 * last tap wins.
 */
export function SizeButton({
  variantId,
  size,
  available,
}: {
  variantId: string;
  size: string;
  available: boolean;
}) {
  const [shown, show] = useOptimistic(available);
  const [, startTransition] = useTransition();
  // What the last tap asked for, until every save in flight is done (two taps can come before
  // React has drawn the first).
  const wanted = useRef<boolean | null>(null);
  const inFlight = useRef(0);
  const toast = useToast();
  const router = useRouter();

  const tap = () => {
    const want = !(wanted.current ?? shown);
    wanted.current = want;
    inFlight.current += 1;
    startTransition(async () => {
      show(want);
      let result: ActionResult;
      try {
        result = await setSizeAction(variantId, size, want);
      } catch {
        result = { ok: false, reason: 'error' }; // offline, or the server didn't answer
      }
      inFlight.current -= 1;
      if (inFlight.current === 0) wanted.current = null;
      if (!result.ok) {
        if (result.reason === 'login') router.push('/admin/login');
        else toast(copy.toast.offline);
      }
    });
  };

  const closed = !shown;
  return (
    <button
      type="button"
      className={styles.size}
      aria-pressed={closed}
      aria-label={closed ? copy.list.sizeClosed(size) : copy.list.sizeAvailable(size)}
      onClick={tap}
    >
      {size}
    </button>
  );
}
