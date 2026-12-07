/** The BullMQ worker for the `ai` queue. The web app adds jobs (options from `@newlook/core/ai`). */
import { AI_QUEUE, type AiQueueData } from '@newlook/core/ai';
import { markQueueMoved } from '@newlook/db/ai';
import { Worker, type ConnectionOptions } from 'bullmq';
import { handleFinalFailure, processAiJob, type Deps } from './handlers';

/**
 * Concurrency, prefix and priorities (core's jobOptionsFor) as the web queued them. Every item the
 * worker finishes, DONE or FAILED (a final failure, not an attempt the queue retries), moves the
 * queue (markQueueMoved): a waiting item fails only when it has not moved for 10 minutes (decision
 * 2026-12-07). Recording the move never fails the item itself.
 */
export function createAiWorker(opts: {
  connection: ConnectionOptions;
  concurrency: number;
  deps: Deps;
  /** Redis key prefix; the default is BullMQ's `bull`. */
  prefix?: string;
}): Worker<AiQueueData> {
  const { deps } = opts;
  const log = (m: string) => (deps.log ?? ((x) => console.error(x)))(m);
  const moved = () =>
    markQueueMoved(deps.db, (deps.now ?? (() => new Date()))()).catch((e: unknown) =>
      log(`could not record the queue's move: ${e instanceof Error ? e.message : 'error'}`),
    );

  const worker = new Worker<AiQueueData>(
    AI_QUEUE,
    async (job) => {
      await processAiJob(deps, job.data);
      await moved();
    },
    {
      connection: opts.connection,
      concurrency: opts.concurrency,
      ...(opts.prefix ? { prefix: opts.prefix } : {}),
    },
  );

  worker.on('failed', (job, err) => {
    log(`${job?.data.kind ?? 'job'} ${job?.id ?? ''} failed: ${err.message}`);
    if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return; // BullMQ will retry
    handleFinalFailure(deps, job.data)
      .catch((e: unknown) => log(`could not record the failure: ${e instanceof Error ? e.message : 'error'}`))
      .finally(() => void moved());
  });
  worker.on('error', (err) => log(`queue error: ${err.message}`));
  return worker;
}
