/** hreflang links for a page that exists in both languages. Arabic has no prefix; English is under /en. */
export type Locale = 'ar' | 'en';

export function alternates(
  path: string,
  siteUrl = process.env.SITE_URL ?? 'http://localhost:3000',
  locale: Locale = 'ar',
) {
  const base = siteUrl.replace(/\/+$/, '');
  const clean = '/' + path.replace(/^\/+|\/+$/g, '');
  const ar = clean === '/' ? `${base}/` : `${base}${clean}`;
  const en = clean === '/' ? `${base}/en` : `${base}/en${clean}`;
  return { canonical: locale === 'en' ? en : ar, languages: { ar, en, 'x-default': ar } };
}
