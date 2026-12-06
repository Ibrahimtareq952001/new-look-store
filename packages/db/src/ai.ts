/**
 * AI jobs and styled photos (P6). A job is a slow call the phone starts and polls; a style
 * result is written by the worker, possibly after the photo was already published.
 */
import type { AiJobKind, AiJobSubject, StyleStatus } from '@newlook/core';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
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
 */
export async function setStyleResult(
  db: Db,
  target: { uploadId: string } | { imageId: string },
  r: { status: StyleStatus; styledKey?: string; colorDelta?: number },
): Promise<{ code: string | null }> {
  if (r.status === 'READY' && !r.styledKey) throw new Error('a READY style result needs a styledKey');
  const set = { styleStatus: r.status, styledKey: r.styledKey ?? null, colorDelta: r.colorDelta ?? null };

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
