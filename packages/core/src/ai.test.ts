import {
  AI_QUEUE,
  STYLE_PENDING_LIMIT_MS,
  effectiveStyleStatus,
  imageKeyOf,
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

describe('imageKeyOf', () => {
  const base = { processedKey: 'p.webp', styledKey: 's.webp', useOriginal: false };
  it('picks styled only when READY and not useOriginal', () => {
    expect(imageKeyOf({ ...base, styleStatus: 'READY' })).toBe('s.webp');
    expect(imageKeyOf({ ...base, styleStatus: 'READY', useOriginal: true })).toBe('p.webp');
    for (const styleStatus of ['NONE', 'PENDING', 'FAILED', 'COLOR_CHANGED'] as const) {
      expect(imageKeyOf({ ...base, styleStatus })).toBe('p.webp');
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

describe('effectiveStyleStatus', () => {
  const now = new Date('2026-12-06T12:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it('the limit is 10 minutes', () => {
    expect(STYLE_PENDING_LIMIT_MS).toBe(600_000);
  });
  it('PENDING for 9 min 59 s is still PENDING', () => {
    expect(effectiveStyleStatus({ styleStatus: 'PENDING', stylePendingAt: ago(599_000) }, now)).toBe(
      'PENDING',
    );
  });
  it('PENDING for 10 min 1 s is FAILED', () => {
    expect(effectiveStyleStatus({ styleStatus: 'PENDING', stylePendingAt: ago(601_000) }, now)).toBe(
      'FAILED',
    );
  });
  it('PENDING with no start time is FAILED', () => {
    expect(effectiveStyleStatus({ styleStatus: 'PENDING', stylePendingAt: null }, now)).toBe('FAILED');
  });
  it('every other status is unchanged, however old', () => {
    for (const styleStatus of ['NONE', 'READY', 'FAILED', 'COLOR_CHANGED'] as const) {
      expect(effectiveStyleStatus({ styleStatus, stylePendingAt: ago(3_600_000) }, now)).toBe(styleStatus);
      expect(effectiveStyleStatus({ styleStatus, stylePendingAt: null }, now)).toBe(styleStatus);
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
