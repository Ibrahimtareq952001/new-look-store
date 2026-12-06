import { imageKeyOf, mergeSuggestion, type FormField, type Suggestion } from './ai';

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
  materialAr: 'قطن',
  nameEn: 'Classic shirt',
  descriptionEn: 'Cotton shirt',
  materialEn: 'Cotton',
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
    expect(out.materialEn).toBe('Cotton');
    expect([...suggested].sort()).toEqual(
      [
        'descriptionAr',
        'typeKey',
        'occasions',
        'colorNameAr',
        'materialAr',
        'nameEn',
        'descriptionEn',
        'materialEn',
        'colorNameEn',
      ].sort(),
    );
  });

  it('a field the person cleared is not refilled', () => {
    const touched = new Set<FormField>(['nameAr', 'colorNameAr']);
    const { form, suggested } = mergeSuggestion(emptyForm(), suggestion(), touched);
    expect(form.nameAr).toBe('');
    expect(form.colour.nameAr).toBe('');
    expect(suggested.has('nameAr')).toBe(false);
    expect(suggested.has('colorNameAr')).toBe(false);
    expect(form.colour.nameEn).toBe('Blue');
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
  it('is null when there is nothing to show', () => {
    expect(
      imageKeyOf({ processedKey: null, styledKey: null, styleStatus: 'NONE', useOriginal: false }),
    ).toBeNull();
  });
});
