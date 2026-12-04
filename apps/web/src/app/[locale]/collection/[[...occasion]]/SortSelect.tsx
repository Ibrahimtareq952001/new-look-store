import { getTranslations } from 'next-intl/server';
import type { CatalogQuery, CatalogSort } from '@newlook/core/catalog';
import { Icon } from '@/components/site/Icon';
import type { AppLocale } from '@/i18n/routing';
import { AutoSubmitForm } from './AutoSubmitForm';
import c from './catalog.module.css';

const LABEL: Record<CatalogSort, 'newest' | 'priceAsc' | 'priceDesc'> = {
  newest: 'newest',
  'price-asc': 'priceAsc',
  'price-desc': 'priceDesc',
};

/** "رتّب حسب": a select that keeps the other filters as hidden fields. */
export async function SortSelect({
  locale,
  query,
  action,
}: {
  locale: AppLocale;
  query: CatalogQuery;
  action: string;
}) {
  const t = await getTranslations({ locale, namespace: 'catalog' });
  return (
    <AutoSubmitForm locale={locale} occasion={query.occasion} action={action} className={c.sort}>
      {query.q ? <input type="hidden" name="q" value={query.q} /> : null}
      {query.types.map((v) => (
        <input key={`t${v}`} type="hidden" name="type" value={v} />
      ))}
      {query.sizes.map((v) => (
        <input key={`s${v}`} type="hidden" name="size" value={v} />
      ))}
      {query.colors.map((v) => (
        <input key={`c${v}`} type="hidden" name="color" value={v} />
      ))}
      <label className={c.sortLabel}>
        <span className={c.sortText}>{t('sortBy')}</span>
        <Icon name="sort" size={20} className={c.sortIcon} />
        <select name="sort" defaultValue={query.sort} className={c.sortSelect}>
          {(Object.keys(LABEL) as CatalogSort[]).map((sort) => (
            <option key={sort} value={sort}>
              {t(`sort.${LABEL[sort]}`)}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className={c.noJsSubmit}>
        {t('apply')}
      </button>
    </AutoSubmitForm>
  );
}
