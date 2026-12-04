/**
 * Nothing matches (StateCatalogEmpty board): what's missing, WhatsApp, the nearest size that
 * has pieces, and a way back to everything in this occasion.
 */
import { getTranslations } from 'next-intl/server';
import { catalogHref, nearestSize, type CatalogQuery } from '@newlook/core/catalog';
import type { CatalogFacets } from '@newlook/db/catalog';
import { Icon } from '@/components/site/Icon';
import s from '@/components/site/site.module.css';
import type { AppLocale } from '@/i18n/routing';
import { joinList, num } from '@/lib/site/format';
import c from './catalog.module.css';

export async function EmptyState({
  locale,
  query,
  facets,
  typeLabel,
  whatsappHref,
  clearHref,
}: {
  locale: AppLocale;
  query: CatalogQuery;
  facets: CatalogFacets;
  /** The chosen type's name, when exactly one is chosen. */
  typeLabel: string | null;
  whatsappHref: string;
  clearHref: string;
}) {
  const t = await getTranslations({ locale, namespace: 'catalog.empty' });
  const size = joinList(query.sizes, locale);
  const title =
    typeLabel && size
      ? t('titleType', { type: typeLabel, size })
      : size
        ? t('titleSize', { size })
        : t('titleAny');

  // The nearest size with pieces, in the same size family as the one asked for.
  const wanted = query.sizes[0];
  const system = wanted ? facets.sizes.find((sys) => sys.allValues.includes(wanted)) : undefined;
  const nearest =
    wanted && system
      ? nearestSize(system.allValues, wanted, new Map(system.values.map((v) => [v.size, v.count])))
      : null;

  return (
    <section role="status" className={c.empty}>
      <Icon name="collection" size={56} className={c.emptyIcon} />
      <h2 className={c.emptyTitle}>{title}</h2>
      <p className={c.emptyText}>{t('body')}</p>
      <a href={whatsappHref} className={`${s.buttonPrimary} ${c.emptyButton}`} target="_blank" rel="noopener">
        <Icon name="whatsapp" size={20} />
        {t('ask')}
      </a>
      {nearest && nearest.size !== wanted ? (
        <a
          href={catalogHref(locale, query, { sizes: [nearest.size] })}
          className={`${s.buttonSecondaryDark} ${c.emptyButton}`}
        >
          {t('nearest', { size: nearest.size, count: nearest.count, n: num(nearest.count, locale) })}
        </a>
      ) : null}
      <a href={clearHref} className={c.clear}>
        {t('clear')}
      </a>
    </section>
  );
}
