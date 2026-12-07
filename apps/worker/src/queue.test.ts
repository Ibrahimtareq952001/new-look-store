import { randomBytes } from 'node:crypto';
import { DeleteObjectsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { AI_QUEUE, jobOptionsFor, type AiQueueData } from '@newlook/core/ai';
import { uploads, users } from '@newlook/db';
import { createJob, getJob, queueMovedAt } from '@newlook/db/ai';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { seed } from '@newlook/db/seed';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';
import { Queue, type Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { createAiClient } from './ai-client';
import type { Deps } from './handlers';
import { createAiWorker } from './queue';
import { json, photo, startFake, testRedisUrl, type Fake } from './test-support';

const redisUrl = testRedisUrl(); // database 1, never the shop's 0
const s3cfg = s3ConfigFromEnv();
const s3 = createS3Client(s3cfg);
const run = `worker-queue-${randomBytes(4).toString('hex')}`;
const prefix = `test-${run}`; // keeps this test's keys apart from real queues in Redis

let t: TestDb;
let ai: Fake;
let site: Fake;
let deps: Deps;
let conn: Redis;
let queue: Queue<AiQueueData>;
let worker: Worker<AiQueueData> | undefined;
let userId: string;
const putKeys: string[] = [];

const until = async (check: () => Promise<boolean>, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('timed out waiting');
};

beforeAll(async () => {
  t = await createTestDb();
  await seed(t.db, {
    whatsappNumber: '201000000000',
    ownerUsername: 'owner',
    ownerPassword: 'not-a-real-password',
    hashPassword: async (p) => `hashed:${p}`,
  });
  const [u] = await t.db
    .insert(users)
    .values({ username: 'abdelrahman', name: 'عبدالرحمن', role: 'EDITOR', passwordHash: 'x' })
    .returning();
  userId = u!.id;
  ai = await startFake((_req, res) => json(res, 503, { error: 'unavailable' }));
  site = await startFake((_req, res) => json(res, 200, {}));
  deps = {
    db: t.db,
    s3,
    publicBucket: s3cfg.publicBucket,
    originalsBucket: s3cfg.originalsBucket,
    ai: createAiClient({ baseUrl: ai.url, token: 'x', timeoutMs: 5_000 }),
    siteUrl: site.url,
    internalToken: 'y',
    log: () => undefined,
  };
  conn = new Redis(redisUrl, { maxRetriesPerRequest: null });
  queue = new Queue<AiQueueData>(AI_QUEUE, { connection: conn, prefix });
});
afterEach(async () => {
  await worker?.close();
  worker = undefined;
  await queue.obliterate({ force: true });
});
afterAll(async () => {
  await queue.close();
  conn.disconnect();
  await ai.close();
  await site.close();
  if (putKeys.length)
    await s3.send(
      new DeleteObjectsCommand({
        Bucket: s3cfg.publicBucket,
        Delete: { Objects: putKeys.map((Key) => ({ Key })) },
      }),
    );
  await t.close();
});

describe('the AI queue', () => {
  it('a second add of the same job id is ignored while the job exists', async () => {
    const data: AiQueueData = { kind: 'SUGGEST', jobId: 'abc' };
    await queue.add('x', data, jobOptionsFor(data));
    await queue.add('x', data, jobOptionsFor(data));
    const style: AiQueueData = { kind: 'STYLE', target: { uploadId: 'u1' } };
    await queue.add('x', style, jobOptionsFor(style));
    await queue.add('x', style, jobOptionsFor(style));
    expect((await queue.getJobs(['prioritized', 'waiting', 'delayed'])).map((j) => j.id).sort()).toEqual([
      'ai-job-abc',
      'style-u1',
    ]);
  });

  it('a suggest job added to the queue is run and ends DONE', async () => {
    const key = `${run}/photo.webp`;
    await s3.send(
      new PutObjectCommand({
        Bucket: s3cfg.publicBucket,
        Key: key,
        Body: await photo(),
        ContentType: 'image/webp',
      }),
    );
    putKeys.push(key);
    ai.handler = (_req, res) => json(res, 200, { suggestion: { nameAr: 'قميص' } });
    const { id } = await createJob(t.db, userId, 'SUGGEST', { kind: 'SUGGEST', keys: [key] });
    worker = createAiWorker({ connection: conn, prefix, concurrency: 1, deps });
    const data: AiQueueData = { kind: 'SUGGEST', jobId: id };
    await queue.add('x', data, jobOptionsFor(data));
    await until(async () => (await getJob(t.db, id))?.status === 'DONE');
    expect((await getJob(t.db, id))!.result).toEqual({ nameAr: 'قميص' });
  });

  it("every finished item moves the queue, at the worker's clock (decision 2026-12-07)", async () => {
    const at = new Date(Date.now() + 3_600_000); // later than any move before it: the queue only moves forward
    ai.handler = (_req, res) => json(res, 502, { error: 'bad_output' }); // a FAILED job counts too
    const { id } = await createJob(t.db, userId, 'TRANSLATE', {
      kind: 'TRANSLATE',
      nameAr: 'قميص',
      descriptionAr: null,
      materialAr: null,
      colorNamesAr: [],
    });
    worker = createAiWorker({ connection: conn, prefix, concurrency: 1, deps: { ...deps, now: () => at } });
    const data: AiQueueData = { kind: 'TRANSLATE', jobId: id };
    await queue.add('x', data, jobOptionsFor(data));
    await until(async () => (await queueMovedAt(t.db))?.getTime() === at.getTime());
    expect(await getJob(t.db, id)).toMatchObject({ status: 'FAILED', error: 'bad_output' });
  });

  it('AI down for both attempts ends FAILED', async () => {
    const k = randomBytes(4).toString('hex');
    const publicKey = `${run}/clean-${k}.webp`;
    await s3.send(
      new PutObjectCommand({
        Bucket: s3cfg.publicBucket,
        Key: publicKey,
        Body: await photo(),
        ContentType: 'image/webp',
      }),
    );
    putKeys.push(publicKey);
    const [u] = await t.db
      .insert(uploads)
      .values({
        userId,
        originalKey: `${run}/o-${k}.jpg`,
        publicKey,
        width: 800,
        height: 1000,
        styleStatus: 'PENDING',
      })
      .returning();
    ai.seen.length = 0;
    ai.handler = (_req, res) => json(res, 503, { error: 'unavailable' });
    const at = new Date(Date.now() + 2 * 3_600_000);
    worker = createAiWorker({ connection: conn, prefix, concurrency: 1, deps: { ...deps, now: () => at } });

    const data: AiQueueData = { kind: 'STYLE', target: { uploadId: u!.id } };
    // The real backoff is 30 s; shorten it so the test does not wait.
    await queue.add('x', data, { ...jobOptionsFor(data), backoff: { type: 'fixed', delay: 100 } });

    await until(
      async () =>
        (await t.db.select().from(uploads).where(eq(uploads.id, u!.id)))[0]!.styleStatus === 'FAILED',
    );
    expect(ai.seen.filter((r) => r.url === '/cutout')).toHaveLength(2); // two attempts, then FAILED
    // The final failure moved the queue as well (a first attempt that is retried does not).
    await until(async () => (await queueMovedAt(t.db))?.getTime() === at.getTime());
  });
});
