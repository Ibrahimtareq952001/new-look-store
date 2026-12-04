import { getTranslations } from 'next-intl/server';
import { ProductCard } from '@/components/site/ProductCard';
import type { AppLocale } from '@/i18n/routing';
import { arrivals } from '@/lib/site/data';
import { localePath } from '@/lib/site/paths';
import h from './home.module.css';

/** "وصل حديثًا": the four newest listed products. Not rendered when there are none. */
export async function NewArrivals({ locale }: { locale: AppLocale }) {
  const cards = await arrivals();
  if (cards.length === 0) return null;
  const t = await getTranslations({ locale, namespace: 'home' });
  return (
    <section aria-labelledby="arrivals-title" className={h.light}>
      <div className={h.wrap}>
        <div className={h.headingRow}>
          <h2 id="arrivals-title" className={h.title}>
            {t('arrivalsTitle')}
          </h2>
          <a href={localePath(locale, '/collection')} className={h.viewAll}>
            {t('viewAll')}
          </a>
        </div>
        <div className={h.cards}>
          {cards.map((card) => (
            <ProductCard key={card.code} card={card} locale={locale} />
          ))}
        </div>
      </div>
    </section>
  );
}
