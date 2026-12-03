import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import s from './home.module.css';

// Placeholder home until P4: logo, tagline, and the language switch.
export default function Home({ params }: PageProps<'/[locale]'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations();
  return (
    <main className={s.main}>
      {/* eslint-disable-next-line @next/next/no-img-element -- static SVG logo */}
      <img src="/brand/newlook-logo-light.svg" alt="New Look" width={280} height={72} className={s.logo} />
      <h1 className={s.tagline}>{t('home.tagline')}</h1>
      <p className={s.since}>{t('home.since')}</p>
      <a href={locale === 'ar' ? '/en' : '/'} lang={locale === 'ar' ? 'en' : 'ar'} className={s.switch}>
        {t('nav.switchLanguage')}
      </a>
    </main>
  );
}
