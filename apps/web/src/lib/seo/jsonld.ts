/** schema.org structured data for the home (the shop) and product pages. */
import type { ProductDetail, ShopInfo } from '@newlook/db/catalog';
import { mediaUrl } from '../site/media';
import type { Locale } from './alternates';

const BRAND: Record<Locale, string> = { ar: 'نيو لوك', en: 'New Look' };
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

const pageUrl = (siteUrl: string, locale: Locale, path: string) => {
  const base = siteUrl.replace(/\/+$/, '');
  const prefix = locale === 'en' ? '/en' : '';
  return path === '/' ? `${base}${prefix}/` : `${base}${prefix}${path}`;
};

/** The JSON for a <script type="application/ld+json">, with < escaped so text cannot end the script. */
export function jsonLdScript(obj: object): string {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

export function localBusinessJsonLd(shop: ShopInfo, locale: Locale, siteUrl: string) {
  const base = siteUrl.replace(/\/+$/, '');
  const { open, close } = shop.openingHours.daily;
  return {
    '@context': 'https://schema.org',
    '@type': 'ClothingStore',
    name: BRAND[locale],
    url: pageUrl(siteUrl, locale, '/'),
    logo: `${base}/brand/newlook-logo-light.svg`,
    image: `${base}/photos/og.jpg`,
    telephone: `+${shop.whatsappNumber.replace(/\D/g, '')}`,
    address: {
      '@type': 'PostalAddress',
      streetAddress: locale === 'en' ? shop.addressEn : shop.addressAr,
      addressLocality: locale === 'en' ? 'Alexandria' : 'الإسكندرية',
      addressCountry: 'EG',
    },
    // schema.org has no 24:00; the last minute of the day says the same thing.
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: DAYS,
        opens: open,
        closes: close === '24:00' ? '23:59' : close,
      },
    ],
    ...(shop.mapsUrl ? { hasMap: shop.mapsUrl } : {}),
  };
}

export function productJsonLd(p: ProductDetail, locale: Locale, siteUrl: string) {
  const name = locale === 'en' && p.nameEn ? p.nameEn : p.nameAr;
  const description = locale === 'en' && p.descriptionEn ? p.descriptionEn : p.descriptionAr;
  const url = pageUrl(siteUrl, locale, `/p/${p.code}`);
  const inStock = p.variants.some((v) => v.sizes.some((s) => s.available));
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    sku: p.code,
    url,
    image: [...new Set(p.variants.flatMap((v) => v.imageKeys))].map(mediaUrl),
    brand: { '@type': 'Brand', name: BRAND[locale] },
    ...(description ? { description } : {}),
    ...(p.price !== null
      ? {
          offers: {
            '@type': 'Offer',
            price: p.price,
            priceCurrency: 'EGP',
            availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
            url,
          },
        }
      : {}),
  };
}
