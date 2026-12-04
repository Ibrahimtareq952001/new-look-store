/**
 * The hero: the tape-and-scissors photo (portrait crop on phones, wide from 1024px),
 * "خبرة منذ ١٩٨٦", the two-line title and the two ways in.
 */
import { getImageProps } from 'next/image';
import { getTranslations } from 'next-intl/server';
import s from '@/components/site/site.module.css';
import type { AppLocale } from '@/i18n/routing';
import { num } from '@/lib/site/format';
import { localePath } from '@/lib/site/paths';
import desktopPhoto from '../../../../public/photos/hero-desktop.jpg';
import mobilePhoto from '../../../../public/photos/hero-mobile.jpg';
import h from './home.module.css';

export async function Hero({ locale, years }: { locale: AppLocale; years: number }) {
  const t = await getTranslations({ locale, namespace: 'home' });
  const b = await getTranslations({ locale, namespace: 'brand' });
  // Art direction: one <picture>, so only the photo for this screen is fetched, and eagerly,
  // since it is the largest thing above the fold (preload can only name one of the two).
  const common = { alt: t('heroAlt'), sizes: '100vw', loading: 'eager', fetchPriority: 'high' } as const;
  const {
    props: { srcSet: desktop },
  } = getImageProps({ ...common, src: desktopPhoto });
  const {
    props: { srcSet: mobile, ...img },
  } = getImageProps({ ...common, src: mobilePhoto });

  return (
    <section className={h.hero}>
      <picture>
        <source media="(min-width: 1024px)" srcSet={desktop} />
        {/* eslint-disable-next-line jsx-a11y/alt-text -- alt comes from getImageProps */}
        <img {...img} srcSet={mobile} className={`${h.photo} ${h.heroPhoto}`} />
      </picture>
      <div className={h.heroShade} />
      <div className={h.heroBody}>
        <div className={h.eyebrow}>
          <span className={h.thread} aria-hidden="true" />
          {b('since')}
        </div>
        <h1 className={h.heroTitle}>
          <span>{t('heroTitle')}</span>{' '}
          <span className={h.heroAccent}>{t('heroYears', { years: num(years, locale) })}</span>
        </h1>
        <p className={h.heroText}>{t('heroBody')}</p>
        <div className={h.actions}>
          <a href={localePath(locale, '/collection')} className={s.buttonPrimary}>
            {t('explore')}
          </a>
          <a href="#visit" className={s.buttonSecondary}>
            {t('visit')}
          </a>
        </div>
      </div>
    </section>
  );
}
