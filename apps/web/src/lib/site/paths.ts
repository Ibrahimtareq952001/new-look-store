/** Site URLs per language. Arabic has no prefix; English is under /en. */
import type { AppLocale } from '@/i18n/routing';

/** Remembers a visitor's language choice. Only `/` redirects by it (see proxy.ts). */
export const LANG_COOKIE = 'nl_lang';

/** `/p/NL-0142` → `/en/p/NL-0142` for English; `/` → `/en`; `/#visit` → `/en#visit`. */
export function localePath(locale: AppLocale, path: string): string {
  if (locale === 'ar') return path;
  if (path === '/') return '/en';
  if (path.startsWith('/#') || path.startsWith('/?')) return `/en${path.slice(1)}`;
  return `/en${path}`;
}

/** The same page and query in the other language. Going to Arabic adds `lang=ar`, which the proxy reads. */
export function switchHref(pathname: string, search: string, to: AppLocale): string {
  const bare = pathname === '/en' ? '/' : pathname.startsWith('/en/') ? pathname.slice(3) : pathname;
  const params = new URLSearchParams(search);
  params.delete('lang');
  if (to === 'ar') params.set('lang', 'ar');
  const sorted = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query = new URLSearchParams(sorted).toString();
  const path = localePath(to, bare);
  return query ? `${path}?${query}` : path;
}
