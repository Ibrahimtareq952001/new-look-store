/** The BullMQ worker for the `ai` queue. The web app adds jobs (options from `@newlook/core/ai`). */
import { AI_QUEUE, type AiQueueData } from '@newlook/core/ai';
import { Worker, type ConnectionOptions } from 'bullmq';
import { handleFinalFailure, processAiJob, type Deps } from './handlers';

export function createAiWorker(opts: {
  connection: ConnectionOptions;
  concurrency: number;
  deps: Deps;
  /** Redis key prefix; the default is BullMQ's `bull`. */
  prefix?: string;
}): Worker<AiQueueData> {
  const { deps } = opts;
  const worker = new Worker<AiQueueData>(AI_QUEUE, (job) => processAiJob(deps, job.data), {
    connection: opts.connection,
    concurrency: opts.concurrency,
    ...(opts.prefix ? { prefix: opts.prefix } : {}),
  });

  worker.on('failed', (job, err) => {
    const message = `${job?.data.kind ?? 'job'} ${job?.id ?? ''} failed: ${err.message}`;
    (deps.log ?? ((m) => console.error(m)))(message);
    if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return; // BullMQ will retry
    handleFinalFailure(deps, job.data).catch((e: unknown) =>
      (deps.log ?? ((m) => console.error(m)))(
        `could not record the failure: ${e instanceof Error ? e.message : 'error'}`,
      ),
    );
  });
  worker.on('error', (err) => (deps.log ?? ((m) => console.error(m)))(`queue error: ${err.message}`));
  return worker;
}
