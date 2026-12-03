import { formatProductCode, parseProductCode } from './product-code';

test('formatProductCode pads to 4 digits and grows past 9999', () => {
  expect(formatProductCode(1)).toBe('NL-0001');
  expect(formatProductCode(142)).toBe('NL-0142');
  expect(formatProductCode(12345)).toBe('NL-12345');
});
test('parseProductCode accepts any case and Arabic digits, rejects junk', () => {
  expect(parseProductCode('nl-0142')).toBe(142);
  expect(parseProductCode('NL-٠١٤٢')).toBe(142);
  expect(parseProductCode('NL-')).toBeNull();
  expect(parseProductCode('0142')).toBeNull();
});
