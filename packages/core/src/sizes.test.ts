import {
  normalizeSize,
  expandRange,
  compareSizes,
  formatRange,
  UnknownSizeError,
  InvalidRangeError,
  LETTERS,
  NUMBERS,
} from './sizes';

describe('normalizeSize', () => {
  test('aliases', () => {
    expect(normalizeSize('XXL', LETTERS)).toBe('2XL');
    expect(normalizeSize('XXXL', LETTERS)).toBe('3XL');
    expect(normalizeSize(' xxxxl ', LETTERS)).toBe('4XL');
    expect(normalizeSize('2xl', LETTERS)).toBe('2XL');
    expect(normalizeSize('xl ', LETTERS)).toBe('XL');
  });
  test('arabic and persian digits (Review Focus 1)', () => {
    expect(normalizeSize('٤٢', NUMBERS)).toBe('42');
    expect(normalizeSize('۴۲', NUMBERS)).toBe('42');
    expect(normalizeSize('٤XL', LETTERS)).toBe('4XL');
    expect(normalizeSize('٤ XL', LETTERS)).toBe('4XL');
    expect(normalizeSize('٤\u200FXL', LETTERS)).toBe('4XL');
    expect(normalizeSize('\u061C٤٢', NUMBERS)).toBe('42');
  });
  test('unknown sizes are rejected, never stored (Review Focus 2)', () => {
    for (const bad of ['5XL', 'XS', '', '   ', 'large']) {
      expect(() => normalizeSize(bad, LETTERS)).toThrow(UnknownSizeError);
    }
    expect(() => normalizeSize('56', NUMBERS)).toThrow(UnknownSizeError);
    expect(() => normalizeSize('29', NUMBERS)).toThrow(UnknownSizeError);
    const err = (() => {
      try {
        normalizeSize('5XL', LETTERS);
      } catch (e) {
        return e as UnknownSizeError;
      }
    })();
    expect(err?.input).toBe('5XL');
  });
});

describe('ranges', () => {
  test('expandRange', () => {
    expect(expandRange(NUMBERS, '36', '54')).toHaveLength(19);
    expect(expandRange(NUMBERS, '30', '50')[0]).toBe('30');
    expect(expandRange(LETTERS, 'S', 'XXXXL')).toEqual(['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL']);
    expect(expandRange(LETTERS, 'XL', 'XL')).toEqual(['XL']);
    expect(() => expandRange(LETTERS, 'XL', 'M')).toThrow(InvalidRangeError);
  });
  test('compareSizes follows the system order, not text order', () => {
    expect(compareSizes(LETTERS, 'M', '2XL')).toBeLessThan(0);
    expect(compareSizes(LETTERS, '4XL', 'S')).toBeGreaterThan(0);
    expect(compareSizes(NUMBERS, '39', '40')).toBeLessThan(0);
  });
  test('formatRange', () => {
    expect(formatRange(['M', 'L', 'XL', '2XL', '3XL'])).toBe('M – 3XL');
    expect(formatRange(['42'])).toBe('42');
    expect(formatRange([])).toBe('');
  });
});
