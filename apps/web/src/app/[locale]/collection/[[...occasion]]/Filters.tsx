/**
 * The filters. Phones (Catalog board): type chips, the three sizes with the most pieces, then
 * "مقاسات تانية". Desktop (DeskCatalog board): a sidebar form with types, sizes by family and
 * colours. Every phone chip is a plain link, and the form works without JavaScript.
 */
import { getTranslations } from 'next-intl/server';
import { catalogHref, type CatalogQuery } from '@newlook/core/catalog';
import type { CatalogFacets, ProductTypeName } from '@newlook/db/catalog';
import { localText } from '@/components/site/LocalText';
import type { AppLocale } from '@/i18n/routing';
import { AutoSubmitForm } from './AutoSubmitForm';
import c from './catalog.module.css';

const toggle = (list: readonly string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

type Props = {
  locale: AppLocale;
  query: CatalogQuery;
  facets: CatalogFacets;
  allTypes: ProductTypeName[];
};

/** The types to offer: those with pieces, plus any chosen one that has none (so it can be undone). */
export function typeChoices({ locale, query, facets, allTypes }: Props) {
  const name = (t: { nameAr: string; nameEn: string }) => (locale === 'ar' ? t.nameAr : t.nameEn);
  const shown = facets.types.map((t) => ({ key: t.key, label: name(t) }));
  for (const key of query.types) {
    if (shown.some((t) => t.key === key)) continue;
    const known = allTypes.find((t) => t.key === key);
    if (known) shown.push({ key, label: name(known) });
  }
  return shown;
}

/** "بليزر وجواكيت وتيشيرتات" / "قمصان وبنطلونات" (frozen copy), else the system's own name. */
async function sizeGroupLabels(locale: AppLocale) {
  const t = await getTranslations({ locale, namespace: 'catalog' });
  const known: Record<string, string> = {
    letters: t('sizeGroups.letters'),
    numbers: t('sizeGroups.numbers'),
  };
  return (system: CatalogFacets['sizes'][number]) =>
    known[system.systemKey] ?? (locale === 'ar' ? system.nameAr : system.nameEn);
}

export async function MobileFilters(props: Props) {
  const { locale, query, facets } = props;
  const t = await getTranslations({ locale, namespace: 'catalog' });
  const groupLabel = await sizeGroupLabels(locale);
  const types = typeChoices(props);

  // The three sizes with the most pieces, plus any chosen size; the rest go in "مقاسات تانية".
  const all = facets.sizes.flatMap((sys, order) =>
    sys.values.map((v, at) => ({ ...v, system: sys.systemKey, rank: order * 100 + at })),
  );
  const top = [...all]
    .sort((a, b) => b.count - a.count || a.rank - b.rank)
    .slice(0, 3)
    .map((v) => v.size);
  for (const size of query.sizes) if (!top.includes(size)) top.push(size);
  const ordered = all.filter((v) => top.includes(v.size));
  for (const size of query.sizes) {
    if (!ordered.some((v) => v.size === size)) ordered.push({ size, count: 0, system: '', rank: 1e6 });
  }
  ordered.sort((a, b) => a.rank - b.rank);
  const rest = facets.sizes
    .map((sys) => ({ sys, values: sys.values.filter((v) => !top.includes(v.size)) }))
    .filter((g) => g.values.length > 0);

  const sizeChip = (size: string) => (
    <a
      key={size}
      href={catalogHref(locale, query, { sizes: toggle(query.sizes, size) })}
      className={c.sizeChip}
      aria-current={query.sizes.includes(size) ? 'true' : undefined}
      dir="ltr"
    >
      {size}
    </a>
  );

  return (
    <div className={c.mobileRows}>
      {types.length > 0 ? (
        <div role="group" aria-label={t('type')} className={c.row}>
          <span className={c.rowLabel} aria-hidden="true">
            {t('type')}
          </span>
          {types.map((type) => (
            <a
              key={type.key}
              href={catalogHref(locale, query, { types: toggle(query.types, type.key) })}
              className={c.chip}
              aria-current={query.types.includes(type.key) ? 'true' : undefined}
            >
              {type.label}
            </a>
          ))}
        </div>
      ) : null}
      {ordered.length > 0 ? (
        <div role="group" aria-label={t('mySize')} className={c.row}>
          <span className={c.rowLabel} aria-hidden="true">
            {t('mySize')}
          </span>
          {ordered.map((v) => sizeChip(v.size))}
          {rest.length > 0 ? (
            <details className={c.more}>
              <summary className={c.moreSummary}>{t('moreSizes')}</summary>
              <div className={c.moreBody}>
                {rest.map((g) => (
                  <div key={g.sys.systemKey} className={c.moreGroup}>
                    {rest.length > 1 || facets.sizes.length > 1 ? (
                      <span className={c.groupLabel}>{groupLabel(g.sys)}</span>
                    ) : null}
                    <div className={c.chips}>{g.values.map((v) => sizeChip(v.size))}</div>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export async function DesktopFilters(props: Props & { action: string; clearHref: string }) {
  const { locale, query, facets, action, clearHref } = props;
  const t = await getTranslations({ locale, namespace: 'catalog' });
  const groupLabel = await sizeGroupLabels(locale);
  const types = typeChoices(props);
  return (
    <aside aria-label={t('filters')} className={c.aside}>
      <AutoSubmitForm locale={locale} occasion={query.occasion} action={action} className={c.asideForm}>
        {query.q ? <input type="hidden" name="q" value={query.q} /> : null}
        {query.sort !== 'newest' ? <input type="hidden" name="sort" value={query.sort} /> : null}
        {types.length > 0 ? (
          <fieldset className={c.fieldset}>
            <legend className={c.legend}>{t('type')}</legend>
            {types.map((type) => (
              <label key={type.key} className={c.check}>
                <input
                  type="checkbox"
                  name="type"
                  value={type.key}
                  defaultChecked={query.types.includes(type.key)}
                />
                {type.label}
              </label>
            ))}
          </fieldset>
        ) : null}
        {facets.sizes.length > 0 ? (
          <fieldset className={c.fieldset}>
            <legend className={c.legend}>{t('mySize')}</legend>
            {facets.sizes.map((sys) => (
              <div key={sys.systemKey} className={c.sizeGroup}>
                <span className={c.groupLabel}>{groupLabel(sys)}</span>
                <div className={c.chips}>
                  {sys.values.map((v) => (
                    <label key={v.size} className={c.sizeToggle} dir="ltr">
                      <input
                        type="checkbox"
                        name="size"
                        value={v.size}
                        defaultChecked={query.sizes.includes(v.size)}
                      />
                      <span>{v.size}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
        ) : null}
        {facets.colors.length > 0 ? (
          <fieldset className={c.fieldset}>
            <legend className={c.legend}>{t('color')}</legend>
            <div className={c.chips}>
              {facets.colors.map((color) => {
                const hex = color.hex.replace(/^#/, '').toLowerCase();
                return (
                  <label key={hex} className={c.swatchToggle}>
                    <input
                      type="checkbox"
                      name="color"
                      value={hex}
                      defaultChecked={query.colors.includes(hex)}
                      aria-label={localText(locale, color.nameAr, color.nameEn).text}
                    />
                    <span style={{ backgroundColor: color.hex }} />
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}
        <button type="submit" className={`${c.applyButton} ${c.noJsSubmit}`}>
          {t('apply')}
        </button>
        <a href={clearHref} className={c.clear}>
          {t('clear')}
        </a>
      </AutoSubmitForm>
    </aside>
  );
}
