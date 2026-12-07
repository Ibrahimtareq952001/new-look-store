import {
  AI_CLIENT_GRACE_MS,
  AI_QUEUE,
  AI_QUEUE_STALL_MS,
  AI_RUNNING_LIMIT_MS,
  WORKER_ALIVE_TTL_MS,
  WORKER_BEAT_MS,
  aiItemFailure,
  effectiveStyleStatus,
  workerAliveKey,
  imageKeyOf,
  siteShowsStyled,
  jobOptionsFor,
  mergeSuggestion,
  type AiQueueData,
  type FormField,
  type Suggestion,
} from './ai';

const emptyForm = () => ({
  nameAr: '',
  descriptionAr: '',
  materialAr: '',
  nameEn: '',
  descriptionEn: '',
  materialEn: '',
  typeKey: '',
  occasions: [] as string[],
  colour: { nameAr: '', nameEn: '', hex: '#112233' },
});

const suggestion = (): Suggestion => ({
  nameAr: 'قميص كلاسيك',
  descriptionAr: 'قميص قطن',
  typeKey: 'shirt',
  occasions: ['WORK'],
  colorNameAr: 'أزرق',
  nameEn: 'Classic shirt',
  descriptionEn: 'Cotton shirt',
  colorNameEn: 'Blue',
});

describe('mergeSuggestion', () => {
  it('fills only empty, untouched fields', () => {
    const form = { ...emptyForm(), nameAr: 'اسمي' };
    const { form: out, suggested } = mergeSuggestion(form, suggestion(), new Set());
    expect(out.nameAr).toBe('اسمي');
    expect(suggested.has('nameAr')).toBe(false);
    expect(out.descriptionAr).toBe('قميص قطن');
    expect(out.typeKey).toBe('shirt');
    expect(out.colour).toEqual({ nameAr: 'أزرق', nameEn: 'Blue', hex: '#112233' });
    expect(out.materialEn).toBe('');
    // The typed name's English stays empty: the suggestion's English translates its own Arabic.
    expect(out.nameEn).toBe('');
    expect([...suggested].sort()).toEqual(
      ['descriptionAr', 'typeKey', 'occasions', 'colorNameAr', 'descriptionEn', 'colorNameEn'].sort(),
    );
  });

  it('never fills the material, even from a suggestion that carries it', () => {
    const old = { ...suggestion(), materialAr: 'قطن', materialEn: 'Cotton' } as unknown as Suggestion;
    const { form, suggested } = mergeSuggestion(emptyForm(), old, new Set());
    expect(form.materialAr).toBe('');
    expect(form.materialEn).toBe('');
    expect(suggested.has('materialAr' as FormField)).toBe(false);
    expect(suggested.has('materialEn' as FormField)).toBe(false);
  });

  it('a field the person cleared is not refilled', () => {
    const touched = new Set<FormField>(['nameAr', 'colorNameAr']);
    const { form, suggested } = mergeSuggestion(emptyForm(), suggestion(), touched);
    expect(form.nameAr).toBe('');
    expect(form.colour.nameAr).toBe('');
    expect(suggested.has('nameAr')).toBe(false);
    expect(suggested.has('colorNameAr')).toBe(false);
    // Their English stays empty too: it would translate Arabic that is not on the form.
    expect(form.nameEn).toBe('');
    expect(form.colour.nameEn).toBe('');
    expect(suggested.has('nameEn')).toBe(false);
    expect(suggested.has('colorNameEn')).toBe(false);
  });

  describe('an English field fills only with its Arabic pair (final review 2, Important 2)', () => {
    it('a typed name keeps its English as it was', () => {
      const form = { ...emptyForm(), nameAr: 'بدلة سهرة' };
      const { form: out, suggested } = mergeSuggestion(form, suggestion(), new Set());
      expect(out.nameAr).toBe('بدلة سهرة');
      expect(out.nameEn).toBe('');
      expect(suggested.has('nameEn')).toBe(false);
    });

    it('a typed description keeps its English as it was', () => {
      const form = { ...emptyForm(), descriptionAr: 'وصفي أنا' };
      const { form: out, suggested } = mergeSuggestion(form, suggestion(), new Set());
      expect(out.descriptionAr).toBe('وصفي أنا');
      expect(out.descriptionEn).toBe('');
      expect(suggested.has('descriptionEn')).toBe(false);
    });

    it('a typed colour keeps its English as it was, even one the person typed', () => {
      const form = { ...emptyForm(), colour: { nameAr: 'زيتي غامق', nameEn: '', hex: '#112233' } };
      const a = mergeSuggestion(form, suggestion(), new Set());
      expect(a.form.colour).toEqual({ nameAr: 'زيتي غامق', nameEn: '', hex: '#112233' });
      expect(a.suggested.has('colorNameEn')).toBe(false);
      const typedEn = {
        ...emptyForm(),
        colour: { nameAr: 'زيتي غامق', nameEn: 'Dark olive', hex: '#112233' },
      };
      expect(mergeSuggestion(typedEn, suggestion(), new Set()).form.colour.nameEn).toBe('Dark olive');
    });

    it('an English field the person typed is kept beside a suggested Arabic', () => {
      const form = { ...emptyForm(), nameEn: 'My name' };
      const { form: out, suggested } = mergeSuggestion(form, suggestion(), new Set());
      expect(out.nameAr).toBe('قميص كلاسيك');
      expect(out.nameEn).toBe('My name');
      expect(suggested.has('nameEn')).toBe(false);
    });

    it('a suggestion with no Arabic name fills no English name', () => {
      const s = { ...suggestion(), nameAr: null, descriptionAr: null, colorNameAr: null };
      const { form, suggested } = mergeSuggestion(emptyForm(), s, new Set());
      expect(form.nameEn).toBe('');
      expect(form.descriptionEn).toBe('');
      expect(form.colour.nameEn).toBe('');
      expect([...suggested].sort()).toEqual(['typeKey', 'occasions'].sort());
    });

    it('both empty: both fill, as before', () => {
      const { form, suggested } = mergeSuggestion(emptyForm(), suggestion(), new Set());
      expect(form.nameAr).toBe('قميص كلاسيك');
      expect(form.nameEn).toBe('Classic shirt');
      expect(form.descriptionAr).toBe('قميص قطن');
      expect(form.descriptionEn).toBe('Cotton shirt');
      expect(form.colour).toEqual({ nameAr: 'أزرق', nameEn: 'Blue', hex: '#112233' });
      for (const f of [
        'nameAr',
        'nameEn',
        'descriptionAr',
        'descriptionEn',
        'colorNameAr',
        'colorNameEn',
      ] as const)
        expect(suggested.has(f)).toBe(true);
    });
  });

  it('occasions fill only when none is picked', () => {
    const picked = { ...emptyForm(), occasions: ['CASUAL'] };
    const a = mergeSuggestion(picked, suggestion(), new Set());
    expect(a.form.occasions).toEqual(['CASUAL']);
    expect(a.suggested.has('occasions')).toBe(false);
    const b = mergeSuggestion(emptyForm(), suggestion(), new Set());
    expect(b.form.occasions).toEqual(['WORK']);
    expect(b.suggested.has('occasions')).toBe(true);
  });

  it('skips null suggestions and does not mutate the form', () => {
    const form = emptyForm();
    const s = { ...suggestion(), nameAr: null, occasions: [] };
    const { form: out, suggested } = mergeSuggestion(form, s, new Set());
    expect(out.nameAr).toBe('');
    expect(suggested.has('nameAr')).toBe(false);
    expect(suggested.has('occasions')).toBe(false);
    expect(form.typeKey).toBe('');
  });
});

describe('siteShowsStyled: the one rule for the styled copy on the site', () => {
  const statuses = ['NONE', 'PENDING', 'READY', 'FAILED', 'COLOR_CHANGED'] as const;
  it('is true exactly when there is a styled copy and the original is not kept, whatever the status', () => {
    for (const styleStatus of statuses)
      for (const styledKey of ['s.webp', null])
        for (const useOriginal of [false, true]) {
          const row = { styledKey, useOriginal, styleStatus };
          expect(siteShowsStyled(row), `${styleStatus} ${styledKey} ${useOriginal}`).toBe(
            styledKey !== null && !useOriginal,
          );
        }
  });
  it('agrees with imageKeyOf on every combination', () => {
    for (const styleStatus of statuses)
      for (const styledKey of ['s.webp', null])
        for (const useOriginal of [false, true]) {
          const i = { processedKey: 'p.webp', styledKey, useOriginal, styleStatus };
          expect(imageKeyOf(i) === 's.webp').toBe(siteShowsStyled(i));
        }
  });
});

describe('imageKeyOf', () => {
  const base = { processedKey: 'p.webp', styledKey: 's.webp', useOriginal: false };
  it('picks the styled copy whenever there is one and the family did not keep the original', () => {
    expect(imageKeyOf({ ...base, styleStatus: 'READY' })).toBe('s.webp');
    expect(imageKeyOf({ ...base, styleStatus: 'READY', useOriginal: true })).toBe('p.webp');
    expect(imageKeyOf({ ...base, styledKey: null, styleStatus: 'NONE' })).toBe('p.webp');
  });
  it('keeps the previous styled copy while a new styling runs, and when it fails (decision 2026-12-07, 35110ee)', () => {
    // styled_key only ever holds a READY result: a restyle leaves it until the new one is READY.
    for (const styleStatus of ['PENDING', 'FAILED', 'COLOR_CHANGED'] as const) {
      expect(imageKeyOf({ ...base, styleStatus })).toBe('s.webp');
      expect(imageKeyOf({ ...base, styleStatus, useOriginal: true })).toBe('p.webp');
    }
  });
  it('never picks the rejected copy of a photo whose colour moved (Task 9b)', () => {
    const row = { ...base, styledKey: null, rejectedKey: 'rejected/r.webp' };
    for (const styleStatus of ['COLOR_CHANGED', 'READY', 'FAILED'] as const)
      expect(imageKeyOf({ ...row, styleStatus })).not.toBe('rejected/r.webp');
    expect(imageKeyOf({ ...row, styleStatus: 'COLOR_CHANGED' })).toBe('p.webp');
  });
  it('is null when there is nothing to show', () => {
    expect(
      imageKeyOf({ processedKey: null, styledKey: null, styleStatus: 'NONE', useOriginal: false }),
    ).toBeNull();
  });
});

describe('the AI limits (decision 2026-12-07)', () => {
  it('running limits from the moment the worker starts: translation 60 s, suggestions 150 s, styling 3 min', () => {
    expect(AI_RUNNING_LIMIT_MS).toEqual({ TRANSLATE: 60_000, SUGGEST: 150_000, STYLE: 180_000 });
  });
  it('a waiting item fails only after 10 minutes with no movement in the queue', () => {
    expect(AI_QUEUE_STALL_MS).toBe(600_000);
  });
  it('the worker beats every 30 s and its key lives 90 s, as the compose healthcheck', () => {
    expect(WORKER_BEAT_MS).toBe(30_000);
    expect(WORKER_ALIVE_TTL_MS).toBe(90_000);
  });
  it("the phone's grace past a running limit is small: under three polls", () => {
    expect(AI_CLIENT_GRACE_MS).toBe(5_000);
  });
  it("the heartbeat key is named from the queue prefix, BullMQ's `bull` when unset", () => {
    expect(workerAliveKey('e2e')).toBe('e2e:worker-alive');
    expect(workerAliveKey(undefined)).toBe('bull:worker-alive');
    expect(workerAliveKey('')).toBe('bull:worker-alive');
  });
});

describe('aiItemFailure (one rule for the worker sweep, the web reads and the jobs route)', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const up = (movedAt: Date | null = null) => ({ alive: true, movedAt });

  it('no heartbeat fails a waiting and a running item at once, as unavailable', () => {
    const down = { alive: false, movedAt: now };
    expect(aiItemFailure({ kind: 'TRANSLATE', queuedAt: now, startedAt: null }, down, now)).toBe(
      'unavailable',
    );
    expect(aiItemFailure({ kind: 'STYLE', queuedAt: ago(1_000), startedAt: now }, down, now)).toBe(
      'unavailable',
    );
  });

  it('a running item fails past its own limit, counted from its start, never from its queueing', () => {
    for (const [kind, limit] of Object.entries(AI_RUNNING_LIMIT_MS) as [
      keyof typeof AI_RUNNING_LIMIT_MS,
      number,
    ][]) {
      const queuedAt = ago(limit * 5); // waited long before it started: does not count
      expect(aiItemFailure({ kind, queuedAt, startedAt: ago(limit - 1_000) }, up(), now), kind).toBeNull();
      expect(aiItemFailure({ kind, queuedAt, startedAt: ago(limit + 1_000) }, up(), now), kind).toBe(
        'timeout',
      );
    }
  });

  it('a running translation fails after 60 s; a running photo after 3 min', () => {
    expect(
      aiItemFailure({ kind: 'TRANSLATE', queuedAt: ago(61_000), startedAt: ago(61_000) }, up(), now),
    ).toBe('timeout');
    expect(
      aiItemFailure({ kind: 'STYLE', queuedAt: ago(170_000), startedAt: ago(170_000) }, up(), now),
    ).toBeNull();
    expect(aiItemFailure({ kind: 'STYLE', queuedAt: ago(181_000), startedAt: ago(181_000) }, up(), now)).toBe(
      'timeout',
    );
  });

  it('a waiting item behind a moving queue never fails, however long it has waited', () => {
    const item = { kind: 'STYLE' as const, queuedAt: ago(30 * 60_000), startedAt: null };
    expect(aiItemFailure(item, up(ago(9 * 60_000)), now)).toBeNull();
    expect(aiItemFailure(item, up(ago(1_000)), now)).toBeNull();
  });

  it('a waiting item fails as stalled after 10 min with no movement: from max(its queueing, the last move)', () => {
    const item = { kind: 'SUGGEST' as const, queuedAt: ago(20 * 60_000), startedAt: null };
    expect(aiItemFailure(item, up(ago(10 * 60_000 + 1_000)), now)).toBe('stalled');
    expect(aiItemFailure(item, up(null), now)).toBe('stalled'); // the queue never moved
    // Queued after the last move: its own 10 minutes.
    const late = { kind: 'TRANSLATE' as const, queuedAt: ago(9 * 60_000), startedAt: null };
    expect(aiItemFailure(late, up(ago(60 * 60_000)), now)).toBeNull();
    expect(aiItemFailure({ ...late, queuedAt: ago(10 * 60_000 + 1_000) }, up(ago(60 * 60_000)), now)).toBe(
      'stalled',
    );
  });

  it('a waiting item with no queueing time fails (it can never be judged)', () => {
    expect(aiItemFailure({ kind: 'STYLE', queuedAt: null, startedAt: null }, up(now), now)).toBe('stalled');
  });
});

describe('effectiveStyleStatus (NLK-94, under the 2026-12-07 rule)', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const up = { alive: true, movedAt: null };
  const pending = (stylePendingAt: Date | null, styleStartedAt: Date | null = null) => ({
    styleStatus: 'PENDING' as const,
    stylePendingAt,
    styleStartedAt,
  });

  it('PENDING and waiting for 9 min 59 s with no movement is still PENDING; 10 min 1 s is FAILED', () => {
    expect(effectiveStyleStatus(pending(ago(599_000)), now, up)).toBe('PENDING');
    expect(effectiveStyleStatus(pending(ago(601_000)), now, up)).toBe('FAILED');
  });
  it('PENDING and waiting for 17 min behind a queue that moved a minute ago is still PENDING', () => {
    expect(effectiveStyleStatus(pending(ago(17 * 60_000)), now, { alive: true, movedAt: ago(60_000) })).toBe(
      'PENDING',
    );
  });
  it('PENDING and started 2 min 59 s ago is PENDING; 3 min 1 s is FAILED', () => {
    expect(effectiveStyleStatus(pending(ago(900_000), ago(179_000)), now, up)).toBe('PENDING');
    expect(effectiveStyleStatus(pending(ago(181_000), ago(181_000)), now, up)).toBe('FAILED');
  });
  it('PENDING with no worker heartbeat is FAILED at once', () => {
    expect(effectiveStyleStatus(pending(now), now, { alive: false, movedAt: now })).toBe('FAILED');
  });
  it('PENDING with no start time is FAILED', () => {
    expect(effectiveStyleStatus(pending(null), now, up)).toBe('FAILED');
  });
  it('every other status is unchanged, however old, and with the worker down', () => {
    for (const styleStatus of ['NONE', 'READY', 'FAILED', 'COLOR_CHANGED'] as const) {
      const s = { styleStatus, stylePendingAt: ago(3_600_000), styleStartedAt: ago(3_600_000) };
      expect(effectiveStyleStatus(s, now, up)).toBe(styleStatus);
      expect(effectiveStyleStatus(s, now, { alive: false, movedAt: null })).toBe(styleStatus);
    }
  });
});

describe('the AI queue contract', () => {
  it('names the queue and ranks the jobs', () => {
    expect(AI_QUEUE).toBe('ai');
    const p = (d: AiQueueData) => jobOptionsFor(d).priority;
    expect([
      p({ kind: 'SUGGEST', jobId: 'a' }),
      p({ kind: 'TRANSLATE', jobId: 'a' }),
      p({ kind: 'STYLE', target: { uploadId: 'a' } }),
    ]).toEqual([1, 2, 3]);
  });

  it('translations and suggestions go ahead of photo styling (decision 2026-12-07)', () => {
    const style = jobOptionsFor({ kind: 'STYLE', target: { uploadId: 'a' } }).priority;
    for (const kind of ['SUGGEST', 'TRANSLATE'] as const)
      expect(jobOptionsFor({ kind, jobId: 'a' }).priority).toBeLessThan(style); // lower runs sooner
  });

  it('suggest and translate try once; styling twice with a 30 s backoff', () => {
    expect(jobOptionsFor({ kind: 'SUGGEST', jobId: 'a' }).attempts).toBe(1);
    expect(jobOptionsFor({ kind: 'TRANSLATE', jobId: 'a' }).attempts).toBe(1);
    const s = jobOptionsFor({ kind: 'STYLE', target: { imageId: 'a' } });
    expect(s.attempts).toBe(2);
    expect(s.backoff).toEqual({ type: 'fixed', delay: 30_000 });
  });

  it('job ids have no colon, so a double enqueue is ignored', () => {
    expect(jobOptionsFor({ kind: 'SUGGEST', jobId: 'j1' }).jobId).toBe('ai-job-j1');
    expect(jobOptionsFor({ kind: 'TRANSLATE', jobId: 'j1' }).jobId).toBe('ai-job-j1');
    expect(jobOptionsFor({ kind: 'STYLE', target: { uploadId: 'u1' } }).jobId).toBe('style-u1');
    expect(jobOptionsFor({ kind: 'STYLE', target: { imageId: 'i1' } }).jobId).toBe('style-i1');
  });

  it('finished jobs leave no trace in Redis', () => {
    const o = jobOptionsFor({ kind: 'SUGGEST', jobId: 'a' });
    expect(o.removeOnComplete).toBe(true);
    expect(o.removeOnFail).toBe(true);
  });
});
