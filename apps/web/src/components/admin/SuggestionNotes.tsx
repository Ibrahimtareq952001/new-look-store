/**
 * What the add screens show about suggestions (P6), as on the frozen boards: AdminAddPhotos'
 * "بنجهّزلك…", AdminAddReview's banner and "اقتراح" tags, and StateAIFailed's block. Each note
 * is a polite live region (role="status"), so a screen reader hears it when it appears.
 */
import { copy } from '@/lib/admin/copy';
import { AlertIcon, RetryIcon, SparkleIcon } from './icons';
import styles from './add.module.css';

/**
 * "اقتراح" beside a field's label. Text, not only colour; the field reads it as its description
 * (aria-describedby this id), so it is not part of the field's name.
 */
export function SuggestedTag({ id }: { id: string }) {
  return (
    <span id={id} className={styles.tag} aria-hidden="true">
      {copy.ai.tag}
    </span>
  );
}

/**
 * While the job runs. Step 1: carry on, the suggestions show on the next step. Step 2 (`hint`
 * false, Ibrahim 2026-12-06): the title only, since the hint's "the next step" is wrong there.
 */
export function SuggestionsPreparing({ hint = true }: { hint?: boolean }) {
  return (
    <section role="status" className={styles.aiNote}>
      <SparkleIcon />
      <span className={styles.aiNoteText}>
        <span className={styles.aiNoteTitle}>{copy.ai.preparing}</span>
        {hint ? <span className={styles.aiNoteHint}>{copy.ai.preparingHint}</span> : null}
      </span>
    </section>
  );
}

/** Step 2, once a suggestion filled at least one field. */
export function SuggestionsFilled() {
  const [before, after] = copy.ai.filled;
  return (
    <section role="status" className={styles.aiBanner}>
      <SparkleIcon />
      <span>
        {before} <b className={styles.aiBannerTag}>{copy.ai.tag}</b> {after}
      </span>
    </section>
  );
}

/** StateAIFailed: the form stays as it is; "جرّب تاني" starts one new job. */
export function SuggestionsFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <section role="status" className={styles.aiFailed}>
      <span className={styles.aiFailedTitle}>
        <AlertIcon />
        {copy.ai.failedTitle}
      </span>
      <span className={styles.aiFailedBody}>{copy.ai.failedBody}</span>
      <button type="button" className={styles.aiRetry} onClick={onRetry}>
        <RetryIcon />
        {copy.ai.retry}
      </button>
    </section>
  );
}

/**
 * A failed translation: the same block as StateAIFailed, but its own one line (approved
 * 2026-12-06), since the suggestions' words are about photos. "جرّب تاني" asks again.
 */
export function TranslationFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <section role="status" className={styles.aiFailed}>
      <span className={styles.aiFailedTitle}>
        <AlertIcon />
        {copy.ai.translationFailed}
      </span>
      <button type="button" className={styles.aiRetry} onClick={onRetry}>
        <RetryIcon />
        {copy.ai.retry}
      </button>
    </section>
  );
}

/** StateAIFailed's line about the English version, at the end of the form. */
export function EnglishLater() {
  return <p className={styles.note}>{copy.ai.englishLater}</p>;
}
