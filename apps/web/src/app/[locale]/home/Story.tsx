import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import photo from '../../../../public/photos/story.jpg';
import h from './home.module.css';

/**
 * "حكايتنا". The photo is the workbench until the photo of Mr Tarek is approved (P9);
 * the board's "صورة مؤقتة" caption is a design note and is not shown (Choice 7).
 */
export async function Story({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: 'home' });
  return (
    <section id="story" aria-labelledby="story-title" className={`${h.wrap} ${h.split} ${h.story}`}>
      <Image
        src={photo}
        alt={t('storyAlt')}
        sizes="(min-width: 1024px) 50vw, 100vw"
        className={`${h.photo} ${h.storyPhoto}`}
      />
      <div className={h.storyText}>
        <h2 id="story-title" className={h.title}>
          {t('storyTitle')}
        </h2>
        <p>{t('storyBody')}</p>
        <div className={h.signature}>{t('storySignature')}</div>
      </div>
    </section>
  );
}
