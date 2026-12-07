import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Footer } from '@/components/site/Footer';
import { Header } from '@/components/site/Header';
import { LocalText, localText } from '@/components/site/LocalText';
import { Price } from '@/components/site/Price';
import { ProductCard } from '@/components/site/ProductCard';
import type { AppLocale } from '@/i18n/routing';
import { alternates } from '@/lib/seo/alternates';
import { jsonLdScript, productJsonLd } from '@/lib/seo/jsonld';
import { excerpt, openGraph } from '@/lib/seo/meta';
import { codes, lookFor, product, shopInfo } from '@/lib/site/data';
import { mediaUrl, siteUrl } from '@/lib/site/media';
import { localePath } from '@/lib/site/paths';
import { ProductView, type PickerVariant } from './Picker';
import p from './product.module.css';
import { ShareButton } from './ShareButton';

type Props = PageProps<'/[locale]/p/[code]'>;

/**
 * The page reads its code outside <Suspense> on purpose, so a navigation to it blocks: the
 * whole view is that product's, and it must decide 404 before anything is sent (ADR 0005 turned
 * down streaming it; NLK-77 measured a boundary around the view: LCP 0.9 s → 4.1 s). A narrow
 * boundary is NLK-110. This only tells `next dev` not to flag it (NLK-117): the page still
 * prerenders its listed codes and its shell.
 */
export const instant = false;

/** Listed products are built ahead; any other code renders on first visit (and 404s if not listed). */
export async function generateStaticParams() {
  const listed = await codes();
  // A dynamic route needs at least one value at build time, even with an empty database.
  return listed.length ? listed.map(({ code }) => ({ code })) : [{ code: 'NL-0001' }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: l, code } = await params;
  const locale = l as AppLocale;
  const item = await product(code);
  if (!item) return {};
  const [t, b] = await Promise.all([
    getTranslations({ locale, namespace: 'meta' }),
    getTranslations({ locale, namespace: 'brand' }),
  ]);
  const name = localText(locale, item.nameAr, item.nameEn).text;
  const description = excerpt(
    localText(locale, item.descriptionAr ?? '', item.descriptionEn).text ||
      t('productFallback', { type: locale === 'ar' ? item.type.nameAr : item.type.nameEn }),
  );
  // The photo the page opens on: the first colour with a size in stock (as the picker does).
  const opening = item.variants.find((v) => v.sizes.some((s) => s.available)) ?? item.variants[0];
  const cover = opening?.imageKeys[0];
  const path = `/p/${item.code}`;
  return {
    title: `${name} · ${b('name')}`,
    description,
    alternates: alternates(path, undefined, locale),
    openGraph: openGraph(locale, {
      title: name,
      description,
      url: localePath(locale, path),
      image: cover ? mediaUrl(cover) : undefined,
    }),
  };
}

export default async function ProductPage({ params }: Props) {
  const { locale: l, code } = await params;
  const locale = l as AppLocale;
  setRequestLocale(locale);
  const item = await product(code);
  if (!item) notFound();
  const [look, shop, t, n, o] = await Promise.all([
    lookFor(item),
    shopInfo(),
    getTranslations({ locale, namespace: 'product' }),
    getTranslations({ locale, namespace: 'nav' }),
    getTranslations({ locale, namespace: 'product.occasions' }),
  ]);

  const path = `/p/${item.code}`;
  const name = localText(locale, item.nameAr, item.nameEn).text;
  const material = item.materialAr ? localText(locale, item.materialAr, item.materialEn) : null;
  const description = item.descriptionAr ? localText(locale, item.descriptionAr, item.descriptionEn) : null;
  const order = (size: string) => item.systemValues.indexOf(size);
  const variants: PickerVariant[] = item.variants.map((v) => ({
    id: v.id,
    name: localText(locale, v.nameAr, v.nameEn).text,
    arabicName: localText(locale, v.nameAr, v.nameEn).fallback,
    hex: v.hex,
    sizes: [...v.sizes].sort((a, b) => order(a.size) - order(b.size)),
    images: v.imageKeys.map(mediaUrl),
  }));

  const info = (
    <div className={p.info}>
      <nav aria-label={n('breadcrumb')} className={p.breadcrumb}>
        <a href={localePath(locale, '/')}>{n('home')}</a> /{' '}
        <a href={localePath(locale, '/collection')}>{n('collection')}</a> /{' '}
        <LocalText locale={locale} ar={item.nameAr} en={item.nameEn} />
      </nav>
      <h1 className={p.title}>
        <LocalText locale={locale} ar={item.nameAr} en={item.nameEn} />
      </h1>
      <div className={p.code}>
        {t('code', { code: item.code })}
        {material ? (
          <>
            {' · '}
            <LocalText locale={locale} ar={item.materialAr!} en={item.materialEn} />
          </>
        ) : null}
      </div>
      <Price price={item.price} locale={locale} className={p.price} />
      {item.occasions.length ? (
        <div className={p.fits}>{t('fits', { occasions: item.occasions.map((x) => o(x)).join(' · ') })}</div>
      ) : null}
    </div>
  );

  const details = description ? (
    <section aria-labelledby="details-title" className={p.details}>
      <h2 id="details-title" className={p.h2}>
        {t('details')}
      </h2>
      <p lang={description.fallback ? 'ar' : undefined} dir={description.fallback ? 'rtl' : undefined}>
        {description.text}
      </p>
    </section>
  ) : null;

  return (
    <>
      <Header
        locale={locale}
        variant="product"
        path={path}
        current="collection"
        action={
          <ShareButton
            title={name}
            label={n('share')}
            copied={t('shareCopied')}
            copyLabel={t('shareCopyLabel')}
            close={t('shareClose')}
          />
        }
      />
      <main className={p.page}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdScript(productJsonLd(item, locale, siteUrl())) }}
        />
        <div className={p.inner}>
          <ProductView
            locale={locale}
            code={item.code}
            name={name}
            isNew={item.isNew}
            variants={variants}
            whatsappNumber={shop.whatsappNumber}
            pageUrl={`${siteUrl()}${localePath(locale, path)}`}
            visitHref={localePath(locale, '/#visit')}
            info={info}
            details={details}
          />
          {look.length ? (
            <section aria-labelledby="look-title" className={p.look}>
              <h2 id="look-title" className={p.h2}>
                {t('completeLook')}
              </h2>
              <div className={p.lookGrid}>
                {look.map((card) => (
                  <ProductCard key={card.code} card={card} locale={locale} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </main>
      <Footer locale={locale} />
    </>
  );
}
