/** Numbers in the visitor's language: Arabic-Indic digits in Arabic (٦، ٢٠١٦), Latin in English. */
import type { AppLocale } from '@/i18n/routing';

const ar = new Intl.NumberFormat('ar-EG', { useGrouping: false });
const en = new Intl.NumberFormat('en-US', { useGrouping: false });

export function num(n: number, locale: AppLocale): string {
  return (locale === 'ar' ? ar : en).format(n);
}

/** The list separator in the visitor's language: "، " in Arabic, ", " in English. */
export function comma(locale: AppLocale): string {
  return locale === 'ar' ? '، ' : ', ';
}

export function joinList(items: readonly string[], locale: AppLocale): string {
  return items.join(comma(locale));
}
