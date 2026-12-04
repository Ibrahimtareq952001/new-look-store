import { getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { shopInfo } from '@/lib/site/data';
import { Icon } from './Icon';
import s from './site.module.css';

export async function Footer({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: 'brand' });
  const shop = await shopInfo();
  return (
    <footer className={s.footer}>
      <div className={s.footerInner}>
        {/* eslint-disable-next-line @next/next/no-img-element -- static SVG logo */}
        <img
          src="/brand/newlook-logo-light.svg"
          alt="New Look"
          width={155}
          height={40}
          className={s.footerLogo}
        />
        <div>{t('footer')}</div>
        <div className={s.footerAddress}>
          <Icon name="map" size={20} className={s.crimsonIcon} />
          {locale === 'ar' ? shop.addressAr : shop.addressEn}
        </div>
      </div>
    </footer>
  );
}
