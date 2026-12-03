import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: ['ar', 'en'],
  defaultLocale: 'ar',
  // Arabic has no prefix (/), English lives under /en.
  localePrefix: 'as-needed',
  // Arabic always opens first (design §5): never redirect by the browser's language.
  localeDetection: false,
});

export type AppLocale = (typeof routing.locales)[number];
export const dirOf = (locale: AppLocale) => (locale === 'ar' ? 'rtl' : 'ltr');
