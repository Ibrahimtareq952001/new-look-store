/**
 * The admin's side of the AI queue (P6): add jobs for the worker (apps/worker), never wait for one.
 * Whatever happens to Redis, the admin keeps working as in P5: `enqueue` answers false, it never
 * throws and never hangs.
 */
import 'server-only';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { AI_QUEUE, jobOptionsFor, type AiJobSubject, type AiQueueData } from '@newlook/core/ai';
import { products, uploads, variants, type Db } from '@newlook/db';
import { retryStyle, type Actor } from '@newlook/db/admin';
import { createJob, failJob, setStyleResult } from '@newlook/db/ai';
import { getRedis } from '@/lib/server/clients';

export type Enqueue = (data: AiQueueData) => Promise<boolean>;

/** How long an add may take before the queue counts as down. */
const ENQUEUE_TIMEOUT_MS = 2_000;
/** The AI service reads at most this many photos for one suggestion. */
const MAX_SUGGEST_PHOTOS = 3;

/** A translation's Arabic: at most this long a text, and this many colours (a product has a few). */
const MAX_TEXT = 5_000;
const MAX_COLOURS = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A queue on this connection. BullMQ waits for Redis to be ready before its first command, and with
 * Redis down that wait never ends; `skipWaitingForReady` and `skipVersionCheck` make an add go
 * straight to the connection, which fails it, and the timeout covers a Redis that never answers.
 * An add that timed out may still land if Redis comes back; the worker then finds the job already
 * failed or the photo no longer PENDING, and does nothing with the result.
 */
export function createEnqueue(
  connection: Redis,
  opts: { prefix?: string; timeoutMs?: number } = {},
): { enqueue: Enqueue; close: () => Promise<void> } {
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer in ${timeoutMs} ms`)), timeoutMs);
    });
    try {
      await Promise.race([queue.add(data.kind, data, { ...options, jobId }), late]);
      return true;
    } catch (e) {
      console.error(`enqueue ${data.kind} failed: ${e instanceof Error ? e.message : 'error'}`);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  return { enqueue, close: () => queue.close() };
}

const g = globalThis as unknown as { __newlookAiQueue?: ReturnType<typeof createEnqueue> };

/**
 * Add a job for the worker, on the app's shared Redis. False when it could not be queued.
 * AI_QUEUE_PREFIX must match the worker's (the e2e run uses its own, apart from a dev worker).
 */
export function enqueue(data: AiQueueData): Promise<boolean> {
  const prefix = process.env.AI_QUEUE_PREFIX?.trim();
  g.__newlookAiQueue ??= createEnqueue(getRedis(), prefix ? { prefix } : {});
  return g.__newlookAiQueue.enqueue(data);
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
 * path as queueStyling, for a product photo. retryStyle marks it PENDING (audited, as the person),
 * then STYLE is queued for it. If the queue is down the photo goes back to FAILED (unless a result
 * already landed), so it shows its "جرّب تاني" again instead of waiting for a job that never runs.
 * Throws what retryStyle throws (an unknown or deleted photo).
 */
export async function restyle(
  db: Db,
  actor: Actor,
  imageId: string,
  add: Enqueue = enqueue,
): Promise<{ code: string; queued: boolean }> {
  const { code } = await retryStyle(db, actor, imageId);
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
 * is not one of their uploads (nothing is created then). When the queue is down the job fails at
 * once as `unavailable`, and its id still comes back, so the form shows that state straight away.
 */
export async function startSuggestions(
  db: Db,
  userId: string,
  uploadIds: string[],
  add: Enqueue = enqueue,
): Promise<{ jobId: string } | null> {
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
  if (!(await add({ kind: 'SUGGEST', jobId }))) await failJob(db, jobId, 'unavailable');
  return { jobId };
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
 * When the queue is down the job fails at once as `unavailable`, and its id still comes back.
 */
export async function startTranslation(
  db: Db,
  userId: string,
  source: unknown,
  add: Enqueue = enqueue,
): Promise<{ jobId: string } | null> {
  const subject = await translateSubject(db, source);
  if (!subject) return null;
  const { id: jobId } = await createJob(db, userId, 'TRANSLATE', subject);
  if (!(await add({ kind: 'TRANSLATE', jobId }))) await failJob(db, jobId, 'unavailable');
  return { jobId };
}
