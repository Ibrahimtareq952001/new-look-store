import { createS3Client } from '@newlook/db/s3';
import { createDb } from '@newlook/db';
import { Redis } from 'ioredis';
import { createAiClient } from './ai-client';
import { loadConfig } from './config';
import { startStyleExpiry } from './expiry';
import { redisHeartbeat, startHeartbeat } from './heartbeat';
import { createAiWorker } from './queue';

const cfg = loadConfig();
const { db, pool } = createDb(cfg.databaseUrl);
// BullMQ needs a connection that retries forever, not one that gives up per command.
const connection = new Redis(cfg.redisUrl, { maxRetriesPerRequest: null });
// The heartbeat's own connection: one that gives up, so a Redis outage can't pile up its beats.
const beatConnection = new Redis(cfg.redisUrl, { maxRetriesPerRequest: 1 });
beatConnection.on('error', () => undefined); // each beat logs its own failure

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
await worker.waitUntilReady();
// The file for the compose healthcheck, and `<prefix>:worker-alive` in Redis for the web (2026-12-07).
const heartbeat = startHeartbeat({
  isAlive: () => worker.isRunning(),
  ...redisHeartbeat(beatConnection, cfg.queuePrefix),
});
await heartbeat.first;
// Only once Redis answers and the web can see the heartbeat: the e2e run waits for this line.
console.log(`worker: queue "ai" ready, concurrency ${cfg.concurrency}`);

const expiry = startStyleExpiry({ db });

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  expiry.stop();
  await heartbeat.stop(); // deletes the key first: the web reads "down" from now on
  await worker.close(); // lets a running job finish
  beatConnection.disconnect();
  connection.disconnect();
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
