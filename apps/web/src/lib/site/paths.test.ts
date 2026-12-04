import { LANG_COOKIE, localePath, switchHref } from './paths';

test('locale paths: Arabic has no prefix, English is under /en', () => {
  expect(localePath('en', '/')).toBe('/en');
  expect(localePath('ar', '/')).toBe('/');
  expect(localePath('en', '/p/NL-0142')).toBe('/en/p/NL-0142');
  expect(localePath('ar', '/p/NL-0142')).toBe('/p/NL-0142');
  expect(localePath('en', '/#visit')).toBe('/en#visit');
});

test('switching language keeps the page and the query', () => {
  expect(switchHref('/p/NL-0142', '?color=x', 'en')).toBe('/en/p/NL-0142?color=x');
  expect(switchHref('/en/collection/work', '?size=XL', 'ar')).toBe('/collection/work?lang=ar&size=XL');
  expect(switchHref('/en', '', 'ar')).toBe('/?lang=ar');
  expect(switchHref('/', '', 'en')).toBe('/en');
  expect(switchHref('/en/p/NL-0142', '', 'en')).toBe('/en/p/NL-0142');
  expect(switchHref('/collection', '?lang=ar&q=x', 'en')).toBe('/en/collection?q=x');
});

test('the language cookie name', () => {
  expect(LANG_COOKIE).toBe('nl_lang');
});
