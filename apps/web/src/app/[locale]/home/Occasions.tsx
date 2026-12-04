import Image, { type StaticImageData } from 'next/image';
import { getTranslations } from 'next-intl/server';
import { OCCASIONS, type OccasionSlug } from '@newlook/core/catalog';
import type { AppLocale } from '@/i18n/routing';
import { localePath } from '@/lib/site/paths';
import casual from '../../../../public/photos/occasion-casual.jpg';
import weddings from '../../../../public/photos/occasion-weddings.jpg';
import winter from '../../../../public/photos/occasion-winter.jpg';
import work from '../../../../public/photos/occasion-work.jpg';
import h from './home.module.css';

const PHOTOS: Record<OccasionSlug, StaticImageData> = { weddings, work, casual, winter };

/** "تسوّق حسب المناسبة": four photo cards, each opening its occasion in the collection. */
export async function Occasions({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: 'home' });
  const o = await getTranslations({ locale, namespace: 'occasions' });
  return (
    <section id="occasions" aria-labelledby="occasions-title" className={h.wrap}>
      <div className={h.heading}>
        <h2 id="occasions-title" className={h.title}>
          {t('occasionsTitle')}
        </h2>
        <p className={h.lede}>{t('occasionsBody')}</p>
      </div>
      <div className={h.occasionGrid}>
        {OCCASIONS.map((occasion) => (
          <a
            key={occasion.slug}
            href={localePath(locale, `/collection/${occasion.slug}`)}
            className={h.occasion}
          >
            <Image
              src={PHOTOS[occasion.slug]}
              alt=""
              sizes="(min-width: 1024px) 25vw, 50vw"
              className={h.photo}
            />
            <span className={h.occasionText}>
              <span className={h.occasionName}>{o(occasion.key)}</span>
              <span className={h.occasionHint}>{t(`occasionHints.${occasion.key}`)}</span>
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}
