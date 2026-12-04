'use client';
/**
 * Share this page (with the chosen colour): the phone's share sheet, else copy the link. "Link
 * copied" shows only once the clipboard took it; when it can't (no clipboard, or the browser said
 * no), the link shows in a box, selected, to copy by hand.
 */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/site/Icon';
import s from '@/components/site/site.module.css';
import p from './product.module.css';

type Props = { title: string; label: string; copied: string; copyLabel: string; close: string };

export function ShareButton({ title, label, copied, copyLabel, close }: Props) {
  const [done, setDone] = useState(false);
  const [manual, setManual] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (manual === null) return;
    box.current?.focus();
    box.current?.select();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setManual(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [manual]);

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
          try {
            if (!navigator.clipboard) throw new Error('no clipboard');
            await navigator.clipboard.writeText(url);
          } catch {
            setManual(url);
            return;
          }
          setManual(null);
          setDone(true);
          setTimeout(() => setDone(false), 2500);
        }}
      >
        <Icon name="share" />
      </button>
      <span className={done ? p.toastOn : p.toast} aria-live="polite">
        {done ? copied : ''}
      </span>
      {manual !== null && (
        <div className={p.copyPanel}>
          <label className={p.copyLabel}>
            {copyLabel}
            <input ref={box} className={p.copyBox} type="text" readOnly value={manual} dir="ltr" />
          </label>
          <button type="button" className={p.copyClose} onClick={() => setManual(null)}>
            {close}
          </button>
        </div>
      )}
    </>
  );
}
