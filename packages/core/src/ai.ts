/** Suggestions from photos: what the AI may fill in, and which photo the site shows. */
import type { ProductFormInput } from './admin';

export type StyleStatus = 'NONE' | 'PENDING' | 'READY' | 'FAILED' | 'COLOR_CHANGED';

export type AiJobKind = 'SUGGEST' | 'TRANSLATE';

/** What a job works on, captured when it is created (a save deletes the uploads rows). */
export type AiJobSubject =
  | { kind: 'SUGGEST'; keys: string[] }
  | {
      kind: 'TRANSLATE';
      nameAr: string;
      descriptionAr: string | null;
      materialAr: string | null;
      colorNamesAr: string[];
    };

/** What the AI suggests. No material: the person types it, the AI only translates it (decision 2026-12-06). */
export type Suggestion = {
  nameAr: string | null;
  descriptionAr: string | null;
  typeKey: string | null;
  occasions: string[];
  colorNameAr: string | null;
  nameEn: string | null;
  descriptionEn: string | null;
  colorNameEn: string | null;
};

/** What the AI service answers to /translate. A colour it cannot translate is null; one entry per Arabic colour. */
export type AiTranslation = {
  nameEn: string | null;
  descriptionEn: string | null;
  materialEn: string | null;
  colorNamesEn: (string | null)[];
};

export type FormField =
  | 'nameAr'
  | 'descriptionAr'
  | 'typeKey'
  | 'occasions'
  | 'colorNameAr'
  | 'nameEn'
  | 'descriptionEn'
  /** Only ever marked by a translation of the typed الخامة (Task 10), never by a suggestion. */
  | 'materialEn'
  | 'colorNameEn';

export type SuggestibleForm = Pick<
  ProductFormInput,
  | 'nameAr'
  | 'descriptionAr'
  | 'materialAr'
  | 'nameEn'
  | 'descriptionEn'
  | 'materialEn'
  | 'typeKey'
  | 'occasions'
  | 'colour'
>;

const TEXT_FIELDS = ['nameAr', 'descriptionAr', 'nameEn', 'descriptionEn', 'typeKey'] as const;

/**
 * An English field and its Arabic pair: the suggestion's English translates the suggestion's own
 * Arabic, so it fills only beside it (final review 2, Important 2).
 */
const ARABIC_OF: Partial<Record<FormField, FormField>> = {
  nameEn: 'nameAr',
  descriptionEn: 'descriptionAr',
  colorNameEn: 'colorNameAr',
};

const blank = (v: string | null | undefined) => v == null || v.trim() === '';

/**
 * Fills a field only when it is empty and the person has not touched it, and an English field only
 * when its Arabic pair was filled by this same suggestion. Never mutates `form`.
 */
export function mergeSuggestion<F extends SuggestibleForm>(
  form: F,
  s: Suggestion,
  touched: ReadonlySet<FormField>,
): { form: F; suggested: Set<FormField> } {
  const out: F = { ...form, colour: { ...form.colour } };
  const suggested = new Set<FormField>();
  const paired = (k: FormField) => {
    const ar = ARABIC_OF[k];
    return ar === undefined || suggested.has(ar);
  };

  for (const k of TEXT_FIELDS) {
    const v = s[k];
    if (!touched.has(k) && blank(form[k]) && !blank(v) && paired(k)) {
      out[k] = v as F[typeof k];
      suggested.add(k);
    }
  }
  const colours = [
    ['colorNameAr', 'nameAr'],
    ['colorNameEn', 'nameEn'],
  ] as const;
  for (const [field, key] of colours) {
    const v = s[field];
    if (!touched.has(field) && blank(form.colour[key]) && !blank(v) && paired(field)) {
      out.colour[key] = v as string;
      suggested.add(field);
    }
  }
  if (!touched.has('occasions') && form.occasions.length === 0 && s.occasions.length > 0) {
    out.occasions = [...s.occasions];
    suggested.add('occasions');
  }
  return { form: out, suggested };
}

/**
 * Whether the site shows the styled copy: there is one and the family did not keep the original.
 * The status does not matter (styledKey only ever holds a READY result, decision 2026-12-07,
 * 35110ee). The one definition: imageKeyOf, the admin's tags and screens use it, and the SQL
 * displayKey (packages/db/src/catalog.ts) is pinned to it by a test.
 */
export function siteShowsStyled(i: { styledKey: string | null; useOriginal: boolean }): boolean {
  return !!i.styledKey && !i.useOriginal;
}

/**
 * The photo the site shows: the styled one whenever there is one and the family did not pick the
 * original. styledKey only ever holds a READY result (setStyleResult), so a new styling, or one that
 * fails, leaves the previous styled copy on the site (decision 2026-12-07, 35110ee).
 */
export function imageKeyOf(i: {
  processedKey: string | null;
  styledKey: string | null;
  styleStatus?: StyleStatus;
  useOriginal: boolean;
}): string | null {
  return siteShowsStyled(i) ? i.styledKey : i.processedKey;
}

/**
 * How long the worker may work on one item, counted from the moment it starts it, never from its
 * queueing (decision 2026-12-07). Provisional until Task 5's measurements.
 */
export const AI_RUNNING_LIMIT_MS = { TRANSLATE: 60_000, SUGGEST: 150_000, STYLE: 180_000 } as const;

/**
 * An item still waiting fails only when the queue has not moved for this long: "moved" is the
 * worker finishing any item, DONE or FAILED, of any kind (decision 2026-12-07, choice أ). It replaces
 * NLK-94's 10 minutes from PENDING, so a photo behind a slow but working queue never fails.
 */
export const AI_QUEUE_STALL_MS = 10 * 60_000;

/** The worker refreshes its heartbeat this often while it runs... */
export const WORKER_BEAT_MS = 30_000;
/** ...and a heartbeat older than this is a worker that is down (the compose healthcheck's 90 s). */
export const WORKER_ALIVE_TTL_MS = 90_000;
/** How long the phone waits past a running limit, for the poll that brings the server's answer. */
export const AI_CLIENT_GRACE_MS = 5_000;

/** The Redis key the worker keeps while it runs, named from the queue prefix (AI_QUEUE_PREFIX; BullMQ's `bull` when unset). */
export function workerAliveKey(prefix: string | undefined): string {
  return `${prefix || 'bull'}:worker-alive`;
}

/** What the reader knows of the queue: whether the worker's heartbeat is there, and when the queue last moved. */
export type AiQueueView = { alive: boolean; movedAt: Date | null };

/** Why an item the worker has not finished counts as failed. */
export type AiItemFailure = 'unavailable' | 'stalled' | 'timeout';

/**
 * The one rule for an item the worker has not finished (a QUEUED or RUNNING job, a PENDING photo),
 * used by the worker's sweep, the web's reads and the jobs route alike (decision 2026-12-07):
 * no heartbeat → `unavailable` at once; started → `timeout` past its running limit; waiting →
 * `stalled` once `max(its queueing, the queue's last move)` is over 10 minutes ago. Null: still fine.
 * An item with no queueing time can't be judged, and fails (NLK-94's "PENDING with no start time").
 */
export function aiItemFailure(
  item: { kind: AiQueueData['kind']; queuedAt: Date | null; startedAt: Date | null },
  queue: AiQueueView,
  now: Date,
): AiItemFailure | null {
  if (!queue.alive) return 'unavailable';
  const t = now.getTime();
  if (item.startedAt) return t - item.startedAt.getTime() > AI_RUNNING_LIMIT_MS[item.kind] ? 'timeout' : null;
  if (!item.queuedAt) return 'stalled';
  const since = Math.max(item.queuedAt.getTime(), queue.movedAt?.getTime() ?? 0);
  return t - since > AI_QUEUE_STALL_MS ? 'stalled' : null;
}

/**
 * The status to show: a PENDING the rule above fails is FAILED, so a dead or stuck worker cannot
 * leave a photo "cleaning" forever, and a photo waiting behind a working queue stays PENDING.
 */
export function effectiveStyleStatus(
  s: { styleStatus: StyleStatus; stylePendingAt: Date | null; styleStartedAt: Date | null },
  now: Date,
  queue: AiQueueView,
): StyleStatus {
  if (s.styleStatus !== 'PENDING') return s.styleStatus;
  const failed = aiItemFailure(
    { kind: 'STYLE', queuedAt: s.stylePendingAt, startedAt: s.styleStartedAt },
    queue,
    now,
  );
  return failed ? 'FAILED' : 'PENDING';
}

/** The BullMQ queue the web app fills and the worker drains. Lives here so `apps/web` can enqueue without importing the worker. */
export const AI_QUEUE = 'ai';

export type StyleTarget = { uploadId: string } | { imageId: string };

export type AiQueueData =
  { kind: 'SUGGEST' | 'TRANSLATE'; jobId: string } | { kind: 'STYLE'; target: StyleTarget };

/** Plain BullMQ job options (core does not depend on bullmq). */
export type AiJobOptions = {
  priority: number;
  attempts: number;
  backoff?: { type: 'fixed'; delay: number };
  jobId: string;
  removeOnComplete: true;
  removeOnFail: true;
};

/**
 * Suggestions first, then translations, then photo styling: the person waits at the screen for the
 * first two, styling runs in the background (decision 2026-12-07; lower runs sooner, and a STYLE job
 * already running is not interrupted). Styling retries once after 30 s.
 * Job ids have no colon (BullMQ rejects it), and a job with the same id that still exists
 * is ignored, so a double enqueue runs once. Finished jobs are removed, so the id is free
 * again; the database row (ai_jobs, photo style_status) is the record.
 */
export function jobOptionsFor(data: AiQueueData): AiJobOptions {
  const done = { removeOnComplete: true, removeOnFail: true } as const;
  if (data.kind === 'STYLE') {
    const id = 'uploadId' in data.target ? data.target.uploadId : data.target.imageId;
    return {
      priority: 3,
      attempts: 2,
      backoff: { type: 'fixed', delay: 30_000 },
      jobId: `style-${id}`,
      ...done,
    };
  }
  return {
    priority: data.kind === 'SUGGEST' ? 1 : 2,
    attempts: 1,
    jobId: `ai-job-${data.jobId}`,
    ...done,
  };
}
