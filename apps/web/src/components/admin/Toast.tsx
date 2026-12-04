'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import styles from './admin.module.css';

type ToastAction = { label: string; onClick: () => void };
type Shown = { id: number; text: string; action?: ToastAction; ms: number };
type Show = (text: string, action?: ToastAction, ms?: number) => void;

const ToastContext = createContext<Show | null>(null);

/** `show(text, action?, ms = 4000)`: one message at a time, a new one replaces the old. */
export function useToast(): Show {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast() needs <ToastProvider> (the admin layout has one)');
  return show;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const next = useRef(0);
  const show = useCallback<Show>((text, action, ms = 4000) => {
    next.current += 1;
    setShown({ id: next.current, text, action, ms });
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <Toast shown={shown} onDone={() => setShown(null)} />
    </ToastContext.Provider>
  );
}

/** The live region is always in the page, so screen readers hear what appears in it. */
function Toast({ shown, onDone }: { shown: Shown | null; onDone: () => void }) {
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(onDone, shown.ms);
    return () => clearTimeout(timer);
  }, [shown, onDone]);
  return (
    <div className={styles.toastRegion} role="status" aria-live="polite">
      {shown ? (
        <div key={shown.id} className={styles.toast}>
          <span>{shown.text}</span>
          {shown.action ? (
            <button
              type="button"
              className={styles.toastAction}
              onClick={() => {
                shown.action!.onClick();
                onDone();
              }}
            >
              {shown.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
