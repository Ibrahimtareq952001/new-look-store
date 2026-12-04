/**
 * Everything that depends on the query string: the search, the occasion tabs, the filters,
 * the grid or the empty state, and paging.
 */
import { getTranslations } from 'next-intl/server';
import { catalogHref, OCCASIONS, type CatalogQuery, type Occasion } from '@newlook/core/catalog';
import { whatsappLink } from '@newlook/core/order';
import { CATALOG_PAGE_SIZE } from '@newlook/db/catalog';
import { ProductCard } from '@/components/site/ProductCard';
import s from '@/components/site/site.module.css';
import type { AppLocale } from '@/i18n/routing';
import { catalog, shopInfo, types } from '@/lib/site/data';
import { joinList, num } from '@/lib/site/format';
import { localePath } from '@/lib/site/paths';
import c from './catalog.module.css';
import { EmptyState } from './EmptyState';
import { DesktopFilters, MobileFilters, typeChoices } from './Filters';
import { SearchBox } from './SearchBox';
import { SortSelect } from './SortSelect';

export async function Results({ locale, query }: { locale: AppLocale; query: CatalogQuery }) {
  const [{ items, total, facets }, allTypes, shop, t, o] = await Promise.all([
    catalog(query),
    types(),
    shopInfo(),
    getTranslations({ locale, namespace: 'catalog' }),
    getTranslations({ locale, namespace: 'occasions' }),
  ]);
  const wa = whatsappLink(shop.whatsappNumber);
  const path = catalogHref(
    locale,
    { ...query, types: [], sizes: [], colors: [], q: null, sort: 'newest', page: 1 },
    {},
  );
  const clearHref = catalogHref(locale, query, { types: [], sizes: [], colors: [], q: null });
  const shown = Math.min(total, (query.page - 1) * CATALOG_PAGE_SIZE + items.length);
  const filterProps = { locale, query, facets, allTypes };

  const countLine = query.q
    ? t('searchResults', { count: total, n: num(total, locale), q: query.q })
    : query.sizes.length
      ? t('countInSize', { count: total, n: num(total, locale), size: joinList(query.sizes, locale) })
      : t('count', { count: total, n: num(total, locale) });

  const chosenTypes = typeChoices(filterProps).filter((x) => query.types.includes(x.key));
  const tab = (key: Occasion | null, label: string) => (
    <a
      key={key ?? 'all'}
      href={catalogHref(locale, query, { occasion: key })}
      className={c.tab}
      aria-current={query.occasion === key ? 'page' : undefined}
    >
      {label}
    </a>
  );

  return (
    <>
      <SearchBox
        action={localePath(locale, '/collection')}
        q={query.q}
        closeHref={query.q ? catalogHref(locale, query, { q: null }) : '#'}
      />
      <nav aria-label={t('occasionsNav')} className={c.tabs}>
        {OCCASIONS.map((x) => tab(x.key, o(x.key)))}
        {tab(null, t('all'))}
      </nav>
      <div className={c.layout}>
        <DesktopFilters {...filterProps} action={path} clearHref={clearHref} />
        <div className={c.content}>
          <section aria-label={t('filters')} className={c.filters}>
            <MobileFilters {...filterProps} />
            {total > 0 || query.q ? (
              <div className={c.bar}>
                <span className={c.count}>{countLine}</span>
                <SortSelect locale={locale} query={query} action={path} />
              </div>
            ) : null}
          </section>
          {total === 0 ? (
            <EmptyState
              locale={locale}
              query={query}
              facets={facets}
              typeLabel={chosenTypes.length === 1 ? chosenTypes[0]!.label : null}
              whatsappHref={wa}
              clearHref={clearHref}
            />
          ) : (
            <>
              <div className={c.grid}>
                {items.map((card, i) => (
                  <ProductCard key={card.code} card={card} locale={locale} eager={i < 4} />
                ))}
              </div>
              <div className={c.pager}>
                <span className={c.showing}>
                  {t('showing', { shown: num(shown, locale), total: num(total, locale) })}
                </span>
                {shown < total ? (
                  <a
                    href={catalogHref(locale, query, { page: query.page + 1 })}
                    className={s.buttonSecondaryDark}
                  >
                    {t('showMore')}
                  </a>
                ) : null}
                <a href={wa} className={`${s.buttonSecondaryDark} ${c.ask}`} target="_blank" rel="noopener">
                  {t('askSize')}
                </a>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
