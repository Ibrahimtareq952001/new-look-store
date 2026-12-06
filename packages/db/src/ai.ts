/**
 * AI jobs and styled photos (P6). A job is a slow call the phone starts and polls; a style
 * result is written by the worker, possibly after the photo was already published.
 */
import {
  effectiveStyleStatus,
  STYLE_PENDING_LIMIT_MS,
  type AiJobKind,
  type AiJobSubject,
  type StyleStatus,
} from '@newlook/core';
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { Db } from './client';
import { isListedCode } from './catalog';
import { aiJobs, auditLogs, productImages, products, uploads, variants } from './schema';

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

/** QUEUED or RUNNING becomes RUNNING (a retry counts as another attempt); false once DONE or FAILED. */
export async function startJob(db: Db, id: string): Promise<boolean> {
  const rows = await db
    .update(aiJobs)
    .set({ status: 'RUNNING', attempts: sql`${aiJobs.attempts} + 1`, updatedAt: new Date() })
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

/** A job can fail before a worker starts it, so QUEUED fails too. */
export async function failJob(db: Db, id: string, error: string): Promise<void> {
  await db
    .update(aiJobs)
    .set({ status: 'FAILED', error, updatedAt: new Date() })
    .where(and(eq(aiJobs.id, id), inArray(aiJobs.status, ['QUEUED', 'RUNNING'])));
}

export async function getJob(
  db: Db,
  id: string,
): Promise<{
  kind: AiJobKind;
  status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';
  result: unknown;
  error: string | null;
  createdBy: string | null;
} | null> {
  const [row] = await db
    .select({
      kind: aiJobs.kind,
      status: aiJobs.status,
      result: aiJobs.result,
      error: aiJobs.error,
      createdBy: aiJobs.createdBy,
    })
    .from(aiJobs)
    .where(eq(aiJobs.id, id));
  return row ?? null;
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
    styledKey: r.styledKey ?? null,
    rejectedKey: r.rejectedKey ?? null,
    colorDelta: r.colorDelta ?? null,
    // PENDING starts the clock; any other status (a result, or a reset to NONE) stops it.
    stylePendingAt: r.status === 'PENDING' ? sql`now()` : null,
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
 * The add form's photo tags: the styling status to show for each of the person's own uploads among
 * `ids` (a PENDING past its limit is FAILED). Another person's upload, or one a save consumed, is left out.
 */
export async function uploadStyles(
  db: Db,
  userId: string,
  ids: string[],
  now: Date,
): Promise<{ id: string; styleStatus: StyleStatus }[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: uploads.id, styleStatus: uploads.styleStatus, stylePendingAt: uploads.stylePendingAt })
    .from(uploads)
    .where(and(inArray(uploads.id, ids), eq(uploads.userId, userId)));
  return rows.map((r) => ({ id: r.id, styleStatus: effectiveStyleStatus(r, now) }));
}

/**
 * Photos still PENDING after STYLE_PENDING_LIMIT_MS become FAILED: BullMQ can end a job without our
 * failure handler (stalled too often, an unrecoverable error, the worker stopping), and the worker
 * may be down. FAILED keeps the clean copy, which the site already shows, so the site is not called.
 * Each product photo changed gets a system audit row; uploads are not audited. Deleted photos stay as they are.
 */
export async function expireStaleStyling(db: Db, now: Date): Promise<{ uploads: number; images: number }> {
  const cutoff = new Date(now.getTime() - STYLE_PENDING_LIMIT_MS);
  const failed = { styleStatus: 'FAILED' as const, stylePendingAt: null };
  return db.transaction(async (tx) => {
    const ups = await tx
      .update(uploads)
      .set(failed)
      .where(and(eq(uploads.styleStatus, 'PENDING'), lt(uploads.stylePendingAt, cutoff)))
      .returning({ id: uploads.id });
    const imgs = await tx
      .update(productImages)
      .set(failed)
      .where(
        and(
          eq(productImages.styleStatus, 'PENDING'),
          lt(productImages.stylePendingAt, cutoff),
          isNull(productImages.deletedAt),
        ),
      )
      .returning({ variantId: productImages.variantId });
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
    return { uploads: ups.length, images: imgs.length };
  });
}
