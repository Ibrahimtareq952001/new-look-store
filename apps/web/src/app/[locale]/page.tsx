import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Footer } from '@/components/site/Footer';
import { Header } from '@/components/site/Header';
import type { AppLocale } from '@/i18n/routing';
import s from './home.module.css';

// Placeholder home until P4 Task 6: logo, tagline, and the site shell.
export default async function Home({ params }: PageProps<'/[locale]'>) {
  const locale = (await params).locale as AppLocale;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'brand' });
  return (
    <>
      <Header locale={locale} variant="home" path="/" current="home" />
      <main className={s.main}>
        <h1 className={s.tagline}>{locale === 'ar' ? 'للملابس الراقية' : 'Fine Menswear'}</h1>
        <p className={s.since}>{t('since')}</p>
      </main>
      <Footer locale={locale} />
    </>
  );
}
