import { alternates } from './alternates';

test('Arabic has no prefix, English is under /en, x-default is Arabic', () => {
  const a = alternates('/catalog', 'https://example.test');
  expect(a.languages).toEqual({
    ar: 'https://example.test/catalog',
    en: 'https://example.test/en/catalog',
    'x-default': 'https://example.test/catalog',
  });
});

test('the home page and trailing slashes', () => {
  expect(alternates('/', 'https://example.test/').languages).toEqual({
    ar: 'https://example.test/',
    en: 'https://example.test/en',
    'x-default': 'https://example.test/',
  });
  expect(alternates('/catalog/', 'https://example.test').languages.en).toBe(
    'https://example.test/en/catalog',
  );
});

test('canonical follows the current locale', () => {
  expect(alternates('/p/NL-0142', 'https://example.test', 'en').canonical).toBe(
    'https://example.test/en/p/NL-0142',
  );
  expect(alternates('/p/NL-0142', 'https://example.test', 'ar').canonical).toBe(
    'https://example.test/p/NL-0142',
  );
});
