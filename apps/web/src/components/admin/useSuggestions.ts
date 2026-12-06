'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Suggestion } from '@newlook/core/ai';
import { startSuggestionsAction } from '@/app/admin/(app)/products/new/actions';
import { watchJob } from '@/lib/admin/suggestions';

/** The form's suggestion job, as kept in the add screen's draft so a reload goes on waiting. */
export type SuggestJob = { id: string; startedAt: number; status: 'waiting' | 'done' | 'failed' };
export type SuggestStatus = 'idle' | SuggestJob['status'];

/**
 * One suggestion job at a time for a form (P6). `start` makes a job, at most one at once however
 * often it is called (a triple tap on "جرّب تاني" is one job); the job is then polled until DONE
 * (`onSuggestion`, once), FAILED, 150 s, or the form unmounts. Nothing here waits for the AI:
 * the form works the same whatever the job does.
 */
export function useSuggestions(onSuggestion: (s: Suggestion) => void) {
  const [job, setJob] = useState<SuggestJob | null>(null);
  const [starting, setStarting] = useState(false);
  const busy = useRef(false);
  const latest = useRef(onSuggestion);
  useEffect(() => {
    latest.current = onSuggestion;
  });

  const start = useCallback(async (uploadIds: string[]) => {
    if (busy.current) return;
    busy.current = true;
    setStarting(true);
    let next: SuggestJob = { id: '', startedAt: Date.now(), status: 'failed' };
    try {
      const res = await startSuggestionsAction(uploadIds);
      // No session, or photos that aren't stored any more: the failed state, with its retry.
      if (res.ok) next = { id: res.jobId, startedAt: Date.now(), status: 'waiting' };
    } catch {
      // Offline: the same.
    }
    busy.current = false;
    setStarting(false);
    setJob(next);
  }, []);

  useEffect(() => {
    if (job?.status !== 'waiting') return;
    return watchJob(job, {
      done: (s) => {
        latest.current(s);
        setJob({ ...job, status: 'done' });
      },
      failed: () => setJob({ ...job, status: 'failed' }),
    });
  }, [job]);

  const status: SuggestStatus = starting ? 'waiting' : (job?.status ?? 'idle');
  /** `resume`: a job from the draft (after a reload), polled again if it was still waiting. */
  return { job, status, start, resume: setJob };
}
