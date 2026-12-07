/**
 * Translation on request (P6, Task 10), as on the frozen boards: AdminAddReview's "ترجم تاني من
 * العربي" with its line, and StateMissingTranslation's "ترجم الناقص". While a translation is on
 * its way the button is busy (aria-busy) and both are off; a failed one shows StateAIFailed's
 * block (TranslationFailed, its own line), whose "جرّب تاني" asks again.
 */
import { copy } from '@/lib/admin/copy';
import { SparklesIcon } from './icons';
import styles from './add.module.css';

type Props = { onTranslate: () => void; waiting: boolean; disabled?: boolean };

/** At the end of the English fields: always there, since the Arabic may change at any time. */
export function TranslateAgain({ onTranslate, waiting, disabled = false }: Props) {
  return (
    <div className={styles.translateAgain}>
      <button
        type="button"
        className={styles.translateAgainButton}
        onClick={onTranslate}
        disabled={waiting || disabled}
        aria-busy={waiting || undefined}
      >
        {copy.ai.translateAgain}
      </button>
      <p className={styles.translateHint}>{copy.ai.translateAgainHint}</p>
    </div>
  );
}

/**
 * In "العربي اتغيّر بعد الترجمة" (NLK-101): "ترجم تاني من العربي" and, beside it, "الترجمة لسه صح",
 * which keeps the English as it is. Both in the style of "ترجم الناقص". "الترجمة لسه صح" is off
 * unless the screen shows the saved English of every stale field (`canConfirm`, confirmable).
 */
export function TranslateStale({
  onTranslate,
  onConfirm,
  waiting,
  confirming,
  canConfirm,
}: Omit<Props, 'disabled'> & { onConfirm: () => void; confirming: boolean; canConfirm: boolean }) {
  return (
    <div className={styles.staleActions}>
      <button
        type="button"
        className={styles.aiRetry}
        onClick={onTranslate}
        disabled={waiting || confirming}
        aria-busy={waiting || undefined}
      >
        <SparklesIcon />
        {copy.ai.translateAgain}
      </button>
      <button
        type="button"
        className={styles.aiRetry}
        onClick={onConfirm}
        disabled={waiting || confirming || !canConfirm}
        aria-busy={confirming || undefined}
      >
        {copy.translation.confirm}
      </button>
    </div>
  );
}

/** In "الترجمة الإنجليزي ناقصة": fills only the empty English fields. */
export function TranslateMissing({ onTranslate, waiting, disabled = false }: Props) {
  return (
    <button
      type="button"
      className={styles.aiRetry}
      onClick={onTranslate}
      disabled={waiting || disabled}
      aria-busy={waiting || undefined}
    >
      <SparklesIcon />
      {copy.ai.translateMissing}
    </button>
  );
}
