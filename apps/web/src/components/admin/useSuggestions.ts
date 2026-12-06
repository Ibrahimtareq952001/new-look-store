'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Suggestion } from '@newlook/core/ai';
import { startSuggestionsAction } from '@/app/admin/(app)/products/new/actions';
import { jobFromStart, watchJob, type SuggestJob } from '@/lib/admin/suggestions';

export type { SuggestJob };
export type SuggestStatus = 'idle' | SuggestJob['status'];

/**
 * One suggestion job at a time for a form (P6). `start` makes a job, at most one at once however
 * often it is called (a triple tap on "جرّب تاني" is one job), and answers 'login' when the session
 * is gone (a tap then goes to the login screen, as every P5 action does; the automatic start just
 * shows the failed state). The job is then polled until DONE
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

  const start = useCallback(async (uploadIds: string[]): Promise<'login' | undefined> => {
    if (busy.current) return undefined;
    busy.current = true;
    setStarting(true);
    let res: Awaited<ReturnType<typeof startSuggestionsAction>> | null = null;
    try {
      res = await startSuggestionsAction(uploadIds);
    } catch {
      // Offline: the failed state, with its retry.
    }
    const { job: next, login } = jobFromStart(res, Date.now());
    busy.current = false;
    setStarting(false);
    setJob(next);
    return login ? 'login' : undefined;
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
