/** What the worker does for each kind of job. A job's own state lives in Postgres; the queue only wakes us. */
import { randomUUID } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { AI_RUNNING_LIMIT_MS, type AiQueueData, type StyleTarget } from '@newlook/core/ai';
import { OCCASIONS } from '@newlook/core/catalog';
import { aiJobs, productImages, productTypes, uploads, type Db } from '@newlook/db';
import {
  clearStyleStarted,
  failJob,
  finishJob,
  markStyleStarted,
  setStyleResult,
  startJob,
} from '@newlook/db/ai';
import { and, eq, isNull } from 'drizzle-orm';
import { AiError, type AiClient, type AiFailure } from './ai-client';
import { styleImage } from './style';

export type Deps = {
  db: Db;
  s3: S3Client;
  publicBucket: string;
  /** Private: the rejected styled copies go here, under `rejected/` (Task 9b). */
  originalsBucket: string;
  ai: AiClient;
  siteUrl: string;
  internalToken: string;
  log?: (message: string) => void;
  /** The clock for start times, running limits and the queue's moves; a test fakes it. */
  now?: () => Date;
};

const nowOf = (deps: Deps) => (deps.now ?? (() => new Date()))();

const log = (deps: Deps, message: string) => (deps.log ?? ((m) => console.error(m)))(message);

async function readPublic(deps: Deps, key: string): Promise<Buffer> {
  const out = await deps.s3.send(new GetObjectCommand({ Bucket: deps.publicBucket, Key: key }));
  return Buffer.from(await out.Body!.transformToByteArray());
}

/**
 * Runs one SUGGEST or TRANSLATE job: start it, call the AI within its running limit (60 s for a
 * translation, 150 s for suggestions, from this start; decision 2026-12-07), finish or fail it.
 * A second delivery of a finished job does nothing. The AI failing never throws.
 */
async function runAiJob<K extends 'SUGGEST' | 'TRANSLATE'>(
  deps: Deps,
  jobId: string,
  kind: K,
  call: (subject: Extract<AiJobSubjectOf, { kind: K }>, budgetS: () => number) => Promise<unknown>,
): Promise<void> {
  const [row] = await deps.db.select().from(aiJobs).where(eq(aiJobs.id, jobId));
  if (!row || row.subject.kind !== kind) return;
  const startedAt = nowOf(deps);
  if (!(await startJob(deps.db, jobId, startedAt))) return; // already DONE or FAILED

  const budgetS = () => (AI_RUNNING_LIMIT_MS[kind] - (nowOf(deps).getTime() - startedAt.getTime())) / 1000;
  try {
    const result = await call(row.subject as Extract<AiJobSubjectOf, { kind: K }>, budgetS);
    await finishJob(deps.db, jobId, result);
  } catch (e) {
    if (!(e instanceof AiError || e instanceof PhotoUnavailableError)) throw e;
    await failJob(deps.db, jobId, e instanceof AiError ? e.reason : ('unavailable' satisfies AiFailure));
  }
}

type AiJobSubjectOf = typeof aiJobs.$inferSelect.subject;

class PhotoUnavailableError extends Error {}

/** Never lets a call start with no time left: the remaining budget is read right before it. */
function remaining(budgetS: () => number): number {
  const left = budgetS();
  if (left <= 0) throw new AiError('timeout');
  return left;
}

export function handleSuggest(deps: Deps, jobId: string): Promise<void> {
  return runAiJob(deps, jobId, 'SUGGEST', async (subject, budgetS) => {
    remaining(budgetS);
    let images: Buffer[];
    try {
      images = await Promise.all(subject.keys.map((k) => readPublic(deps, k)));
    } catch {
      throw new PhotoUnavailableError();
    }
    const types = await deps.db
      .select({ key: productTypes.key, nameAr: productTypes.nameAr })
      .from(productTypes);
    const occasions = OCCASIONS.map((o) => o.key);
    return deps.ai.suggest({ images, types, occasions }, remaining(budgetS));
  });
}

export function handleTranslate(deps: Deps, jobId: string): Promise<void> {
  return runAiJob(deps, jobId, 'TRANSLATE', (subject, budgetS) => {
    const { nameAr, descriptionAr, materialAr, colorNamesAr } = subject;
    return deps.ai.translate({ nameAr, descriptionAr, materialAr, colorNamesAr }, remaining(budgetS));
  });
}

/**
 * The clean copy to style: an upload's public copy, or (after a save deleted the upload) the photo
 * made from it. Null when there is nothing to style: the photo is gone, or its styling is no longer
 * PENDING (it expired, the person kept the original, or a duplicate job finds the result already in).
 */
async function sourceKey(db: Db, target: StyleTarget): Promise<string | null> {
  if ('uploadId' in target) {
    const [u] = await db
      .select({ key: uploads.publicKey, status: uploads.styleStatus })
      .from(uploads)
      .where(eq(uploads.id, target.uploadId));
    if (u) return u.status === 'PENDING' ? u.key : null;
  }
  const [img] = await db
    .select({ key: productImages.processedKey, status: productImages.styleStatus })
    .from(productImages)
    .where(
      and(
        'uploadId' in target
          ? eq(productImages.uploadId, target.uploadId)
          : eq(productImages.id, target.imageId),
        isNull(productImages.deletedAt),
      ),
    )
    .limit(1);
  return img?.status === 'PENDING' ? img.key : null;
}

async function tellSite(deps: Deps, code: string): Promise<void> {
  try {
    const res = await fetch(`${deps.siteUrl}/api/internal/site-changed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${deps.internalToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 503)
      // The token itself is never logged.
      log(
        deps,
        `site-changed answered 503 for ${code}: the web refuses a placeholder INTERNAL_TOKEN in production; set the same real token in both`,
      );
    else if (!res.ok) log(deps, `site-changed answered ${res.status} for ${code}`);
  } catch (e) {
    // The result is saved; the site catches up when its cache expires. Do not redo the styling for this.
    log(deps, `site-changed failed for ${code}: ${e instanceof Error ? e.message : 'error'}`);
  }
}

/**
 * Where a rejected styled copy is kept: the private originals bucket, one fixed key per target, so
 * a later rejection overwrites it. Originals are `{yyyy}/{mm}/{uuid}.{ext}`, so `rejected/` can't collide.
 */
const rejectedKeyOf = (target: StyleTarget) =>
  `rejected/${'uploadId' in target ? target.uploadId : target.imageId}.webp`;

/**
 * Styles one photo. Right before the AI call the photo is marked started: its 3 minutes count from
 * there (decision 2026-12-07). An AI failure throws, so the queue retries (STYLE has 2 attempts),
 * and the photo is waiting again until that attempt starts. A result the colour check or the mask
 * rejects is a result, written as FAILED or COLOR_CHANGED. A COLOR_CHANGED card is stored privately
 * (never in the public bucket) for StateBadImage.
 */
export async function handleStyle(deps: Deps, target: StyleTarget): Promise<void> {
  const key = await sourceKey(deps.db, target);
  if (!key) return; // gone or no longer PENDING: no AI call, no put, no result, nothing to retry
  const clean = await readPublic(deps, key);
  await markStyleStarted(deps.db, target, nowOf(deps));
  let r: Awaited<ReturnType<typeof styleImage>>;
  try {
    r = await styleImage(deps, clean);
  } catch (e) {
    await clearStyleStarted(deps.db, target).catch(() => undefined); // the retry's own start counts
    throw e;
  }

  let styledKey: string | undefined;
  let rejectedKey: string | undefined;
  if (r.status === 'COLOR_CHANGED' && r.data) {
    // The warning matters more than the copy: a failed put is logged and the result still lands,
    // with no rejected_key, so the screen shows the original alone. Throwing would make the queue
    // redo the cutout and end as FAILED, and the family would lose "لون القطعة اتغيّر".
    const key = rejectedKeyOf(target);
    try {
      await deps.s3.send(
        new PutObjectCommand({
          Bucket: deps.originalsBucket,
          Key: key,
          Body: r.data,
          ContentType: 'image/webp',
        }),
      );
      rejectedKey = key;
    } catch (e) {
      log(deps, `rejected copy not stored at ${key}: ${e instanceof Error ? e.name : 'error'}`);
    }
  }
  if (r.status === 'READY') {
    styledKey = `styled/${randomUUID()}.webp`;
    await deps.s3.send(
      new PutObjectCommand({
        Bucket: deps.publicBucket,
        Key: styledKey,
        Body: r.data!,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }
  const { code } = await setStyleResult(deps.db, target, {
    status: r.status,
    ...(styledKey ? { styledKey } : {}),
    ...(rejectedKey ? { rejectedKey } : {}),
    ...(r.colorDelta !== undefined ? { colorDelta: r.colorDelta } : {}),
  });
  if (code) await tellSite(deps, code);
}

export function processAiJob(deps: Deps, data: AiQueueData): Promise<void> {
  switch (data.kind) {
    case 'SUGGEST':
      return handleSuggest(deps, data.jobId);
    case 'TRANSLATE':
      return handleTranslate(deps, data.jobId);
    case 'STYLE':
      return handleStyle(deps, data.target);
  }
}

/** The last attempt failed (the AI is down twice, or something broke): record it so the screen stops waiting. */
export async function handleFinalFailure(deps: Deps, data: AiQueueData): Promise<void> {
  if (data.kind === 'STYLE') {
    const { code } = await setStyleResult(deps.db, data.target, { status: 'FAILED' });
    if (code) await tellSite(deps, code);
  } else {
    await failJob(deps.db, data.jobId, 'unavailable');
  }
}
