/**
 * Ibrahim's scenarios for the 2026-12-07 limits (docs/decisions.md), on the real BullMQ worker with
 * concurrency 1, a fake clock and a fake slow AI (no model). The AI "takes" its time by moving the
 * fake clock in steps; at every step the web's read path (uploadStyles, checkJob) and the worker's
 * sweep (expireStaleStyling, expireStaleJobs) judge everything at that time.
 */
import { randomBytes } from 'node:crypto';
import { DeleteObjectsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { AI_QUEUE, jobOptionsFor, type AiQueueData } from '@newlook/core/ai';
import { uploads, users, aiJobs } from '@newlook/db';
import {
  checkJob,
  createJob,
  expireStaleJobs,
  expireStaleStyling,
  getJob,
  uploadStyles,
} from '@newlook/db/ai';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';
import { Queue, type Worker } from 'bullmq';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { createAiClient } from './ai-client';
import type { Deps } from './handlers';
import { createAiWorker } from './queue';
import { ellipseCutout, json, photo, startFake, testRedisUrl, type Fake } from './test-support';

const s3cfg = s3ConfigFromEnv();
const s3 = createS3Client(s3cfg);
const run = `worker-scenario-${randomBytes(4).toString('hex')}`;
const cleanKey = `${run}/clean.webp`;
const putKeys: string[] = [cleanKey];
const MIN = 60_000;
const T0 = Date.parse('2026-12-07T09:00:00Z');

const TRANSLATION = {
  nameEn: 'Classic shirt',
  descriptionEn: null,
  materialEn: null,
  colorNamesEn: ['Blue'],
};
const translate = {
  kind: 'TRANSLATE' as const,
  nameAr: 'قميص كلاسيك',
  descriptionAr: null,
  materialAr: null,
  colorNamesAr: ['أزرق'],
};

let cut: Buffer;
let ai: Fake;
let site: Fake;
let conn: Redis;

// Per test: its own database (the queue's last move is one value per database), prefix and clock.
let t: TestDb;
let userId: string;
let queue: Queue<AiQueueData>;
let worker: Worker<AiQueueData> | undefined;
let clock: number;
const now = () => new Date(clock);
/** Every wrong FAILED seen at a step: "<minutes>: <what>". Collected, so a step never breaks the fake AI. */
let wrong: string[];

beforeAll(async () => {
  const clean = await photo();
  await s3.send(
    new PutObjectCommand({
      Bucket: s3cfg.publicBucket,
      Key: cleanKey,
      Body: clean,
      ContentType: 'image/webp',
    }),
  );
  cut = await ellipseCutout(clean); // every photo here is the same clean copy: one cutout serves all
  ai = await startFake((_req, res) => json(res, 500, {}));
  site = await startFake((_req, res) => json(res, 200, {}));
  conn = new Redis(testRedisUrl(), { maxRetriesPerRequest: null });
});
afterAll(async () => {
  conn.disconnect();
  await ai.close();
  await site.close();
  await s3.send(
    new DeleteObjectsCommand({
      Bucket: s3cfg.publicBucket,
      Delete: { Objects: putKeys.map((Key) => ({ Key })) },
    }),
  );
});

beforeEach(async () => {
  t = await createTestDb();
  const [u] = await t.db
    .insert(users)
    .values({ username: 'abdelrahman', name: 'عبدالرحمن', role: 'EDITOR', passwordHash: 'x' })
    .returning();
  userId = u!.id;
  queue = new Queue<AiQueueData>(AI_QUEUE, {
    connection: conn,
    prefix: `test-${run}-${randomBytes(3).toString('hex')}`,
  });
  clock = T0;
  wrong = [];
  ai.seen.length = 0;
});
afterEach(async () => {
  await worker?.close();
  worker = undefined;
  await queue.obliterate({ force: true });
  await queue.close();
  const styled = await t.db.select({ k: uploads.styledKey }).from(uploads);
  putKeys.push(...styled.flatMap((r) => (r.k ? [r.k] : [])));
  await t.close();
});

function startWorker() {
  const deps: Deps = {
    db: t.db,
    s3,
    publicBucket: s3cfg.publicBucket,
    originalsBucket: s3cfg.originalsBucket,
    ai: createAiClient({ baseUrl: ai.url, token: 'x', timeoutMs: 10_000 }),
    siteUrl: site.url,
    internalToken: 'y',
    log: () => undefined,
    now,
  };
  worker = createAiWorker({ connection: conn, prefix: queue.opts.prefix, concurrency: 1, deps });
}

/** Eight photos uploaded together: PENDING since T0, their STYLE jobs queued in order. */
async function eightPhotos(): Promise<string[]> {
  const rows = await t.db
    .insert(uploads)
    .values(
      Array.from({ length: 8 }, (_, i) => ({
        userId,
        originalKey: `${run}/o-${i}.jpg`,
        publicKey: cleanKey,
        width: 800,
        height: 1000,
        styleStatus: 'PENDING' as const,
        stylePendingAt: new Date(T0),
      })),
    )
    .returning({ id: uploads.id });
  for (const { id } of rows) {
    const data: AiQueueData = { kind: 'STYLE', target: { uploadId: id } };
    await queue.add(data.kind, data, jobOptionsFor(data));
  }
  return rows.map((r) => r.id);
}

const at = () => `${((clock - T0) / MIN).toFixed(2)} min`;

/** The web's read and the worker's sweep, at the fake clock now: which photos they fail. */
async function judgePhotos(ids: string[]): Promise<{ shown: string[]; swept: number }> {
  const read = await uploadStyles(t.db, userId, ids, now(), { alive: true });
  const shown = read.filter((r) => r.styleStatus === 'FAILED').map((r) => r.id);
  const n = await expireStaleStyling(t.db, now());
  return { shown, swept: n.uploads + n.images };
}

/** No photo is failed by either, at this step. */
async function noPhotoFails(ids: string[]) {
  const { shown, swept } = await judgePhotos(ids);
  for (const id of shown) wrong.push(`${at()}: photo ${ids.indexOf(id) + 1} shown FAILED`);
  if (swept) wrong.push(`${at()}: the sweep failed ${swept} photo(s)`);
}

/** The jobs route's read and the sweep, at this step: the job is not failed. */
async function jobNotFailed(jobId: string) {
  const read = await checkJob(t.db, jobId, { alive: true }, now());
  if (read?.status === 'FAILED') wrong.push(`${at()}: the translation read as FAILED ${read.error}`);
  const swept = await expireStaleJobs(t.db, now());
  if (swept) wrong.push(`${at()}: the sweep failed ${swept} job(s)`);
}

/** A slow cutout: `ms` of fake time in 15 s steps, `each` at every step, then the cutout. */
const slowCutout =
  (ms: number, each: () => Promise<void>, onStart?: () => Promise<void>): Fake['handler'] =>
  async (req, res) => {
    if (req.url === '/cutout') {
      await onStart?.();
      for (let spent = 0; spent < ms; spent += 15_000) {
        clock += Math.min(15_000, ms - spent);
        await each();
      }
      res.setHeader('Content-Type', 'image/png');
      res.end(cut);
      return;
    }
    json(res, 404, {});
  };

const until = async (check: () => Promise<boolean>, ms = 25_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('timed out waiting');
};
/** Every photo has its result (READY, or FAILED), and the worker has nothing left. */
const settled = (ids: string[]) => async () =>
  !(await statuses(ids)).includes('PENDING') &&
  (await queue.getJobCounts('active', 'prioritized', 'wait')).active === 0;
const statuses = async (ids: string[]) => {
  const rows = await t.db
    .select({ id: uploads.id, s: uploads.styleStatus })
    .from(uploads)
    .where(inArray(uploads.id, ids));
  return ids.map((id) => rows.find((r) => r.id === id)!.s);
};

describe("Ibrahim's scenarios (decision 2026-12-07)", () => {
  it('8 photos queued together, 2.5 min each, one at a time: none is ever marked FAILED wrongly, all end READY', async () => {
    const ids = await eightPhotos();
    const starts: number[] = [];
    ai.handler = slowCutout(
      2.5 * MIN,
      () => noPhotoFails(ids),
      async () => void starts.push(clock),
    );
    startWorker();
    await until(settled(ids)); // every photo READY or FAILED, no longer PENDING

    await noPhotoFails(ids); // and once more after the last one
    expect(wrong).toEqual([]);
    expect(await statuses(ids)).toEqual(Array(8).fill('READY'));
    // The last photo started 17.5 min after they were queued, well past NLK-94's old 10 minutes.
    expect(starts.map((s) => (s - T0) / MIN)).toEqual([0, 2.5, 5, 7.5, 10, 12.5, 15, 17.5]);
  });

  it('8 photos in the queue, then "ترجم تاني من العربي": the translation runs right after the photo in progress, ends DONE before the rest, and never fails', async () => {
    const ids = await eightPhotos();
    let jobId = '';
    let open!: () => void;
    const queued = new Promise<void>((r) => (open = r));
    const cutouts = slowCutout(
      2.5 * MIN,
      async () => {
        await noPhotoFails(ids);
        if (jobId) await jobNotFailed(jobId);
      },
      // The person presses the button while the first photo is being styled.
      async () => {
        if (!jobId) await queued;
      },
    );
    ai.handler = async (req, res) => {
      if (req.url !== '/translate') return cutouts(req, res);
      for (let spent = 0; spent < 20_000; spent += 5_000) {
        clock += 5_000; // a slow translation, under its 60 s
        await jobNotFailed(jobId);
        await noPhotoFails(ids);
      }
      json(res, 200, TRANSLATION);
    };
    startWorker();
    await until(async () => ai.seen.length === 1); // the first photo is being styled
    ({ id: jobId } = await createJob(t.db, userId, 'TRANSLATE', translate));
    await t.db.update(aiJobs).set({ createdAt: now() }).where(eq(aiJobs.id, jobId));
    const data: AiQueueData = { kind: 'TRANSLATE', jobId };
    await queue.add(data.kind, data, jobOptionsFor(data));
    open();

    await until(settled(ids)); // every photo READY or FAILED, no longer PENDING
    expect(wrong).toEqual([]);
    expect(await getJob(t.db, jobId)).toMatchObject({ status: 'DONE', result: TRANSLATION, error: null });
    // Right after the photo already in progress, before the seven others.
    expect(ai.seen.map((r) => r.url)).toEqual(['/cutout', '/translate', ...Array(7).fill('/cutout')]);
    expect(await statuses(ids)).toEqual(Array(8).fill('READY'));
  });

  it('a queue that stops moving fails the waiting photos 10 min after its last move, and a photo running past 3 min fails', async () => {
    const ids = await eightPhotos();
    const timeline: { min: number; shown: string[] }[] = [];
    let running = '';
    // The first photo's AI call hangs for 11 minutes of fake time: nothing finishes meanwhile.
    ai.handler = slowCutout(
      11 * MIN,
      async () => {
        const { shown } = await judgePhotos(ids);
        timeline.push({ min: (clock - T0) / MIN, shown });
      },
      async () => {
        const [started] = await t.db
          .select({ id: uploads.id })
          .from(uploads)
          .where(and(inArray(uploads.id, ids), isNotNull(uploads.styleStartedAt)));
        running = started!.id;
      },
    );
    startWorker();
    await until(async () => timeline.length === 44); // 11 minutes in 15 s steps

    const firstFailed = (id: string) => timeline.find((s) => s.shown.includes(id))?.min;
    expect(firstFailed(running)).toBe(3.25); // 3 min 15 s: the first step past its 3 minutes
    for (const id of ids.filter((x) => x !== running)) expect(firstFailed(id)).toBe(10.25);
    // Its late result does not land on the FAILED photo, and nothing is left PENDING.
    await until(async () => (await statuses(ids)).every((s) => s === 'FAILED'));
    await new Promise((r) => setTimeout(r, 300));
    expect(await statuses(ids)).toEqual(Array(8).fill('FAILED'));
  });

  it('a running translation past 60 s fails as timeout, and its late result changes nothing', async () => {
    const { id } = await createJob(t.db, userId, 'TRANSLATE', translate);
    await t.db.update(aiJobs).set({ createdAt: now() }).where(eq(aiJobs.id, id));
    const seen: string[] = [];
    ai.handler = async (_req, res) => {
      clock += 59_000;
      seen.push((await checkJob(t.db, id, { alive: true }, now()))!.status);
      clock += 2_000;
      seen.push((await checkJob(t.db, id, { alive: true }, now()))!.status);
      json(res, 200, TRANSLATION);
    };
    startWorker();
    const data: AiQueueData = { kind: 'TRANSLATE', jobId: id };
    await queue.add(data.kind, data, jobOptionsFor(data));
    await until(async () => seen.length === 2);
    await until(async () => (await queue.getJobCounts('active', 'prioritized', 'wait')).active === 0);
    expect(seen).toEqual(['RUNNING', 'FAILED']);
    expect(await getJob(t.db, id)).toMatchObject({ status: 'FAILED', error: 'timeout', result: null });
  });
});
