import { useLocale, useTranslations } from 'next-intl';
import s from './home.module.css';

export default function NotFound() {
  const t = useTranslations('notFound');
  const locale = useLocale();
  return (
    <main className={s.main}>
      <p className={s.tagline} aria-hidden="true">
        {locale === 'ar' ? '٤٠٤' : '404'}
      </p>
      <h1>{t('title')}</h1>
      <p className={s.since}>{t('body')}</p>
      <a href={locale === 'ar' ? '/' : '/en'} className={s.switch}>
        {t('home')}
      </a>
    </main>
  );
}
