import Image from 'next/image';
import { getLocale, getTranslations } from 'next-intl/server';
import { Footer } from '@/components/site/Footer';
import { Header } from '@/components/site/Header';
import s from '@/components/site/site.module.css';
import type { AppLocale } from '@/i18n/routing';
import { localePath } from '@/lib/site/paths';
import photo from '../../../public/photos/not-found.jpg';

// The empty hanger (NotFound board): photo, ٤٠٤, the title, and two ways back.
export default async function NotFound() {
  const locale = (await getLocale()) as AppLocale;
  const t = await getTranslations({ locale, namespace: 'notFound' });
  return (
    <>
      <Header locale={locale} variant="plain" path="/" />
      <main className={s.notFound}>
        <Image
          src={photo}
          alt={t('alt')}
          className={s.notFoundPhoto}
          sizes="(min-width: 1024px) 50vw, 100vw"
        />
        <div className={s.notFoundBody}>
          <div className={s.notFoundCode} aria-hidden="true">
            {t('code')}
          </div>
          <h1 className={s.notFoundTitle}>{t('title')}</h1>
          <p className={s.notFoundText}>{t('body')}</p>
          <div className={s.notFoundActions}>
            <a href={localePath(locale, '/collection')} className={s.buttonPrimary}>
              {t('collection')}
            </a>
            <a href={localePath(locale, '/')} className={s.buttonSecondary}>
              {t('home')}
            </a>
          </div>
        </div>
      </main>
      <Footer locale={locale} />
    </>
  );
}
