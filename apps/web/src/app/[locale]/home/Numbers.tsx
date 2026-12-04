import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { num } from '@/lib/site/format';
import photo from '../../../../public/photos/numbers.jpg';
import h from './home.module.css';

/** Three facts over a dim photo: the years, 2016 on Radwan Street, free alterations. */
export async function Numbers({ locale, years }: { locale: AppLocale; years: number }) {
  const t = await getTranslations({ locale, namespace: 'home' });
  const facts = [
    { value: num(years, locale), label: t('yearsLabel') },
    { value: t('since2016'), label: t('since2016Label') },
    { value: t('alterationsValue'), label: t('alterationsLabel') },
  ];
  return (
    <section className={h.numbers}>
      <Image src={photo} alt="" sizes="100vw" className={`${h.photo} ${h.numbersPhoto}`} />
      <ul className={h.numbersList}>
        {facts.map((f) => (
          <li key={f.label} className={h.number}>
            <span className={h.numberValue}>{f.value}</span>
            <span className={h.numberLabel}>{f.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
