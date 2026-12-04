import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import {
  OCCASIONS,
  occasionFromSlug,
  parseCatalogQuery,
  type CatalogQuery,
  type Occasion,
} from '@newlook/core/catalog';
import { Footer } from '@/components/site/Footer';
import { Header } from '@/components/site/Header';
import { Icon } from '@/components/site/Icon';
import s from '@/components/site/site.module.css';
import type { AppLocale } from '@/i18n/routing';
import { alternates } from '@/lib/seo/alternates';
import { openGraph } from '@/lib/seo/meta';
import { decodeQuery, QUERY_SEGMENT, toParams } from '@/lib/site/catalog-route';
import { localePath } from '@/lib/site/paths';
import c from './catalog.module.css';
import { Results } from './Results';

type Props = PageProps<'/[locale]/collection/[[...occasion]]'>;

export function generateStaticParams() {
  return [{ occasion: [] }, ...OCCASIONS.map((o) => ({ occasion: [o.slug] }))];
}

/**
 * The route's segments: [] or [occasion], plus [__q, <query>] when the proxy carried a query
 * string over (lib/site/catalog-route.ts). Anything else is a 404 (the proxy sends it there too).
 */
function route(segments: string[] | undefined): { query: CatalogQuery; path: string } {
  const all = segments ?? [];
  const at = all.indexOf(QUERY_SEGMENT);
  const head = at < 0 ? all : all.slice(0, at);
  if (head.length > 1 || (at >= 0 && all.length < at + 2)) notFound();
  const occasion: Occasion | null = head[0] ? occasionFromSlug(head[0]) : null;
  if (head[0] && !occasion) notFound();
  const search = at < 0 ? '' : decodeQuery(all.slice(at + 1));
  return {
    query: parseCatalogQuery(toParams(new URLSearchParams(search)), occasion),
    path: head[0] ? `/collection/${head[0]}` : '/collection',
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: l, occasion: segments } = await params;
  const locale = l as AppLocale;
  const { query, path } = route(segments);
  const occasion = query.occasion;
  const [t, o, b, m] = await Promise.all([
    getTranslations({ locale, namespace: 'catalog' }),
    getTranslations({ locale, namespace: 'occasions' }),
    getTranslations({ locale, namespace: 'brand' }),
    getTranslations({ locale, namespace: 'meta' }),
  ]);
  const filtered =
    query.types.length + query.sizes.length + query.colors.length > 0 ||
    query.q !== null ||
    query.sort !== 'newest';
  const isPublic = process.env.SITE_PUBLIC === 'true';
  const title = `${occasion ? o(occasion) : t('allTitle')} · ${b('name')}`;
  return {
    title,
    description: m('description'),
    alternates: alternates(path, undefined, locale),
    openGraph: openGraph(locale, { title, description: m('description'), url: localePath(locale, path) }),
    robots: !isPublic
      ? { index: false, follow: false }
      : filtered
        ? { index: false, follow: true }
        : undefined,
  };
}

export default async function Collection({ params }: Props) {
  const { locale: l, occasion: segments } = await params;
  const locale = l as AppLocale;
  setRequestLocale(locale);
  const { query, path } = route(segments);
  const occasion = query.occasion;
  const [t, n, o] = await Promise.all([
    getTranslations({ locale, namespace: 'catalog' }),
    getTranslations({ locale, namespace: 'nav' }),
    getTranslations({ locale, namespace: 'occasions' }),
  ]);

  return (
    <>
      <Header
        locale={locale}
        variant="catalog"
        path={path}
        current="collection"
        action={
          <a href="#search" className={s.iconButton} aria-label={n('search')}>
            <Icon name="search" />
          </a>
        }
      />
      <main className={c.page}>
        <div className={c.inner}>
          <div className={c.titleBlock}>
            <nav aria-label={n('breadcrumb')} className={c.breadcrumb}>
              <a href={localePath(locale, '/')}>{n('home')}</a> / {n('collection')}
            </nav>
            <h1 className={c.title}>{occasion ? o(occasion) : t('allTitle')}</h1>
          </div>
          <Results locale={locale} query={query} />
        </div>
      </main>
      <Footer locale={locale} />
    </>
  );
}
