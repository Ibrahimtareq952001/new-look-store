/** The add form's suggestions (P6, Task 8): when a job starts, how it is watched, what it fills. */
import type { Suggestion } from '@newlook/core/ai';
import {
  GIVE_UP_MS,
  POLL_MS,
  asSuggestion,
  firstUploads,
  settledUploads,
  suggestColourName,
  typed,
  watchJob,
  withSuggestion,
  type JobAnswer,
  type Review,
} from './suggestions';

const done = (id: string) => ({ status: 'done' as const, id });
const uploading = { status: 'uploading' as const };
const failed = { status: 'failed' as const };

describe('settledUploads: the photos step starts a job once its uploads settle', () => {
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

describe('firstUploads: "جرّب تاني" uses the photos as they are now', () => {
  test('the first three stored, even while another uploads', () => {
    expect(firstUploads([uploading, done('a'), done('b'), done('c'), done('d')])).toEqual(['a', 'b', 'c']);
  });
});

const suggestion: Suggestion = {
  nameAr: 'قميص أكسفورد',
  descriptionAr: 'قميص بياقة كلاسيك.',
  typeKey: 'shirt',
  occasions: ['WORK'],
  colorNameAr: 'سماوي',
  materialAr: 'قطن',
  nameEn: 'Oxford shirt',
  descriptionEn: 'A classic collar.',
  materialEn: 'Cotton',
  colorNameEn: 'Sky blue',
};

describe('asSuggestion: only a well-formed result is used', () => {
  test('a stored suggestion passes as it is', () => {
    expect(asSuggestion(suggestion)).toEqual(suggestion);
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
      colour: { nameAr: 'سماوي', nameEn: 'Sky blue', hex: '' },
    });
    expect(new Set(r.suggested)).toEqual(
      new Set([
        'nameAr',
        'descriptionAr',
        'typeKey',
        'occasions',
        'colorNameAr',
        'materialAr',
        'nameEn',
        'descriptionEn',
        'materialEn',
        'colorNameEn',
      ]),
    );
  });
  test('a name typed before keeps its text and gets no tag', () => {
    const r = withSuggestion(typed(start, { nameAr: 'قميص بتاعي' }), suggestion);
    expect(r.fields.nameAr).toBe('قميص بتاعي');
    expect(r.suggested).not.toContain('nameAr');
  });
  test('a description typed before keeps its text and gets no tag', () => {
    const r = withSuggestion(typed(start, { descriptionAr: 'وصفي' }), suggestion);
    expect(r.fields.descriptionAr).toBe('وصفي');
    expect(r.suggested).not.toContain('descriptionAr');
  });
});

describe('suggestColourName: "لون جديد" takes only the Arabic colour name', () => {
  const none = { nameAr: '', nameEn: '', hex: '' };
  test('an empty, untouched name is filled; nothing else is', () => {
    expect(suggestColourName(none, suggestion, [])).toEqual({
      colour: { nameAr: 'سماوي', nameEn: '', hex: '' },
      suggested: true,
    });
  });
  test('a typed or touched name is kept', () => {
    const typedName = { nameAr: 'بيج', nameEn: '', hex: '' };
    expect(suggestColourName(typedName, suggestion, [])).toEqual({ colour: typedName, suggested: false });
    expect(suggestColourName(none, suggestion, ['colorNameAr'])).toEqual({ colour: none, suggested: false });
  });
});

describe('watchJob: every 2 s until DONE or FAILED, and never past 150 s', () => {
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

  test('a lost answer (offline) keeps waiting', async () => {
    const w = watch([null, null, { status: 'DONE', result: suggestion }]);
    await vi.advanceTimersByTimeAsync(3 * POLL_MS);
    expect(w.onDone).toHaveBeenCalledOnce();
    expect(w.onFailed).not.toHaveBeenCalled();
  });

  test('150 s after the job started without DONE, it gives up and stops polling', async () => {
    const w = watch([{ status: 'RUNNING' }]);
    await vi.advanceTimersByTimeAsync(GIVE_UP_MS - 1);
    expect(w.onFailed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(w.onFailed).toHaveBeenCalledOnce();
    const calls = w.read.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * POLL_MS);
    expect(w.read).toHaveBeenCalledTimes(calls);
  });

  test('gives up at 150 s even while an answer hangs', async () => {
    const read = vi.fn(() => new Promise<never>(() => undefined));
    const onFailed = vi.fn();
    watchJob({ id: 'job', startedAt: Date.now() }, { done: vi.fn(), failed: onFailed }, { read });
    await vi.advanceTimersByTimeAsync(GIVE_UP_MS);
    expect(onFailed).toHaveBeenCalledOnce();
  });

  test('the 150 s count from when the job started: a resumed job has only what is left', async () => {
    const w = watch([{ status: 'RUNNING' }], Date.now() - (GIVE_UP_MS - POLL_MS));
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(w.onFailed).toHaveBeenCalledOnce();
    const late = watch([{ status: 'RUNNING' }], Date.now() - GIVE_UP_MS - 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.onFailed).toHaveBeenCalledOnce();
    expect(late.read).not.toHaveBeenCalled();
  });

  test('stop() (the form unmounts) ends the polling and calls nothing', async () => {
    const w = watch([{ status: 'RUNNING' }]);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    w.stop();
    await vi.advanceTimersByTimeAsync(GIVE_UP_MS);
    expect(w.read).toHaveBeenCalledOnce();
    expect(w.onFailed).not.toHaveBeenCalled();
    expect(w.onDone).not.toHaveBeenCalled();
  });
});
