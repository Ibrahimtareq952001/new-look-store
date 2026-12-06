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

/** The photo the site shows: the styled one only when it is ready and the family did not pick the original. */
export function imageKeyOf(i: {
  processedKey: string | null;
  styledKey: string | null;
  styleStatus: StyleStatus;
  useOriginal: boolean;
}): string | null {
  return i.styleStatus === 'READY' && !i.useOriginal ? i.styledKey : i.processedKey;
}

/** A photo PENDING for longer than this counts as FAILED (decision 2026-12-06, NLK-94). */
export const STYLE_PENDING_LIMIT_MS = 10 * 60_000;

/** The status to show: PENDING past the limit (or with no start time) is FAILED, so a dead worker cannot leave a photo "cleaning" forever. */
export function effectiveStyleStatus(
  s: { styleStatus: StyleStatus; stylePendingAt: Date | null },
  now: Date,
): StyleStatus {
  if (s.styleStatus !== 'PENDING') return s.styleStatus;
  if (!s.stylePendingAt || now.getTime() - s.stylePendingAt.getTime() > STYLE_PENDING_LIMIT_MS)
    return 'FAILED';
  return s.styleStatus;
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
 * Suggestions first, then translations, then photo styling. Styling retries once after 30 s.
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
