import { expect, test } from 'vitest';
import { arabicFingerprint } from './fingerprint';

test('a fingerprint is 64 hex characters', () => {
  expect(arabicFingerprint('قميص كلاسيك')).toMatch(/^[0-9a-f]{64}$/);
});

test('spacing and Unicode form do not change the fingerprint', () => {
  const clean = arabicFingerprint('قميص كلاسيك');
  expect(arabicFingerprint('  قميص   كلاسيك ')).toBe(clean);
  // U+0627 U+0655 (decomposed) vs U+0625 (precomposed)
  expect(arabicFingerprint('إ')).toBe(arabicFingerprint('إ'));
});

test('blank text has no fingerprint', () => {
  expect(arabicFingerprint(null)).toBeNull();
  expect(arabicFingerprint(undefined)).toBeNull();
  expect(arabicFingerprint('')).toBeNull();
  expect(arabicFingerprint('   ')).toBeNull();
});

test('two different texts differ', () => {
  expect(arabicFingerprint('قميص')).not.toBe(arabicFingerprint('بنطلون'));
});
