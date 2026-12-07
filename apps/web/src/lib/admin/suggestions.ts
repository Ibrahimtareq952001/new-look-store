/**
 * Suggestions from the photos in the add screens (P6, Task 8), without React: when a job starts,
 * how it is watched, and what it may fill. The fill itself is core's `mergeSuggestion`: a field
 * that is empty and untouched, nothing else.
 */
import {
  AI_CLIENT_GRACE_MS,
  AI_RUNNING_LIMIT_MS,
  mergeSuggestion,
  type FormField,
  type Suggestion,
  type SuggestibleForm,
} from '@newlook/core/ai';
import { colourNamed, type Colour } from './colour';

/** The phone asks about its job this often. When it stops waiting: watchJob. */
export const POLL_MS = 2_000;
/** The AI service reads at most this many photos (startSuggestions takes the same three). */
const MAX_PHOTOS = 3;

type PhotoLike = { status: 'uploading' | 'done' | 'failed'; id?: string };

/** The first stored photos, in order, at most three. */
export function firstUploads(photos: readonly PhotoLike[]): string[] {
  return photos.flatMap((p) => (p.status === 'done' && p.id ? [p.id] : [])).slice(0, MAX_PHOTOS);
}

/**
 * Uploads settled: none still uploading and at least one stored. The add form starts its job so
 * after "التالي" (suggestionUploads); the add-colour screen, which has no "التالي", as soon as this.
 */
export function settledUploads(photos: readonly PhotoLike[]): string[] | null {
  if (photos.some((p) => p.status === 'uploading')) return null;
  const ids = firstUploads(photos);
  return ids.length > 0 ? ids : null;
}

/**
 * The add form's start (Ibrahim, 2026-12-06): on the photos step, once its first three photos (a
 * failed one doesn't count) are all stored, so the job reads three; after "التالي" (`next`), as
 * soon as the uploads settle with at least one stored. Whichever comes first.
 */
export function suggestionUploads(photos: readonly PhotoLike[], next: boolean): string[] | null {
  if (next) return settledUploads(photos);
  const first = photos.filter((p) => p.status !== 'failed').slice(0, MAX_PHOTOS);
  if (first.length < MAX_PHOTOS || first.some((p) => p.status !== 'done' || !p.id)) return null;
  return firstUploads(first);
}

/** The form's suggestion job, as kept in the add screen's draft so a reload goes on waiting. */
export type SuggestJob = { id: string; startedAt: number; status: 'waiting' | 'done' | 'failed' };

/**
 * What starting a job answered (startSuggestionsAction; null when it never answered): a job to
 * wait for, or the failed state, and whether the session is gone (a tap then goes to login).
 */
export function jobFromStart(
  res: { ok: true; jobId: string } | { ok: false; reason: 'login' | 'error' | 'unavailable' } | null,
  now: number,
): { job: SuggestJob; login: boolean } {
  if (res?.ok) return { job: { id: res.jobId, startedAt: now, status: 'waiting' }, login: false };
  return { job: { id: '', startedAt: now, status: 'failed' }, login: res?.reason === 'login' };
}

/** GET /admin/api/ai/jobs/[id]. `runningMs`: how long a RUNNING job has run, by the server's clock. */
export type JobAnswer = {
  status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';
  result?: unknown;
  error?: string;
  runningMs?: number;
};
/** A job answer; 'gone' for 401 or 404 (it will never answer); null when the answer was lost. */
type Read = (id: string, signal: AbortSignal) => Promise<JobAnswer | 'gone' | null>;

async function readJob(id: string, signal: AbortSignal): Promise<JobAnswer | 'gone' | null> {
  try {
    const res = await fetch(`/admin/api/ai/jobs/${encodeURIComponent(id)}`, { cache: 'no-store', signal });
    if (res.status === 401 || res.status === 404) return 'gone';
    return res.ok ? ((await res.json()) as JobAnswer) : null;
  } catch {
    return null; // offline, or a poll stopped halfway
  }
}

const isText = (v: unknown) => v === null || typeof v === 'string';
const TEXT = [
  'nameAr',
  'descriptionAr',
  'typeKey',
  'colorNameAr',
  'nameEn',
  'descriptionEn',
  'colorNameEn',
] as const;

/** A job's result as stored (the bare Suggestion), or null when it is anything else. */
export function asSuggestion(x: unknown): Suggestion | null {
  if (!x || typeof x !== 'object') return null;
  const s = x as Record<string, unknown>;
  if (!TEXT.every((k) => isText(s[k]))) return null;
  if (!Array.isArray(s.occasions) || !s.occasions.every((o) => typeof o === 'string')) return null;
  // Only what the form can take: a material in an older stored result goes no further.
  return {
    nameAr: s.nameAr,
    descriptionAr: s.descriptionAr,
    typeKey: s.typeKey,
    occasions: s.occasions,
    colorNameAr: s.colorNameAr,
    nameEn: s.nameEn,
    descriptionEn: s.descriptionEn,
    colorNameEn: s.colorNameEn,
  } as Suggestion;
}

/**
 * Polls a job every 2 s and calls `done` with its result, or `failed` on FAILED, on a job that is
 * gone, or on a result `parse` refuses. Exactly one of them, once. The server fails a job past its
 * limits (the jobs route, decision 2026-12-07); the phone's own give-up is only for a server that
 * stops answering: `limitMs` (the kind's running limit, suggestions' by default) plus a small grace,
 * counted from the worker's start of the job (the answer's `runningMs`). A job still QUEUED is
 * waiting in a moving queue as far as the phone knows, so each answer puts the give-up off again;
 * with no answer at all, it comes `limitMs` + grace after the last one. A lost answer (offline) just
 * waits for the next poll. Returns stop(), which ends it all and calls nothing (the form unmounts).
 * `parse` reads a suggestion unless told otherwise (a translation job passes asTranslation).
 */
export function watchJob<T = Suggestion>(
  job: { id: string; startedAt: number },
  on: { done: (result: T) => void; failed: () => void },
  deps: { read?: Read; parse?: (x: unknown) => T | null; limitMs?: number } = {},
): () => void {
  const read = deps.read ?? readJob;
  const parse = deps.parse ?? (asSuggestion as (x: unknown) => T | null);
  const limitMs = deps.limitMs ?? AI_RUNNING_LIMIT_MS.SUGGEST;
  const abort = new AbortController();
  let poll: ReturnType<typeof setTimeout> | undefined;
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(poll);
    clearTimeout(giveUp);
    abort.abort();
  };
  const end = (then: () => void) => {
    if (stopped) return;
    stop();
    then();
  };
  // Its own timer, so an answer that hangs can't keep the form waiting.
  const giveUpIn = (ms: number) => {
    clearTimeout(giveUp);
    giveUp = setTimeout(() => end(on.failed), Math.max(0, ms + AI_CLIENT_GRACE_MS)); // past it: at once
  };
  giveUpIn(limitMs);

  const tick = async () => {
    const answer = await read(job.id, abort.signal);
    if (stopped) return;
    if (answer === 'gone' || answer?.status === 'FAILED') return end(on.failed);
    if (answer?.status === 'DONE') {
      const result = parse(answer.result);
      return end(result !== null ? () => on.done(result) : on.failed);
    }
    if (answer?.status === 'QUEUED') giveUpIn(limitMs);
    else if (answer?.status === 'RUNNING' && typeof answer.runningMs === 'number')
      giveUpIn(limitMs - answer.runningMs);
    poll = setTimeout(tick, POLL_MS);
  };
  poll = setTimeout(tick, POLL_MS);
  return stop;
}

/** The form as typed, with the fields a suggestion filled (tagged) and the ones the person changed. */
export type Review<F> = { fields: F; suggested: FormField[]; touched: FormField[] };

const FORM_TEXT = ['nameAr', 'descriptionAr', 'nameEn', 'descriptionEn', 'typeKey'] as const;

/** The suggestible fields a change touches: those whose value it changes. */
function changedFields<F extends SuggestibleForm>(before: F, patch: Partial<F>): FormField[] {
  const out: FormField[] = FORM_TEXT.filter((k) => k in patch && patch[k] !== before[k]);
  if (patch.occasions && patch.occasions.join() !== before.occasions.join()) out.push('occasions');
  if (patch.colour) {
    if (patch.colour.nameAr !== before.colour.nameAr) out.push('colorNameAr');
    if (patch.colour.nameEn !== before.colour.nameEn) out.push('colorNameEn');
  }
  return out;
}

/**
 * A change by the person: the fields it changes are theirs from now on (touched), and lose their
 * "اقتراح" tag. Clearing a field counts: a suggestion leaves it empty.
 */
export function typed<F extends SuggestibleForm>(r: Review<F>, patch: Partial<F>): Review<F> {
  const changed = changedFields(r.fields, patch);
  return {
    fields: { ...r.fields, ...patch },
    suggested: r.suggested.filter((f) => !changed.includes(f)),
    touched: [...new Set([...r.touched, ...changed])],
  };
}

/**
 * A suggested colour name picks its circle as typing that name does (colourNamed): a ready
 * colour's name selects its circle and its English name. A circle already chosen stays, and so
 * does an English name the person touched. An English name that came this way is tagged too.
 */
function nameTheColour(
  before: Colour,
  merged: Colour,
  touched: ReadonlySet<FormField>,
  suggested: Set<FormField>,
) {
  if (before.hex !== '') return merged;
  const named = colourNamed(merged, merged.nameAr);
  if (touched.has('colorNameEn')) return { ...named, nameEn: merged.nameEn };
  if (named.nameEn !== merged.nameEn) suggested.add('colorNameEn');
  return named;
}

/** A suggestion into the form: only empty, untouched fields (mergeSuggestion), each one tagged. */
export function withSuggestion<F extends SuggestibleForm>(r: Review<F>, s: Suggestion): Review<F> {
  const touched = new Set(r.touched);
  const { form, suggested } = mergeSuggestion(r.fields, s, touched);
  if (suggested.has('colorNameAr'))
    form.colour = nameTheColour(r.fields.colour, form.colour, touched, suggested);
  return { ...r, fields: form, suggested: [...new Set([...r.suggested, ...suggested])] };
}

/** Fields of the English section: one of them filled means "ترجمة تلقائية". */
export const ENGLISH_FIELDS: readonly FormField[] = ['nameEn', 'descriptionEn', 'materialEn', 'colorNameEn'];

const NOTHING: Suggestion = {
  nameAr: null,
  descriptionAr: null,
  typeKey: null,
  occasions: [],
  colorNameAr: null,
  nameEn: null,
  descriptionEn: null,
  colorNameEn: null,
};

/**
 * "لون جديد": the suggestion's Arabic colour name, under the same rule, and nothing else (the
 * screen has no other field the AI fills; ruling 4). A ready colour picks its circle and its own
 * fixed English name, through colourNamed as typing it does. The suggestion's English name is never
 * used here: the screen shows no English field, so a custom colour's English stays empty for
 * "ترجم الناقص" on the edit screen, where a person sees it (final review, item 3).
 * `suggested` is the Arabic name's tag.
 */
export function suggestColourName(
  colour: Colour,
  s: Suggestion,
  touched: readonly FormField[],
): { colour: Colour; suggested: boolean } {
  const form = {
    nameAr: '',
    descriptionAr: '',
    materialAr: '',
    nameEn: '',
    descriptionEn: '',
    materialEn: '',
    typeKey: '',
    occasions: [],
    colour,
  };
  const done = withSuggestion(
    { fields: form, suggested: [], touched: [...touched] },
    { ...NOTHING, colorNameAr: s.colorNameAr },
  );
  return done.suggested.includes('colorNameAr')
    ? { colour: done.fields.colour, suggested: true }
    : { colour, suggested: false };
}
