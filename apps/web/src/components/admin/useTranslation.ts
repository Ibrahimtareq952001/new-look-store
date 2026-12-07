'use client';

import { useCallback, useRef, useState } from 'react';
import { AI_RUNNING_LIMIT_MS, type AiTranslation } from '@newlook/core/ai';
import { startTranslationAction } from '@/app/admin/(app)/products/new/actions';
import { asTranslation, type TranslateMode, type TranslationSource } from '@/lib/admin/translation';
import { useAiJob } from './useAiJob';

/**
 * A screen's translation job (P6, Task 10), polled like the suggestions (useAiJob). `translate`
 * starts one for a source and a mode, unless one is already on its way; `onTranslation` gets it,
 * with the mode it was asked in, once it is DONE. A failed or timed-out one calls nothing: every
 * field stays as it was, and `status` is 'failed'. `mode` is the last one asked, for "جرّب تاني".
 */
export function useTranslation(onTranslation: (t: AiTranslation, mode: TranslateMode) => void) {
  const mode = useRef<TranslateMode>('again');
  const [lastMode, setLastMode] = useState<TranslateMode>('again');
  const job = useAiJob(
    startTranslationAction,
    asTranslation,
    (t) => onTranslation(t, mode.current),
    AI_RUNNING_LIMIT_MS.TRANSLATE,
  );
  const { status, start } = job;
  const translate = useCallback(
    (source: TranslationSource, m: TranslateMode) => {
      if (status === 'waiting') return Promise.resolve(undefined);
      mode.current = m;
      setLastMode(m);
      return start(source);
    },
    [status, start],
  );
  return { status, translate, mode: lastMode };
}
