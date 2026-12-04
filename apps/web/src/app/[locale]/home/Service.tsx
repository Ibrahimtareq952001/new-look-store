import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { Icon, type IconName } from '@/components/site/Icon';
import type { AppLocale } from '@/i18n/routing';
import photo from '../../../../public/photos/service.jpg';
import h from './home.module.css';

/** "في خدمتك": free alterations, styling advice, and asking about sizes on WhatsApp. */
export async function Service({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: 'home' });
  const items: { icon: IconName; accent: boolean; title: string; body: string }[] = [
    { icon: 'alterations', accent: true, title: t('alterationsTitle'), body: t('alterationsBody') },
    { icon: 'styling', accent: false, title: t('stylingTitle'), body: t('stylingBody') },
    { icon: 'whatsapp', accent: true, title: t('askTitle'), body: t('askBody') },
  ];
  return (
    <section id="service" aria-labelledby="service-title" className={h.light}>
      <div className={`${h.wrap} ${h.service}`}>
        <h2 id="service-title" className={`${h.title} ${h.serviceHeading}`}>
          {t('serviceTitle')}
        </h2>
        <Image
          src={photo}
          alt={t('serviceAlt')}
          sizes="(min-width: 1024px) 50vw, 100vw"
          className={`${h.photo} ${h.servicePhoto}`}
        />
        <ul className={h.serviceList}>
          {items.map((item) => (
            <li key={item.icon} className={h.serviceItem}>
              <Icon
                name={item.icon}
                size={28}
                className={item.accent ? h.serviceIconAccent : h.serviceIcon}
              />
              <div>
                <h3 className={h.serviceTitle}>{item.title}</h3>
                <p className={h.serviceBody}>{item.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
