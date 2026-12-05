'use client';

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { copy } from '@/lib/admin/copy';
import styles from './admin.module.css';

type Ask = (question: string, yes?: string) => Promise<boolean>;

const ConfirmContext = createContext<Ask | null>(null);

/** `await confirm(question)` is true only when "امسح" (or the given yes) is pressed. */
export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error('useConfirm() needs <ConfirmProvider> (the admin layout has one)');
  return ask;
}

/** One native <dialog> for the whole admin: focus, Escape and the backdrop come for free. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const settle = useRef<((yes: boolean) => void) | null>(null);
  const [text, setText] = useState({ question: '', yes: copy.confirm.yes as string });

  const ask = useCallback<Ask>((question, yes = copy.confirm.yes) => {
    settle.current?.(false);
    setText({ question, yes });
    dialog.current?.showModal();
    return new Promise<boolean>((resolve) => {
      settle.current = resolve;
    });
  }, []);

  const answer = (yes: boolean) => {
    settle.current?.(yes);
    settle.current = null;
    dialog.current?.close();
  };

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <ConfirmDialog ref={dialog} question={text.question} yes={text.yes} onAnswer={answer} />
    </ConfirmContext.Provider>
  );
}

export function ConfirmDialog({
  ref,
  question,
  yes,
  onAnswer,
}: {
  ref: React.Ref<HTMLDialogElement>;
  question: string;
  yes: string;
  onAnswer: (yes: boolean) => void;
}) {
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="admin-confirm-text"
      // Escape or the browser closing it counts as "no".
      onClose={() => onAnswer(false)}
    >
      <p id="admin-confirm-text" className={styles.dialogText}>
        {question}
      </p>
      <div className={styles.dialogButtons}>
        <button
          type="button"
          className={`${styles.button} ${styles.buttonDanger}`}
          onClick={() => onAnswer(true)}
        >
          {yes}
        </button>
        <button type="button" className={styles.button} onClick={() => onAnswer(false)} autoFocus>
          {copy.confirm.no}
        </button>
      </div>
    </dialog>
  );
}
