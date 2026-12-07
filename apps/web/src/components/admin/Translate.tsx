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

/**
 * At the end of the English fields: always there, since the Arabic may change at any time. While the
 * translation is older than its Arabic (NLK-101) "الترجمة لسه صح" sits beside it (`confirm`), which
 * keeps the English as it is; it is off unless the screen shows the saved English of every stale
 * field (`canConfirm`, confirmable). Both in the one button style.
 */
export function TranslateAgain({
  onTranslate,
  waiting,
  disabled = false,
  confirm,
}: Props & { confirm?: { onConfirm: () => void; confirming: boolean; canConfirm: boolean } }) {
  return (
    <div className={styles.translateAgain}>
      <div className={styles.translateAgainRow}>
        <button
          type="button"
          className={styles.translateAgainButton}
          onClick={onTranslate}
          disabled={waiting || disabled || confirm?.confirming}
          aria-busy={waiting || undefined}
        >
          {copy.ai.translateAgain}
        </button>
        {confirm ? (
          <button
            type="button"
            className={styles.translateAgainButton}
            onClick={confirm.onConfirm}
            disabled={waiting || disabled || confirm.confirming || !confirm.canConfirm}
            aria-busy={confirm.confirming || undefined}
          >
            {copy.translation.confirm}
          </button>
        ) : null}
      </div>
      <p className={styles.translateHint}>{copy.ai.translateAgainHint}</p>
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
