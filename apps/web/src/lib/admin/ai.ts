/**
 * The admin's side of the AI queue (P6): add jobs for the worker (apps/worker), never wait for one.
 * Whatever happens to Redis, the admin keeps working as in P5: `enqueue` answers false, it never
 * throws and never hangs.
 */
import 'server-only';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import {
  AI_QUEUE,
  jobOptionsFor,
  workerAliveKey,
  type AiJobSubject,
  type AiQueueData,
} from '@newlook/core/ai';
import { products, uploads, variants, type Db } from '@newlook/db';
import { retryStyle, styledOnSite, type Actor } from '@newlook/db/admin';
import { createJob, failJob, setStyleResult } from '@newlook/db/ai';
import { getRedis } from '@/lib/server/clients';

export type Enqueue = (data: AiQueueData) => Promise<boolean>;
/** Whether the worker's heartbeat is there; never throws (workerAlive). */
export type WorkerCheck = () => Promise<{ alive: boolean }>;

/** How long an add, or a look at the worker's heartbeat, may take before the queue counts as down. */
const ENQUEUE_TIMEOUT_MS = 2_000;
/** The AI service reads at most this many photos for one suggestion. */
const MAX_SUGGEST_PHOTOS = 3;

/** A translation's Arabic: at most this long a text, and this many colours (a product has a few). */
const MAX_TEXT = 5_000;
const MAX_COLOURS = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `p`, or a rejection after `ms`: a Redis that never answers can't hold a button. */
function bounded<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/**
 * Whether the worker is running (decision 2026-12-07): the key it keeps in Redis while it runs
 * (`<prefix>:worker-alive`, 90 s TTL, refreshed every 30 s; apps/worker/src/heartbeat.ts) is there.
 * One EXISTS, bounded: a Redis that errors or does not answer within `timeoutMs` counts as down.
 */
export async function workerAlive(
  connection: Redis,
  prefix: string | undefined,
  timeoutMs = ENQUEUE_TIMEOUT_MS,
): Promise<boolean> {
  try {
    return (await bounded(connection.exists(workerAliveKey(prefix)), timeoutMs)) === 1;
  } catch {
    return false;
  }
}

/**
 * A queue on this connection. BullMQ waits for Redis to be ready before its first command, and with
 * Redis down that wait never ends; `skipWaitingForReady` and `skipVersionCheck` make an add go
 * straight to the connection, which fails it, and the timeout covers a Redis that never answers.
 * An add that timed out may still land if Redis comes back; the worker then finds the job already
 * failed or the photo no longer PENDING, and does nothing with the result. With no worker heartbeat
 * (workerAlive) nothing is added and the answer is false, the same as a queue that is down
 * (decision 2026-12-07): the job fails as `unavailable`, the photo goes back as when Redis is down.
 */
export function createEnqueue(
  connection: Redis,
  opts: { prefix?: string; timeoutMs?: number } = {},
): { enqueue: Enqueue; alive: WorkerCheck; close: () => Promise<void> } {
  const queue = new Queue<AiQueueData>(AI_QUEUE, {
    connection,
    ...(opts.prefix ? { prefix: opts.prefix } : {}),
    skipWaitingForReady: true,
    skipVersionCheck: true,
  });
  // Connection errors also reach the add that hit them; without a listener they would crash the server.
  queue.on('error', () => undefined);
  const timeoutMs = opts.timeoutMs ?? ENQUEUE_TIMEOUT_MS;

  async function enqueue(data: AiQueueData): Promise<boolean> {
    const { jobId, ...options } = jobOptionsFor(data);
    const add = async () => {
      // No worker: the job would wait forever, so it is not queued and the button fails at once.
      if ((await connection.exists(workerAliveKey(opts.prefix))) !== 1)
        throw new Error('no worker heartbeat');
      await queue.add(data.kind, data, { ...options, jobId });
    };
    try {
      await bounded(add(), timeoutMs);
      return true;
    } catch (e) {
      console.error(`enqueue ${data.kind} failed: ${e instanceof Error ? e.message : 'error'}`);
      return false;
    }
  }

  /** The heartbeat of the worker this queue is for, within the same bound. */
  const alive: WorkerCheck = async () => ({ alive: await workerAlive(connection, opts.prefix, timeoutMs) });

  return { enqueue, alive, close: () => queue.close() };
}

const g = globalThis as unknown as { __newlookAiQueue?: ReturnType<typeof createEnqueue> };

/**
 * Add a job for the worker, on the app's shared Redis. False when it could not be queued.
 * AI_QUEUE_PREFIX must match the worker's (the e2e run uses its own, apart from a dev worker).
 */
export function enqueue(data: AiQueueData): Promise<boolean> {
  const prefix = queuePrefix();
  g.__newlookAiQueue ??= createEnqueue(getRedis(), prefix ? { prefix } : {});
  return g.__newlookAiQueue.enqueue(data);
}

const queuePrefix = () => process.env.AI_QUEUE_PREFIX?.trim() || undefined;

/** The worker's heartbeat on the app's shared Redis, under AI_QUEUE_PREFIX: what the reads judge by. */
export async function isWorkerAlive(): Promise<{ alive: boolean }> {
  return { alive: await workerAlive(getRedis(), queuePrefix()) };
}

/**
 * After an upload is stored: mark it PENDING, then queue its styling. PENDING comes first, because
 * the worker's result only lands on a PENDING photo. If the queue is down, the upload goes back to
 * NONE (unless a result already landed), so the screen does not wait for a job that will never run.
 * Never throws: the upload itself has worked.
 */
export async function queueStyling(db: Db, uploadId: string, add: Enqueue = enqueue): Promise<boolean> {
  try {
    await setStyleResult(db, { uploadId }, { status: 'PENDING' });
  } catch (e) {
    console.error('queueStyling: could not mark the photo', e);
    return false;
  }
  if (await add({ kind: 'STYLE', target: { uploadId } })) return true;
  try {
    // A NONE result only replaces PENDING (setStyleResult), so a finished photo keeps its result.
    await setStyleResult(db, { uploadId }, { status: 'NONE' });
  } catch (e) {
    console.error('queueStyling: could not reset the photo', e);
  }
  return false;
}

/**
 * "جرّب المعالجة تاني" on StateBadImage, and "جرّب تاني" on a photo whose styling failed: the same
 * path as queueStyling, for a product photo.
 * - With no worker heartbeat (or a Redis that does not answer within the bound), nothing is touched:
 *   no PENDING, no audit, the copies stay; the answer is `code: null, queued: false`, and the screen
 *   says the cleaning is not available now (decision 2026-12-07, 35110ee).
 * - Otherwise retryStyle marks it PENDING (audited, as the person), then STYLE is queued for it. The
 *   site keeps the photo it showed until the new result is READY (retryStyle, setStyleResult).
 * - If that add still fails (Redis went away in between), the photo goes back to FAILED (unless a
 *   result already landed), keeping its styled copy, so it shows its "جرّب تاني" again.
 * - A photo the site shows styled (siteShowsStyled) is not restyled: no write, no audit, no queue, and
 *   the answer is as for a queued one, so the screen re-renders as READY (NLK-114).
 * Throws what retryStyle throws (an unknown or deleted photo).
 */
export async function restyle(
  db: Db,
  actor: Actor,
  imageId: string,
  add: Enqueue = enqueue,
  worker: WorkerCheck = isWorkerAlive,
): Promise<{ code: string | null; queued: boolean }> {
  // The site shows the styled copy: nothing to redo, whatever the worker. The screen refreshes to
  // READY (NLK-114).
  const shown = await styledOnSite(db, imageId);
  if (shown) return { code: shown, queued: true };
  const seen = await bounded(worker(), ENQUEUE_TIMEOUT_MS).catch(() => ({ alive: false }));
  if (!seen.alive) return { code: null, queued: false };
  const { code, restyled } = await retryStyle(db, actor, imageId);
  if (!restyled) return { code, queued: true }; // it became styled in the meantime
  if (await add({ kind: 'STYLE', target: { imageId } })) return { code, queued: true };
  try {
    await setStyleResult(db, { imageId }, { status: 'FAILED' });
  } catch (e) {
    console.error('restyle: could not reset the photo', e);
  }
  return { code, queued: false };
}

/**
 * Suggestions from the person's own uploads: the first three, in the order given. Null when an id
 * is not one of their uploads (nothing is created then). When the queue or the worker is down the
 * job fails at once as `unavailable`, and the answer says so (`queued: false`), so the form shows
 * the failure on the start's own answer, without a poll.
 */
export async function startSuggestions(
  db: Db,
  userId: string,
  uploadIds: string[],
  add: Enqueue = enqueue,
): Promise<{ jobId: string; queued: boolean } | null> {
  const ids = [...new Set(uploadIds)];
  if (ids.length === 0 || !ids.every((id) => UUID.test(id))) return null;
  const rows = await db
    .select({ id: uploads.id, key: uploads.publicKey })
    .from(uploads)
    .where(and(inArray(uploads.id, ids), eq(uploads.userId, userId)));
  if (rows.length !== ids.length) return null;
  const keyOf = new Map(rows.map((r) => [r.id, r.key]));
  const keys = ids.slice(0, MAX_SUGGEST_PHOTOS).map((id) => keyOf.get(id)!);

  const { id: jobId } = await createJob(db, userId, 'SUGGEST', { kind: 'SUGGEST', keys });
  const queued = await add({ kind: 'SUGGEST', jobId });
  if (!queued) await failJob(db, jobId, 'unavailable');
  return { jobId, queued };
}

type TranslateSubject = Extract<AiJobSubject, { kind: 'TRANSLATE' }>;

/** Trimmed; an empty text is null. Undefined when it isn't a string of a sane length. */
function arabic(v: unknown): string | null | undefined {
  if (typeof v !== 'string' || v.length > MAX_TEXT) return undefined;
  const s = v.trim();
  return s === '' ? null : s;
}

/** The Arabic to translate: a saved product's (its live colours in order), or a draft's as typed. */
async function translateSubject(db: Db, source: unknown): Promise<TranslateSubject | null> {
  if (!source || typeof source !== 'object') return null;
  if ('productId' in source) {
    const id = source.productId;
    if (typeof id !== 'string' || !UUID.test(id)) return null;
    const [p] = await db
      .select({
        nameAr: products.nameAr,
        descriptionAr: products.descriptionAr,
        materialAr: products.materialAr,
      })
      .from(products)
      .where(eq(products.id, id));
    if (!p) return null;
    // The edit screen's order (liveVariants): a colour's English comes back to its own field.
    const colours = await db
      .select({ nameAr: variants.colorNameAr })
      .from(variants)
      .where(and(eq(variants.productId, id), isNull(variants.deletedAt)))
      .orderBy(asc(variants.position), asc(variants.id));
    return {
      kind: 'TRANSLATE',
      nameAr: p.nameAr,
      // As saved, however long: the length cap is for what a browser sends.
      descriptionAr: p.descriptionAr?.trim() || null,
      materialAr: p.materialAr?.trim() || null,
      colorNamesAr: colours.map((c) => c.nameAr),
    };
  }
  if (!('draft' in source) || !source.draft || typeof source.draft !== 'object') return null;
  const d = source.draft as Record<string, unknown>;
  const [nameAr, descriptionAr, materialAr] = [
    arabic(d.nameAr),
    arabic(d.descriptionAr),
    arabic(d.materialAr),
  ];
  const names = d.colorNamesAr;
  if (!nameAr || descriptionAr === undefined || materialAr === undefined) return null;
  if (!Array.isArray(names) || names.length > MAX_COLOURS) return null;
  const colorNamesAr = names.map(arabic);
  if (!colorNamesAr.every((c): c is string => typeof c === 'string')) return null; // no blank colour
  return { kind: 'TRANSLATE', nameAr, descriptionAr, materialAr, colorNamesAr };
}

/**
 * "ترجم تاني من العربي" and "ترجم الناقص": a TRANSLATE job from a saved product (`productId`) or
 * the Arabic on screen (`draft`). Null, with nothing created, when the source is not one. It writes
 * nothing to the product: the English comes back to the form, and only a person's save keeps it.
 * When the queue or the worker is down the job fails at once as `unavailable`, and the answer says
 * so (`queued: false`), as startSuggestions.
 */
export async function startTranslation(
  db: Db,
  userId: string,
  source: unknown,
  add: Enqueue = enqueue,
): Promise<{ jobId: string; queued: boolean } | null> {
  const subject = await translateSubject(db, source);
  if (!subject) return null;
  const { id: jobId } = await createJob(db, userId, 'TRANSLATE', subject);
  const queued = await add({ kind: 'TRANSLATE', jobId });
  if (!queued) await failJob(db, jobId, 'unavailable');
  return { jobId, queued };
}
