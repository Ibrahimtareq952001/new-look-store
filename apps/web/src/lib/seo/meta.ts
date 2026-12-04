/** Open Graph and description helpers. Next replaces (not merges) openGraph per page, so every page builds it whole. */
import type { Locale } from './alternates';

const OG_LOCALE: Record<Locale, string> = { ar: 'ar_EG', en: 'en_US' };
const SITE_NAME: Record<Locale, string> = { ar: 'نيو لوك', en: 'New Look' };
export const OG_IMAGE = { url: '/photos/og.jpg', width: 1200, height: 630 };

/** A meta description: one line, at most `max` characters, cut at a word. */
export function excerpt(text: string, max = 155): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function openGraph(
  locale: Locale,
  page: { title: string; description?: string; url: string; image?: string; type?: 'website' | 'article' },
) {
  const other: Locale = locale === 'ar' ? 'en' : 'ar';
  return {
    type: page.type ?? 'website',
    locale: OG_LOCALE[locale],
    alternateLocale: [OG_LOCALE[other]],
    siteName: SITE_NAME[locale],
    title: page.title,
    ...(page.description ? { description: page.description } : {}),
    url: page.url,
    images: [page.image ? { url: page.image } : OG_IMAGE],
  };
}
