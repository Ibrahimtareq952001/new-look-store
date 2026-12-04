import { getTranslations } from 'next-intl/server';
import { formatClock } from '@newlook/core/shop';
import { whatsappLink } from '@newlook/core/order';
import { Icon } from '@/components/site/Icon';
import s from '@/components/site/site.module.css';
import type { AppLocale } from '@/i18n/routing';
import { shopInfo } from '@/lib/site/data';
import h from './home.module.css';
import { VisitStatus } from './VisitStatus';

/**
 * "زورنا": the address, the hours and the live status, all from the shop settings.
 * No embedded map (self-hosted rule): the map button links out, and is hidden until the
 * settings have a maps link (Choice 8).
 */
export async function Visit({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: 'visit' });
  const shop = await shopInfo();
  const address = locale === 'ar' ? shop.addressAr : shop.addressEn;
  const { open, close } = shop.openingHours.daily;
  const mapButton = shop.mapsUrl ? (
    <a href={shop.mapsUrl} className={s.buttonSecondary} target="_blank" rel="noopener">
      <Icon name="map" size={20} />
      {t('map')}
    </a>
  ) : null;
  return (
    <section id="visit" aria-labelledby="visit-title" className={`${h.wrap} ${h.split} ${h.visit}`}>
      <div className={h.visitInfo}>
        <h2 id="visit-title" className={h.title}>
          {t('title')}
        </h2>
        <div className={h.visitLine}>
          <Icon name="map" size={22} className={h.visitIcon} />
          {address}
        </div>
        <div className={h.visitLine}>
          <Icon name="clock" size={22} className={h.visitIcon} />
          {t('hours', { open: formatClock(open, locale), close: formatClock(close, locale) })}
        </div>
        <VisitStatus
          locale={locale}
          hours={shop.openingHours}
          timezone={shop.timezone}
          whatsappHref={whatsappLink(shop.whatsappNumber)}
          mapButton={mapButton}
        />
      </div>
      <div className={h.visitPanel} aria-hidden="true">
        <Icon name="map" size={40} className={h.visitIcon} />
        <span>{address}</span>
      </div>
    </section>
  );
}
