'use client';

import { AI_RUNNING_LIMIT_MS, type Suggestion } from '@newlook/core/ai';
import { startSuggestionsAction } from '@/app/admin/(app)/products/new/actions';
import { asSuggestion, type SuggestJob } from '@/lib/admin/suggestions';
import { useAiJob, type JobStatus } from './useAiJob';

export type { SuggestJob };
export type SuggestStatus = JobStatus;

/**
 * The add screens' suggestion job (P6): `start(uploadIds)` makes one, at most one at once, and
 * answers 'login' when the session is gone (a tap then goes to login; the automatic start just
 * shows the failed state). `onSuggestion` gets it once it is DONE (useAiJob).
 */
export function useSuggestions(onSuggestion: (s: Suggestion) => void) {
  return useAiJob(startSuggestionsAction, asSuggestion, onSuggestion, AI_RUNNING_LIMIT_MS.SUGGEST);
}
