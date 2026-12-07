import { createS3Client } from '@newlook/db/s3';
import { createDb } from '@newlook/db';
import { Redis } from 'ioredis';
import { createAiClient } from './ai-client';
import { loadConfig } from './config';
import { startStyleExpiry } from './expiry';
import { startHeartbeat } from './heartbeat';
import { createAiWorker } from './queue';

const cfg = loadConfig();
const { db, pool } = createDb(cfg.databaseUrl);
// BullMQ needs a connection that retries forever, not one that gives up per command.
const connection = new Redis(cfg.redisUrl, { maxRetriesPerRequest: null });

const worker = createAiWorker({
  connection,
  concurrency: cfg.concurrency,
  ...(cfg.queuePrefix ? { prefix: cfg.queuePrefix } : {}),
  deps: {
    db,
    s3: createS3Client(cfg.s3),
    publicBucket: cfg.s3.publicBucket,
    originalsBucket: cfg.s3.originalsBucket,
    ai: createAiClient({ baseUrl: cfg.aiServiceUrl, token: cfg.aiToken, timeoutMs: cfg.aiTimeoutMs }),
    siteUrl: cfg.siteUrl,
    internalToken: cfg.internalToken,
  },
});
// Only once Redis answers: the e2e run waits for this line before its first test.
await worker.waitUntilReady();
console.log(`worker: queue "ai" ready, concurrency ${cfg.concurrency}`);

const expiry = startStyleExpiry({ db });
const heartbeat = startHeartbeat({ isAlive: () => worker.isRunning() });

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  expiry.stop();
  heartbeat.stop();
  await worker.close(); // lets a running job finish
  connection.disconnect();
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
