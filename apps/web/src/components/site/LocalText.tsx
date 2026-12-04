/**
 * A product field in the page's language. On /en, a field with no English yet falls back to
 * Arabic, marked lang="ar" dir="rtl" so it reads and renders correctly (Review Focus 5).
 */
import type { AppLocale } from '@/i18n/routing';

export function localText(locale: AppLocale, ar: string, en: string | null | undefined) {
  return locale === 'en' && en ? { text: en, fallback: false } : { text: ar, fallback: locale === 'en' };
}

export function LocalText({
  locale,
  ar,
  en,
}: {
  locale: AppLocale;
  ar: string;
  en: string | null | undefined;
}) {
  const { text, fallback } = localText(locale, ar, en);
  return fallback ? (
    <span lang="ar" dir="rtl">
      {text}
    </span>
  ) : (
    <>{text}</>
  );
}
