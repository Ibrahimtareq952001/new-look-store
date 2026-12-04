/**
 * The catalog card: photo on the product background, "جديد", name, the span of sizes in stock,
 * the price (or "اسأل عن السعر") and the colours. Product photos keep their true colours.
 */
import { useTranslations } from 'next-intl';
import type { CatalogCard } from '@newlook/db/catalog';
import type { AppLocale } from '@/i18n/routing';
import { mediaUrl } from '@/lib/site/media';
import { localePath } from '@/lib/site/paths';
import { LocalText, localText } from './LocalText';
import { Price } from './Price';
import s from './site.module.css';
import { comma } from '@/lib/site/format';

export function ProductCard({
  card,
  locale,
  eager = false,
}: {
  card: CatalogCard;
  locale: AppLocale;
  eager?: boolean;
}) {
  const t = useTranslations('card');
  const colorNames = card.colors.map((c) => localText(locale, c.nameAr, c.nameEn).text).join(comma(locale));
  return (
    <a href={localePath(locale, `/p/${card.code}`)} className={s.card}>
      <div className={s.cardPhoto}>
        {card.coverKey ? (
          // eslint-disable-next-line @next/next/no-img-element -- photos come from our own S3; P6 adds sizes
          <img
            src={mediaUrl(card.coverKey)}
            alt=""
            width={800}
            height={1000}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
          />
        ) : null}
        {card.isNew ? <span className={s.badge}>{t('new')}</span> : null}
      </div>
      <span className={s.cardName}>
        <LocalText locale={locale} ar={card.nameAr} en={card.nameEn} />
      </span>
      <span className={s.cardMeta}>
        <span dir="ltr">{card.sizeSpan}</span>
        <Price price={card.price} locale={locale} />
      </span>
      {card.colors.length > 1 ? (
        <span className={s.cardColors} role="img" aria-label={t('colors', { names: colorNames })}>
          {card.colors.map((c) => (
            <span key={c.hex + c.nameAr} className={s.swatch} style={{ backgroundColor: c.hex }} />
          ))}
        </span>
      ) : null}
    </a>
  );
}
