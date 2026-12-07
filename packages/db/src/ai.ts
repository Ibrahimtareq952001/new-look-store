/**
 * AI jobs and styled photos (P6). A job is a slow call the phone starts and polls; a style
 * result is written by the worker, possibly after the photo was already published.
 */
import {
  aiItemFailure,
  effectiveStyleStatus,
  siteShowsStyled,
  type AiJobKind,
  type AiJobSubject,
  type StyleStatus,
  type StyleTarget,
} from '@newlook/core';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from './client';
import { isListedCode } from './catalog';
import { aiJobs, aiQueueState, auditLogs, productImages, products, uploads, variants } from './schema';

/** What a reader knows that the database does not: whether the worker's heartbeat is there (Redis). */
export type WorkerView = { alive: boolean };

export async function createJob<K extends AiJobKind>(
  db: Db,
  actorId: string | null,
  kind: K,
  subject: Extract<AiJobSubject, { kind: K }>,
): Promise<{ id: string }> {
  const [row] = await db
    .insert(aiJobs)
    .values({ kind, subject, createdBy: actorId })
    .returning({ id: aiJobs.id });
  return { id: row!.id };
}

/**
 * QUEUED or RUNNING becomes RUNNING (a retry counts as another attempt), started at `now`: its
 * running limit counts from here (decision 2026-12-07). False once DONE or FAILED.
 */
export async function startJob(db: Db, id: string, now: Date = new Date()): Promise<boolean> {
  const rows = await db
    .update(aiJobs)
    .set({ status: 'RUNNING', attempts: sql`${aiJobs.attempts} + 1`, startedAt: now, updatedAt: new Date() })
    .where(and(eq(aiJobs.id, id), inArray(aiJobs.status, ['QUEUED', 'RUNNING'])))
    .returning({ id: aiJobs.id });
  return rows.length === 1;
}

/** Only a RUNNING job finishes, so a second finish changes nothing. */
export async function finishJob(db: Db, id: string, result: unknown): Promise<void> {
  await db
    .update(aiJobs)
    .set({ status: 'DONE', result, updatedAt: new Date() })
    .where(and(eq(aiJobs.id, id), eq(aiJobs.status, 'RUNNING')));
}

/**
 * A job can fail before a worker starts it, so QUEUED fails too. `onlyIf`: only from that status, so
 * a fail decided on a QUEUED job does not land on one the worker started in the meantime.
 */
export async function failJob(
  db: Db,
  id: string,
  error: string,
  opts: { onlyIf?: 'QUEUED' | 'RUNNING' } = {},
): Promise<void> {
  await db
    .update(aiJobs)
    .set({ status: 'FAILED', error, updatedAt: new Date() })
    .where(
      and(eq(aiJobs.id, id), inArray(aiJobs.status, opts.onlyIf ? [opts.onlyIf] : ['QUEUED', 'RUNNING'])),
    );
}

export type AiJobRow = {
  kind: AiJobKind;
  status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';
  result: unknown;
  error: string | null;
  createdBy: string | null;
  createdAt: Date;
  startedAt: Date | null;
};

export async function getJob(db: Db, id: string): Promise<AiJobRow | null> {
  const [row] = await db
    .select({
      kind: aiJobs.kind,
      status: aiJobs.status,
      result: aiJobs.result,
      error: aiJobs.error,
      createdBy: aiJobs.createdBy,
      createdAt: aiJobs.createdAt,
      startedAt: aiJobs.startedAt,
    })
    .from(aiJobs)
    .where(eq(aiJobs.id, id));
  return row ?? null;
}

/** The worker finished an item (DONE or FAILED, any kind) at `at`: the queue moved. It only moves forward. */
export async function markQueueMoved(db: Db, at: Date): Promise<void> {
  await db
    .insert(aiQueueState)
    .values({ id: 1, movedAt: at })
    .onConflictDoUpdate({
      target: aiQueueState.id,
      set: { movedAt: sql`greatest(${aiQueueState.movedAt}, excluded.moved_at)` },
    });
}

/** When the worker last finished an item; null when it never has. */
export async function queueMovedAt(db: Db): Promise<Date | null> {
  const [row] = await db
    .select({ at: aiQueueState.movedAt })
    .from(aiQueueState)
    .where(eq(aiQueueState.id, 1));
  return row?.at ?? null;
}

const jobFailure = (
  job: Pick<AiJobRow, 'kind' | 'createdAt' | 'startedAt'>,
  view: WorkerView,
  movedAt: Date | null,
  now: Date,
) =>
  aiItemFailure(
    { kind: job.kind, queuedAt: job.createdAt, startedAt: job.startedAt },
    { alive: view.alive, movedAt },
    now,
  );

/**
 * The jobs route's read (decision 2026-12-07): a QUEUED or RUNNING job that the one rule fails
 * (aiItemFailure: no heartbeat, past its running limit, or a queue stalled for 10 minutes) is
 * failed in the database first, and answered as stored. `runningMs`: how long a RUNNING job has run,
 * so the phone waits only for the rest of its limit; null otherwise.
 */
export async function checkJob(
  db: Db,
  id: string,
  view: WorkerView,
  now: Date,
): Promise<(AiJobRow & { runningMs: number | null }) | null> {
  let job = await getJob(db, id);
  if (!job) return null;
  if (job.status === 'QUEUED' || job.status === 'RUNNING') {
    const failure = jobFailure(job, view, await queueMovedAt(db), now);
    if (failure) {
      await failJob(db, id, failure, { onlyIf: job.status });
      job = (await getJob(db, id))!;
    }
  }
  const runningMs =
    job.status === 'RUNNING' && job.startedAt ? Math.max(0, now.getTime() - job.startedAt.getTime()) : null;
  return { ...job, runningMs };
}

/**
 * The worker's sweep for jobs (expiry.ts): every QUEUED or RUNNING job the same rule fails, failed
 * from the status it was judged in, so a job nobody is polling any more does not wait forever.
 * The worker is running, so its heartbeat counts as there. Returns how many it failed.
 */
export async function expireStaleJobs(db: Db, now: Date): Promise<number> {
  const movedAt = await queueMovedAt(db);
  const open = await db
    .select({
      id: aiJobs.id,
      kind: aiJobs.kind,
      status: aiJobs.status,
      createdAt: aiJobs.createdAt,
      startedAt: aiJobs.startedAt,
    })
    .from(aiJobs)
    .where(inArray(aiJobs.status, ['QUEUED', 'RUNNING']));
  let n = 0;
  for (const job of open) {
    const failure = jobFailure(job, { alive: true }, movedAt, now);
    if (!failure) continue;
    await failJob(db, job.id, failure, { onlyIf: job.status as 'QUEUED' | 'RUNNING' });
    n++;
  }
  return n;
}

/**
 * Records a styling result. An `uploadId` target updates the upload first, then any product
 * photo made from it (a save deletes the upload row but keeps `upload_id` on the photo).
 * Deleted photos are skipped. A final status (READY, FAILED, COLOR_CHANGED) only lands on rows that
 * are still PENDING, so a late result never overwrites a photo that was reset or already finished;
 * a PENDING write always applies. Returns the product code when a listed product's photo changed,
 * so the caller can refresh the site.
 * `rejectedKey` is COLOR_CHANGED's private copy for StateBadImage (Task 9b); every other status
 * clears it, so a retry (PENDING) or a later READY lets it go. The object itself is never deleted.
 * `styledKey` changes only on READY: any other result leaves the previous styled copy, which the
 * site keeps showing (decision 2026-12-07, 35110ee).
 */
export async function setStyleResult(
  db: Db,
  target: { uploadId: string } | { imageId: string },
  r: { status: StyleStatus; styledKey?: string; rejectedKey?: string; colorDelta?: number },
): Promise<{ code: string | null }> {
  if (r.status === 'READY' && !r.styledKey) throw new Error('a READY style result needs a styledKey');
  if (r.rejectedKey && r.status !== 'COLOR_CHANGED')
    throw new Error('only a COLOR_CHANGED style result keeps a rejectedKey');
  const set = {
    styleStatus: r.status,
    ...(r.status === 'READY' ? { styledKey: r.styledKey! } : {}),
    rejectedKey: r.rejectedKey ?? null,
    colorDelta: r.colorDelta ?? null,
    // PENDING starts the clock; any other status (a result, or a reset to NONE) stops it. Either way
    // the photo is no longer being styled: a new PENDING waits in the queue again.
    stylePendingAt: r.status === 'PENDING' ? sql`now()` : null,
    styleStartedAt: null,
  };

  const pendingOnly = (col: typeof uploads.styleStatus | typeof productImages.styleStatus) =>
    r.status === 'PENDING' ? undefined : eq(col, 'PENDING');

  const changed = await db.transaction(async (tx) => {
    if ('uploadId' in target)
      await tx
        .update(uploads)
        .set(set)
        .where(and(eq(uploads.id, target.uploadId), pendingOnly(uploads.styleStatus)));
    const imageWhere =
      'uploadId' in target
        ? eq(productImages.uploadId, target.uploadId)
        : eq(productImages.id, target.imageId);
    const rows = await tx
      .update(productImages)
      .set(set)
      .where(and(imageWhere, isNull(productImages.deletedAt), pendingOnly(productImages.styleStatus)))
      .returning({ variantId: productImages.variantId });
    if (rows.length === 0) return null;
    const [p] = await tx
      .select({ code: products.code })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(eq(variants.id, rows[0]!.variantId));
    await tx.insert(auditLogs).values({
      userId: null,
      action: 'image.styled',
      entity: 'product',
      entityId: p!.code,
      diff: { status: r.status },
    });
    return p!.code;
  });

  return { code: changed && (await isListedCode(db, changed)) ? changed : null };
}

/**
 * Whether `key` is the rejected styled copy of a live product photo (not deleted, on a live colour):
 * the only keys /admin/api/photos/rejected serves from the private originals bucket (Task 9b).
 */
export async function isRejectedKey(db: Db, key: string): Promise<boolean> {
  if (!key) return false;
  const rows = await db
    .select({ id: productImages.id })
    .from(productImages)
    .innerJoin(variants, eq(variants.id, productImages.variantId))
    .where(
      and(eq(productImages.rejectedKey, key), isNull(productImages.deletedAt), isNull(variants.deletedAt)),
    )
    .limit(1);
  return rows.length === 1;
}

/**
 * A PENDING photo's styling: the worker began it at `at`, right before the AI call (its 3 minutes
 * count from here), or (`at` null) it is waiting again, as after an attempt that the queue retries.
 * Only a PENDING upload or live photo changes, found as setStyleResult finds them.
 */
async function setStyleStarted(db: Db, target: StyleTarget, at: Date | null): Promise<void> {
  await db.transaction(async (tx) => {
    if ('uploadId' in target)
      await tx
        .update(uploads)
        .set({ styleStartedAt: at })
        .where(and(eq(uploads.id, target.uploadId), eq(uploads.styleStatus, 'PENDING')));
    await tx
      .update(productImages)
      .set({ styleStartedAt: at })
      .where(
        and(
          'uploadId' in target
            ? eq(productImages.uploadId, target.uploadId)
            : eq(productImages.id, target.imageId),
          isNull(productImages.deletedAt),
          eq(productImages.styleStatus, 'PENDING'),
        ),
      );
  });
}

export const markStyleStarted = (db: Db, target: StyleTarget, at: Date) => setStyleStarted(db, target, at);
export const clearStyleStarted = (db: Db, target: StyleTarget) => setStyleStarted(db, target, null);

/**
 * The add form's photo tags: the styling status to show for each of the person's own uploads among
 * `ids` (effectiveStyleStatus: a PENDING the 2026-12-07 rule fails is FAILED, and every PENDING is
 * FAILED with no worker heartbeat). Another person's upload, or one a save consumed, is left out.
 */
export async function uploadStyles(
  db: Db,
  userId: string,
  ids: string[],
  now: Date,
  view: WorkerView,
): Promise<{ id: string; styleStatus: StyleStatus }[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: uploads.id,
      styleStatus: uploads.styleStatus,
      styledKey: uploads.styledKey,
      stylePendingAt: uploads.stylePendingAt,
      styleStartedAt: uploads.styleStartedAt,
    })
    .from(uploads)
    .where(and(inArray(uploads.id, ids), eq(uploads.userId, userId)));
  const queue = {
    alive: view.alive,
    movedAt: rows.some((r) => r.styleStatus === 'PENDING') ? await queueMovedAt(db) : null,
  };
  // An upload keeps its styled copy into the photo it becomes (siteShowsStyled), so it is READY here.
  return rows.map((r) => ({
    id: r.id,
    styleStatus: siteShowsStyled({ styledKey: r.styledKey, useOriginal: false })
      ? ('READY' as const)
      : effectiveStyleStatus(r, now, queue),
  }));
}

/**
 * Photos still PENDING that the 2026-12-07 rule fails become FAILED: running past 3 minutes, or
 * waiting while the queue has not moved for 10 minutes. BullMQ can end a job without our failure
 * handler (stalled too often, an unrecoverable error, the worker stopping). The worker runs this, so
 * its heartbeat counts as there. A row is failed only if it is still as it was judged (a result or a
 * start in the meantime wins). FAILED keeps the clean copy, which the site already shows, so the site
 * is not called. Each product photo changed gets a system audit row; uploads are not audited.
 * Deleted photos stay as they are.
 */
export async function expireStaleStyling(db: Db, now: Date): Promise<{ uploads: number; images: number }> {
  const queue = { alive: true, movedAt: await queueMovedAt(db) };
  const stale = (r: { stylePendingAt: Date | null; styleStartedAt: Date | null }) =>
    effectiveStyleStatus({ styleStatus: 'PENDING', ...r }, now, queue) === 'FAILED';
  const failed = { styleStatus: 'FAILED' as const, stylePendingAt: null, styleStartedAt: null };
  const same = (
    col: {
      pending: typeof uploads.stylePendingAt | typeof productImages.stylePendingAt;
      started: typeof uploads.styleStartedAt | typeof productImages.styleStartedAt;
    },
    r: { stylePendingAt: Date | null; styleStartedAt: Date | null },
  ) =>
    sql`${col.pending} IS NOT DISTINCT FROM ${r.stylePendingAt} AND ${col.started} IS NOT DISTINCT FROM ${r.styleStartedAt}`;

  return db.transaction(async (tx) => {
    const pendingUps = await tx
      .select({
        id: uploads.id,
        stylePendingAt: uploads.stylePendingAt,
        styleStartedAt: uploads.styleStartedAt,
      })
      .from(uploads)
      .where(eq(uploads.styleStatus, 'PENDING'));
    let ups = 0;
    for (const r of pendingUps.filter(stale)) {
      const done = await tx
        .update(uploads)
        .set(failed)
        .where(
          and(
            eq(uploads.id, r.id),
            eq(uploads.styleStatus, 'PENDING'),
            same({ pending: uploads.stylePendingAt, started: uploads.styleStartedAt }, r),
          ),
        )
        .returning({ id: uploads.id });
      ups += done.length;
    }

    const pendingImgs = await tx
      .select({
        id: productImages.id,
        stylePendingAt: productImages.stylePendingAt,
        styleStartedAt: productImages.styleStartedAt,
      })
      .from(productImages)
      .where(and(eq(productImages.styleStatus, 'PENDING'), isNull(productImages.deletedAt)));
    const imgs: { variantId: string }[] = [];
    for (const r of pendingImgs.filter(stale)) {
      imgs.push(
        ...(await tx
          .update(productImages)
          .set(failed)
          .where(
            and(
              eq(productImages.id, r.id),
              eq(productImages.styleStatus, 'PENDING'),
              same({ pending: productImages.stylePendingAt, started: productImages.styleStartedAt }, r),
            ),
          )
          .returning({ variantId: productImages.variantId })),
      );
    }
    if (imgs.length > 0) {
      const rows = await tx
        .select({ id: variants.id, code: products.code })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .where(inArray(variants.id, [...new Set(imgs.map((i) => i.variantId))]));
      const codeOf = new Map(rows.map((r) => [r.id, r.code]));
      await tx.insert(auditLogs).values(
        imgs.map((i) => ({
          userId: null,
          action: 'image.styled',
          entity: 'product',
          entityId: codeOf.get(i.variantId)!,
          diff: { status: 'FAILED', reason: 'stale' },
        })),
      );
    }
    return { uploads: ups, images: imgs.length };
  });
}
