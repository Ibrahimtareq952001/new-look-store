'use client';
/** Share this page (with the chosen colour): the phone's share sheet, else copy the link. */
import { useState } from 'react';
import { Icon } from '@/components/site/Icon';
import s from '@/components/site/site.module.css';
import p from './product.module.css';

export function ShareButton({ title, label, copied }: { title: string; label: string; copied: string }) {
  const [done, setDone] = useState(false);
  return (
    <>
      <button
        type="button"
        className={s.iconButton}
        aria-label={label}
        onClick={async () => {
          const url = window.location.href;
          if (navigator.share) {
            try {
              await navigator.share({ title, url });
            } catch {
              // Closing the share sheet is not an error.
            }
            return;
          }
          await navigator.clipboard?.writeText(url);
          setDone(true);
          setTimeout(() => setDone(false), 2500);
        }}
      >
        <Icon name="share" />
      </button>
      <span className={done ? p.toastOn : p.toast} aria-live="polite">
        {done ? copied : ''}
      </span>
    </>
  );
}
