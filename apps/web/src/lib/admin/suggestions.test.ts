/** The add form's suggestions (P6, Task 8): when a job starts, how it is watched, what it fills. */
import { AI_CLIENT_GRACE_MS, AI_RUNNING_LIMIT_MS, type Suggestion } from '@newlook/core/ai';
import {
  POLL_MS,
  asSuggestion,
  firstUploads,
  jobFromStart,
  settledUploads,
  suggestColourName,
  suggestionUploads,
  typed,
  watchJob,
  withSuggestion,
  type JobAnswer,
  type Review,
} from './suggestions';

const done = (id: string) => ({ status: 'done' as const, id });
const uploading = { status: 'uploading' as const };
const failed = { status: 'failed' as const };

describe('settledUploads: after "التالي", and on the add-colour screen, a job starts once the uploads settle', () => {
  test('nothing while a photo is still uploading', () => {
    expect(settledUploads([done('a'), uploading])).toBeNull();
  });
  test('nothing without a stored photo', () => {
    expect(settledUploads([])).toBeNull();
    expect(settledUploads([failed])).toBeNull();
  });
  test('the first three stored photos, in order; a failed one is not waited for', () => {
    expect(settledUploads([done('a'), failed, done('b')])).toEqual(['a', 'b']);
    expect(settledUploads([done('d'), done('c'), done('b'), done('a')])).toEqual(['d', 'c', 'b']);
  });
});

describe('suggestionUploads: the add form starts at 3 stored photos, or on "التالي" (2026-12-06)', () => {
  test('on the photos step, 1 or 2 stored photos start nothing', () => {
    expect(suggestionUploads([done('a')], false)).toBeNull();
    expect(suggestionUploads([done('a'), done('b')], false)).toBeNull();
    expect(suggestionUploads([done('a'), failed, done('b')], false)).toBeNull();
  });
  test('the third stored photo starts it, with the first three in order', () => {
    expect(suggestionUploads([done('a'), done('b'), done('c')], false)).toEqual(['a', 'b', 'c']);
    expect(suggestionUploads([done('a'), failed, done('b'), done('c'), uploading], false)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(suggestionUploads([done('d'), done('c'), done('b'), done('a')], false)).toEqual(['d', 'c', 'b']);
  });
  test('it waits while one of the first three is still uploading, so they stay the first three', () => {
    expect(suggestionUploads([done('a'), uploading, done('b'), done('c')], false)).toBeNull();
  });
  test('after "التالي", one stored photo is enough, once the uploads settle', () => {
    expect(suggestionUploads([done('a')], true)).toEqual(['a']);
    expect(suggestionUploads([done('a'), uploading], true)).toBeNull();
    expect(suggestionUploads([done('a'), failed], true)).toEqual(['a']);
  });
  test('"التالي" with no stored photo starts nothing', () => {
    expect(suggestionUploads([], true)).toBeNull();
    expect(suggestionUploads([failed], true)).toBeNull();
  });
});

describe('firstUploads: "جرّب تاني" uses the photos as they are now', () => {
  test('the first three stored, even while another uploads', () => {
    expect(firstUploads([uploading, done('a'), done('b'), done('c'), done('d')])).toEqual(['a', 'b', 'c']);
  });
});

describe('jobFromStart: what starting a job answers', () => {
  test('a job: waiting, from now', () => {
    expect(jobFromStart({ ok: true, jobId: 'j' }, 5)).toEqual({
      job: { id: 'j', startedAt: 5, status: 'waiting' },
      login: false,
    });
  });
  test('no session: failed, and login (a tapped "جرّب تاني" goes to the login screen)', () => {
    expect(jobFromStart({ ok: false, reason: 'login' }, 5)).toEqual({
      job: { id: '', startedAt: 5, status: 'failed' },
      login: true,
    });
  });
  test("the worker or the queue down: failed at once, on the start's own answer (2026-12-07)", () => {
    expect(jobFromStart({ ok: false, reason: 'unavailable' }, 5)).toEqual({
      job: { id: '', startedAt: 5, status: 'failed' },
      login: false,
    });
  });
  test('an error or no answer (offline): failed, no login', () => {
    expect(jobFromStart({ ok: false, reason: 'error' }, 5).login).toBe(false);
    expect(jobFromStart(null, 5)).toEqual({ job: { id: '', startedAt: 5, status: 'failed' }, login: false });
  });
});

const suggestion: Suggestion = {
  nameAr: 'قميص أكسفورد',
  descriptionAr: 'قميص بياقة كلاسيك.',
  typeKey: 'shirt',
  occasions: ['WORK'],
  colorNameAr: 'سماوي',
  nameEn: 'Oxford shirt',
  descriptionEn: 'A classic collar.',
  colorNameEn: 'Sky blue',
};

describe('asSuggestion: only a well-formed result is used', () => {
  test('a stored suggestion passes as it is', () => {
    expect(asSuggestion(suggestion)).toEqual(suggestion);
  });
  test('a material in an old stored result is dropped', () => {
    const old = { ...suggestion, materialAr: 'قطن', materialEn: 'Cotton' };
    expect(asSuggestion(old)).toEqual(suggestion);
  });
  test('anything else is null', () => {
    expect(asSuggestion(null)).toBeNull();
    expect(asSuggestion({ suggestion })).toBeNull(); // the result is the bare suggestion
    expect(asSuggestion({ ...suggestion, nameAr: 3 })).toBeNull();
    expect(asSuggestion({ ...suggestion, occasions: 'WORK' })).toBeNull();
  });
});

const empty = {
  nameAr: '',
  descriptionAr: '',
  materialAr: '',
  nameEn: '',
  descriptionEn: '',
  materialEn: '',
  typeKey: '',
  occasions: [] as string[],
  colour: { nameAr: '', nameEn: '', hex: '' },
  price: '',
};
type Form = typeof empty;
const start: Review<Form> = { fields: empty, suggested: [], touched: [] };

describe('typed: what the person changes is theirs', () => {
  test('a typed field is touched', () => {
    const r = typed(start, { nameAr: 'قميص' });
    expect(r.fields.nameAr).toBe('قميص');
    expect(r.touched).toEqual(['nameAr']);
  });
  test('a field cleared on purpose stays touched, so a suggestion leaves it empty', () => {
    const r = typed(typed(start, { descriptionAr: 'x' }), { descriptionAr: '' });
    expect(withSuggestion(r, suggestion).fields.descriptionAr).toBe('');
  });
  test('typing in a suggested field removes its tag', () => {
    const r = typed(withSuggestion(start, suggestion), { nameAr: 'قميص كتان' });
    expect(r.suggested).not.toContain('nameAr');
    expect(r.suggested).toContain('descriptionAr');
    expect(r.touched).toContain('nameAr');
  });
  test('the colour: only the name that changed is touched', () => {
    const r = typed(start, { colour: { nameAr: 'كحلي', nameEn: '', hex: '#1F2A44' } });
    expect(r.touched).toEqual(['colorNameAr']);
    // A circle picked under a suggested name keeps the name's tag.
    const s = withSuggestion(start, suggestion);
    const picked = typed(s, { colour: { ...s.fields.colour, hex: '#BFD4EA' } });
    expect(picked.suggested).toContain('colorNameAr');
  });
  test('fields the AI never fills are not tracked', () => {
    expect(typed(start, { price: '100' }).touched).toEqual([]);
  });
});

describe('withSuggestion: only empty, untouched fields, each one tagged', () => {
  test('fills an empty form and tags every field it filled', () => {
    const r = withSuggestion(start, suggestion);
    expect(r.fields).toMatchObject({
      nameAr: 'قميص أكسفورد',
      typeKey: 'shirt',
      occasions: ['WORK'],
      colour: { nameAr: 'سماوي', nameEn: 'Sky blue', hex: '#BFD4EA' }, // a ready colour: its circle
    });
    expect(new Set(r.suggested)).toEqual(
      new Set([
        'nameAr',
        'descriptionAr',
        'typeKey',
        'occasions',
        'colorNameAr',
        'nameEn',
        'descriptionEn',
        'colorNameEn',
      ]),
    );
  });
  test('a name typed before keeps its text and gets no tag', () => {
    const r = withSuggestion(typed(start, { nameAr: 'قميص بتاعي' }), suggestion);
    expect(r.fields.nameAr).toBe('قميص بتاعي');
    expect(r.suggested).not.toContain('nameAr');
  });
  test('a suggested ready colour picks its circle, as typing its name does', () => {
    expect(withSuggestion(start, { ...suggestion, colorNameEn: null }).fields.colour).toEqual({
      nameAr: 'سماوي',
      nameEn: 'Sky blue',
      hex: '#BFD4EA',
    });
    // The English name that came with the circle is the machine's too: tagged.
    expect(withSuggestion(start, { ...suggestion, colorNameEn: null }).suggested).toContain('colorNameEn');
  });
  test('any other suggested colour name picks no circle', () => {
    const r = withSuggestion(start, { ...suggestion, colorNameAr: 'لبني فاتح غامق' });
    expect(r.fields.colour).toEqual({ nameAr: 'لبني فاتح غامق', nameEn: 'Sky blue', hex: '' });
  });
  test('a circle already chosen, and an English name the person changed, stay theirs', () => {
    const custom = typed(start, { colour: { nameAr: '', nameEn: '', hex: '#123456' } });
    expect(withSuggestion(custom, suggestion).fields.colour.hex).toBe('#123456');
    const english = typed(start, { colour: { nameAr: '', nameEn: 'Sea', hex: '' } });
    const r = withSuggestion(english, suggestion);
    expect(r.fields.colour).toEqual({ nameAr: 'سماوي', nameEn: 'Sea', hex: '#BFD4EA' });
    expect(r.suggested).not.toContain('colorNameEn');
  });
  test('a description typed before keeps its text and gets no tag', () => {
    const r = withSuggestion(typed(start, { descriptionAr: 'وصفي' }), suggestion);
    expect(r.fields.descriptionAr).toBe('وصفي');
    expect(r.suggested).not.toContain('descriptionAr');
  });
});

describe('suggestColourName: "لون جديد" takes only the Arabic colour name; English only for a ready colour', () => {
  const none = { nameAr: '', nameEn: '', hex: '' };
  test('an empty, untouched name is filled, and a ready colour picks its circle', () => {
    expect(suggestColourName(none, suggestion, [])).toEqual({
      colour: { nameAr: 'سماوي', nameEn: 'Sky blue', hex: '#BFD4EA' },
      suggested: true,
    });
  });
  test("a ready colour's English is its own fixed English, never the suggestion's", () => {
    expect(suggestColourName(none, { ...suggestion, colorNameEn: 'Baby blue' }, [])).toEqual({
      colour: { nameAr: 'سماوي', nameEn: 'Sky blue', hex: '#BFD4EA' },
      suggested: true,
    });
  });
  test('a custom name picks no circle and brings no English name (ترجم الناقص fills it, where it is seen)', () => {
    expect(suggestColourName(none, { ...suggestion, colorNameAr: 'لبني فاتح غامق' }, [])).toEqual({
      colour: { nameAr: 'لبني فاتح غامق', nameEn: '', hex: '' },
      suggested: true,
    });
  });
  test('an English name the person touched is kept', () => {
    const cleared = suggestColourName(none, suggestion, ['colorNameEn']);
    expect(cleared.colour).toEqual({ nameAr: 'سماوي', nameEn: '', hex: '#BFD4EA' });
  });
  test('a typed or touched name is kept, and then no English name comes either (none is shown here)', () => {
    const typedName = { nameAr: 'بيج', nameEn: '', hex: '' };
    expect(suggestColourName(typedName, suggestion, [])).toEqual({ colour: typedName, suggested: false });
    expect(suggestColourName(none, suggestion, ['colorNameAr'])).toEqual({ colour: none, suggested: false });
  });
});

describe('watchJob: every 2 s until DONE or FAILED, and never past its running limit (2026-12-07)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function watch(answers: (JobAnswer | 'gone' | null)[], startedAt = Date.now()) {
    const read = vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0]!));
    const onDone = vi.fn();
    const onFailed = vi.fn();
    const stop = watchJob({ id: 'job', startedAt }, { done: onDone, failed: onFailed }, { read });
    return { read, onDone, onFailed, stop };
  }

  test('polls every 2 s and hands over the result once', async () => {
    const w = watch([{ status: 'QUEUED' }, { status: 'RUNNING' }, { status: 'DONE', result: suggestion }]);
    await vi.advanceTimersByTimeAsync(POLL_MS - 1);
    expect(w.read).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(w.read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2 * POLL_MS);
    expect(w.read).toHaveBeenCalledTimes(3);
    expect(w.onDone).toHaveBeenCalledExactlyOnceWith(suggestion);
    await vi.advanceTimersByTimeAsync(10 * POLL_MS);
    expect(w.read).toHaveBeenCalledTimes(3); // stopped
    expect(w.onFailed).not.toHaveBeenCalled();
  });

  test('FAILED, or a job that is gone (404, no session), fails at once', async () => {
    const f = watch([{ status: 'FAILED', error: 'bad_output' }]);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(f.onFailed).toHaveBeenCalledOnce();
    const g = watch(['gone']);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(g.onFailed).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(10 * POLL_MS);
    expect(f.read).toHaveBeenCalledOnce();
    expect(g.read).toHaveBeenCalledOnce();
  });

  test('a DONE result that is not a suggestion counts as failed', async () => {
    const w = watch([{ status: 'DONE', result: { suggestion } }]);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(w.onDone).not.toHaveBeenCalled();
    expect(w.onFailed).toHaveBeenCalledOnce();
  });

  test('a translation job is read with its own parser: the bare translation, or failed', async () => {
    const translation = { nameEn: 'Shirt', descriptionEn: null, materialEn: null, colorNamesEn: ['White'] };
    const parse = (x: unknown) =>
      Array.isArray((x as { colorNamesEn?: unknown })?.colorNamesEn) ? (x as typeof translation) : null;
    const onDone = vi.fn();
    const onFailed = vi.fn();
    const read = vi.fn(async () => ({ status: 'DONE' as const, result: translation }));
    watchJob({ id: 'job', startedAt: Date.now() }, { done: onDone, failed: onFailed }, { read, parse });
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(onDone).toHaveBeenCalledExactlyOnceWith(translation);
    const bad = vi.fn();
    const readBad = vi.fn(async () => ({ status: 'DONE' as const, result: suggestion }));
    watchJob({ id: 'job', startedAt: Date.now() }, { done: vi.fn(), failed: bad }, { read: readBad, parse });
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(bad).toHaveBeenCalledOnce();
  });

  test('a lost answer (offline) keeps waiting', async () => {
    const w = watch([null, null, { status: 'DONE', result: suggestion }]);
    await vi.advanceTimersByTimeAsync(3 * POLL_MS);
    expect(w.onDone).toHaveBeenCalledOnce();
    expect(w.onFailed).not.toHaveBeenCalled();
  });

  /** A server whose job started (RUNNING) at `begun` and answers how long it has run, as the route does. */
  const runningSince = (begun: number) => async (): Promise<JobAnswer> => ({
    status: 'RUNNING',
    runningMs: Date.now() - begun,
  });

  test("gives up at the kind's running limit from the worker's start, plus the grace: a translation's 60 s", async () => {
    const onFailed = vi.fn();
    const read = vi.fn(runningSince(Date.now()));
    watchJob(
      { id: 'job', startedAt: Date.now() },
      { done: vi.fn(), failed: onFailed },
      { read, limitMs: AI_RUNNING_LIMIT_MS.TRANSLATE },
    );
    await vi.advanceTimersByTimeAsync(AI_RUNNING_LIMIT_MS.TRANSLATE + AI_CLIENT_GRACE_MS - 1);
    expect(onFailed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onFailed).toHaveBeenCalledOnce();
    const calls = read.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * POLL_MS);
    expect(read).toHaveBeenCalledTimes(calls); // stopped polling
  });

  test('suggestions get their own 150 s (the default kind)', async () => {
    const onFailed = vi.fn();
    watchJob(
      { id: 'job', startedAt: Date.now() },
      { done: vi.fn(), failed: onFailed },
      { read: runningSince(Date.now()) },
    );
    await vi.advanceTimersByTimeAsync(AI_RUNNING_LIMIT_MS.SUGGEST + AI_CLIENT_GRACE_MS - 1);
    expect(onFailed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onFailed).toHaveBeenCalledOnce();
  });

  test('a job waiting in a moving queue is never given up on: the limit counts only once it runs', async () => {
    const onFailed = vi.fn();
    const onDone = vi.fn();
    let answer: () => Promise<JobAnswer> = async () => ({ status: 'QUEUED' });
    const read = vi.fn(() => answer());
    const limitMs = AI_RUNNING_LIMIT_MS.TRANSLATE;
    watchJob({ id: 'job', startedAt: Date.now() }, { done: onDone, failed: onFailed }, { read, limitMs });
    await vi.advanceTimersByTimeAsync(20 * 60_000); // 20 minutes behind photos
    expect(onFailed).not.toHaveBeenCalled();
    answer = runningSince(Date.now()); // the worker starts it
    await vi.advanceTimersByTimeAsync(limitMs);
    expect(onFailed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(AI_CLIENT_GRACE_MS);
    expect(onFailed).toHaveBeenCalledOnce();
    expect(onDone).not.toHaveBeenCalled();
  });

  test('a job that has already run 50 s of its 60 gets only what is left', async () => {
    const onFailed = vi.fn();
    const read = vi.fn(runningSince(Date.now() - 50_000));
    watchJob(
      { id: 'job', startedAt: Date.now() },
      { done: vi.fn(), failed: onFailed },
      { read, limitMs: 60_000 },
    );
    await vi.advanceTimersByTimeAsync(10_000 + AI_CLIENT_GRACE_MS - 1);
    expect(onFailed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onFailed).toHaveBeenCalledOnce();
  });

  test('no answer at all (an answer that hangs) gives up after the limit and the grace', async () => {
    const read = vi.fn(() => new Promise<never>(() => undefined));
    const onFailed = vi.fn();
    watchJob(
      { id: 'job', startedAt: Date.now() },
      { done: vi.fn(), failed: onFailed },
      { read, limitMs: 60_000 },
    );
    await vi.advanceTimersByTimeAsync(60_000 + AI_CLIENT_GRACE_MS);
    expect(onFailed).toHaveBeenCalledOnce();
  });

  test('a job resumed from the draft long after it started is polled: the server says what became of it', async () => {
    const w = watch([{ status: 'DONE', result: suggestion }], Date.now() - 60 * 60_000);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(w.read).toHaveBeenCalledOnce();
    expect(w.onDone).toHaveBeenCalledOnce();
  });

  test('stop() (the form unmounts) ends the polling and calls nothing', async () => {
    const w = watch([{ status: 'RUNNING' }]);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    w.stop();
    await vi.advanceTimersByTimeAsync(AI_RUNNING_LIMIT_MS.SUGGEST * 2);
    expect(w.read).toHaveBeenCalledOnce();
    expect(w.onFailed).not.toHaveBeenCalled();
    expect(w.onDone).not.toHaveBeenCalled();
  });
});
