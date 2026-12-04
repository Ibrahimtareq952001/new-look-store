import { describe, expect, it } from 'vitest';
import type { ProductDetail, ShopInfo } from '@newlook/db/catalog';
import { alternates } from './alternates';
import { jsonLdScript, localBusinessJsonLd, productJsonLd } from './jsonld';

const shop: ShopInfo = {
  whatsappNumber: '201000000000',
  addressAr: 'العجمي – الهانوفيل، شارع رضوان',
  addressEn: 'Radwan Street, Hanoville, Agami, Alexandria',
  mapsUrl: null,
  openingHours: { daily: { open: '12:00', close: '24:00' } },
  timezone: 'Africa/Cairo',
};

const shirt: ProductDetail = {
  code: 'NL-0001',
  nameAr: 'قميص كلاسيك قطن',
  nameEn: 'Classic cotton shirt',
  descriptionAr: 'قميص بقصّة كلاسيك.',
  descriptionEn: null,
  materialAr: null,
  materialEn: null,
  price: 950,
  isNew: true,
  occasions: ['WORK'],
  type: { key: 'shirt', nameAr: 'قميص', nameEn: 'Shirt' },
  systemValues: ['40', '42'],
  variants: [
    {
      id: 'v1',
      nameAr: 'أبيض',
      nameEn: 'White',
      hex: '#FFFFFF',
      sizes: [
        { size: '40', available: false },
        { size: '42', available: true },
      ],
      imageKeys: ['demo/a.svg', 'demo/b.svg'],
    },
  ],
  updatedAt: new Date('2026-12-01T00:00:00Z'),
};

describe('local business', () => {
  const ld = localBusinessJsonLd(shop, 'ar', 'https://newlook.example');
  it('is a clothing store with the WhatsApp number as an international phone', () => {
    expect(ld['@type']).toBe('ClothingStore');
    expect(ld.telephone).toBe('+201000000000');
    expect(ld.url).toBe('https://newlook.example/');
  });
  it('turns "open until 24:00" into a closing time schema.org accepts', () => {
    expect(ld.openingHoursSpecification).toEqual([
      expect.objectContaining({
        opens: '12:00',
        closes: '23:59',
        dayOfWeek: expect.arrayContaining(['Friday']),
      }),
    ]);
  });
  it('uses the address from the settings, in the page language', () => {
    expect(localBusinessJsonLd(shop, 'en', 'https://newlook.example').address).toMatchObject({
      streetAddress: 'Radwan Street, Hanoville, Agami, Alexandria',
      addressCountry: 'EG',
    });
  });
});

describe('product', () => {
  it('has an offer in EGP, in stock when any size is', () => {
    const ld = productJsonLd(shirt, 'ar', 'https://newlook.example');
    expect(ld).toMatchObject({ '@type': 'Product', name: 'قميص كلاسيك قطن', sku: 'NL-0001' });
    expect(ld.offers).toMatchObject({
      price: 950,
      priceCurrency: 'EGP',
      availability: 'https://schema.org/InStock',
      url: 'https://newlook.example/p/NL-0001',
    });
    expect(ld.image).toHaveLength(2);
  });
  it('has no offer when there is no price', () => {
    expect(productJsonLd({ ...shirt, price: null }, 'en', 'https://newlook.example')).not.toHaveProperty(
      'offers',
    );
  });
});

it('escapes < so the JSON cannot close its script tag', () => {
  expect(jsonLdScript({ name: '</script><b>' })).not.toContain('</script>');
});

describe('structured data URLs match the canonical exactly', () => {
  const site = 'https://newlook.example';
  for (const locale of ['ar', 'en'] as const) {
    it(`home, ${locale}`, () => {
      expect(localBusinessJsonLd(shop, locale, site).url).toBe(alternates('/', site, locale).canonical);
    });
    it(`product, ${locale}`, () => {
      expect(productJsonLd(shirt, locale, site).url).toBe(alternates('/p/NL-0001', site, locale).canonical);
    });
  }
});
