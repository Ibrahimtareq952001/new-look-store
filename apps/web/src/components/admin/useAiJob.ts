'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SuggestionsResult } from '@/app/admin/(app)/products/new/actions';
import { jobFromStart, watchJob, type SuggestJob } from '@/lib/admin/suggestions';

export type JobStatus = 'idle' | SuggestJob['status'];

/**
 * One AI job at a time for a screen (P6): suggestions from the photos, or a translation. `start`
 * makes a job, at most one at once however often it is called (a triple tap is one job), and
 * answers 'login' when the session is gone (a tap then goes to the login screen, as every P5
 * action does). The job is then polled (watchJob) until DONE (`onDone` with what `parse` read,
 * once), FAILED, 150 s, or the screen unmounts. Nothing here waits for the AI: the screen works
 * the same whatever the job does.
 */
export function useAiJob<A extends unknown[], T>(
  startAction: (...args: A) => Promise<SuggestionsResult>,
  parse: (x: unknown) => T | null,
  onDone: (result: T) => void,
) {
  const [job, setJob] = useState<SuggestJob | null>(null);
  const [starting, setStarting] = useState(false);
  const busy = useRef(false);
  const latest = useRef({ startAction, parse, onDone });
  useEffect(() => {
    latest.current = { startAction, parse, onDone };
  });

  const start = useCallback(async (...args: A): Promise<'login' | undefined> => {
    if (busy.current) return undefined;
    busy.current = true;
    setStarting(true);
    let res: SuggestionsResult | null = null;
    try {
      res = await latest.current.startAction(...args);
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
    return watchJob<T>(
      job,
      {
        done: (result) => {
          latest.current.onDone(result);
          setJob({ ...job, status: 'done' });
        },
        failed: () => setJob({ ...job, status: 'failed' }),
      },
      { parse: (x) => latest.current.parse(x) },
    );
  }, [job]);

  const status: JobStatus = starting ? 'waiting' : (job?.status ?? 'idle');
  /** `resume`: a job kept elsewhere (the add screen's draft, after a reload), polled again if still waiting. */
  return { job, status, start, resume: setJob };
}
