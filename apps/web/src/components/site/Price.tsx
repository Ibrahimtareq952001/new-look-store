import { useTranslations } from 'next-intl';
import { formatPrice } from '@newlook/core/order';
import type { AppLocale } from '@/i18n/routing';

/** Whole pounds, or "اسأل عن السعر" when the price is empty. */
export function Price({
  price,
  locale,
  className,
}: {
  price: number | null;
  locale: AppLocale;
  className?: string;
}) {
  const t = useTranslations('card');
  return <span className={className}>{price === null ? t('askPrice') : formatPrice(price, locale)}</span>;
}
