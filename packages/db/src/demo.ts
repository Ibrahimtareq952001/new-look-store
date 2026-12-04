/**
 * Demo products for local development and tests only. Never run against a public site.
 * Names, colours and sizes come from the frozen P2 mockups. 8 of the 10 are listed:
 * one is hidden, and one has no ready photo. One has a sold-out colour, one has no price,
 * and one has no English name yet.
 */
import type { Occasion } from '@newlook/core';
import { and, eq, inArray, like } from 'drizzle-orm';
import type { Db } from './client';
import { productImages, productTypes, products, variantSizes, variants } from './schema';

export type DemoVariant = {
  nameAr: string;
  nameEn: string | null;
  hex: string;
  sizes: readonly string[];
  soldOut?: readonly string[];
  images: number;
  /** False: the photos are still PENDING, so the colour does not show. */
  ready?: boolean;
};

export type DemoProduct = {
  nameAr: string;
  nameEn: string | null;
  type: string;
  occasions: readonly Occasion[];
  price: number | null;
  /** Days before now; smaller is newer. */
  ageDays: number;
  visible?: boolean;
  materialAr?: string;
  materialEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
  variants: readonly DemoVariant[];
};

/** Trousers come in even numbers: 34, 36, … */
const NUM = (from: number, to: number) =>
  Array.from({ length: (to - from) / 2 + 1 }, (_, i) => String(from + i * 2));
const LET = (from: string, to: string) => {
  const all = ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'];
  return all.slice(all.indexOf(from), all.indexOf(to) + 1);
};

/** Shirts come in every number. */
const SHIRT = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

export const DEMO: readonly DemoProduct[] = [
  {
    nameAr: 'قميص كلاسيك قطن',
    nameEn: 'Classic cotton shirt',
    type: 'shirt',
    occasions: ['WORK', 'WEDDINGS'],
    price: 950,
    ageDays: 1,
    materialAr: 'قطن ١٠٠٪',
    materialEn: '100% cotton',
    descriptionAr: 'قميص بقصّة كلاسيك وياقة مظبوطة، يمشي مع البدلة والبنطلون القماش، ومريح طول اليوم.',
    descriptionEn:
      'A classic cut with a crisp collar. It goes with a suit or tailored trousers, and stays comfortable all day.',
    variants: [
      {
        nameAr: 'أبيض',
        nameEn: 'White',
        hex: '#F4F2EC',
        sizes: SHIRT(38, 46),
        soldOut: ['39', '43'],
        images: 4,
      },
      {
        nameAr: 'سماوي',
        nameEn: 'Sky blue',
        hex: '#A9C8E2',
        sizes: SHIRT(38, 46),
        soldOut: ['42'],
        images: 2,
      },
      { nameAr: 'بيج', nameEn: 'Beige', hex: '#D9C9A8', sizes: SHIRT(38, 44), images: 2 },
    ],
  },
  {
    nameAr: 'بليزر كحلي',
    nameEn: 'Navy blazer',
    type: 'blazer',
    occasions: ['WEDDINGS', 'WORK'],
    price: 3200,
    ageDays: 3,
    materialAr: 'صوف',
    materialEn: 'Wool',
    variants: [{ nameAr: 'كحلي', nameEn: 'Navy', hex: '#1F2A44', sizes: LET('M', '3XL'), images: 3 }],
  },
  {
    nameAr: 'بنطلون قماش رمادي',
    nameEn: 'Grey tailored trousers',
    type: 'trousers',
    occasions: ['WORK', 'WEDDINGS'],
    price: 1100,
    ageDays: 5,
    variants: [{ nameAr: 'رمادي', nameEn: 'Grey', hex: '#8A8D91', sizes: NUM(34, 46), images: 2 }],
  },
  {
    nameAr: 'بلوفر تريكو نبيتي',
    nameEn: 'Burgundy knit sweater',
    type: 'sweater',
    occasions: ['WINTER', 'CASUAL'],
    price: null,
    ageDays: 2,
    variants: [{ nameAr: 'نبيتي', nameEn: 'Burgundy', hex: '#6B1E2E', sizes: LET('L', '3XL'), images: 2 }],
  },
  {
    nameAr: 'بليزر نبيتي',
    nameEn: 'Burgundy blazer',
    type: 'blazer',
    occasions: ['WEDDINGS'],
    price: 3400,
    ageDays: 8,
    materialAr: 'صوف',
    materialEn: 'Wool',
    variants: [
      {
        nameAr: 'نبيتي',
        nameEn: 'Burgundy',
        hex: '#6B1E2E',
        sizes: LET('M', '3XL'),
        soldOut: LET('M', '3XL'),
        images: 2,
      },
      { nameAr: 'كحلي', nameEn: 'Navy', hex: '#1F2A44', sizes: LET('M', '3XL'), images: 2 },
    ],
  },
  {
    nameAr: 'جاكيت جوخ',
    nameEn: 'Wool jacket',
    type: 'wool-jacket',
    occasions: ['WINTER'],
    price: 2800,
    ageDays: 6,
    variants: [{ nameAr: 'أسود', nameEn: 'Black', hex: '#1C1C1C', sizes: LET('M', '2XL'), images: 2 }],
  },
  {
    nameAr: 'بالطو جوخ طويل',
    nameEn: null,
    type: 'overcoat',
    occasions: ['WINTER'],
    price: 4500,
    ageDays: 7,
    descriptionAr: 'بالطو جوخ تقيل بطول الركبة، يدفّي في أبرد أيام الشتا.',
    variants: [
      {
        nameAr: 'رمادي فحمي',
        nameEn: null,
        hex: '#3A3A3C',
        sizes: LET('M', '4XL'),
        soldOut: ['4XL'],
        images: 2,
      },
    ],
  },
  {
    nameAr: 'بليزر رمادي فحمي',
    nameEn: 'Charcoal grey blazer',
    type: 'blazer',
    occasions: ['WEDDINGS', 'WORK'],
    price: 3000,
    ageDays: 4,
    variants: [
      { nameAr: 'رمادي فحمي', nameEn: 'Charcoal', hex: '#3A3A3C', sizes: LET('S', '2XL'), images: 2 },
    ],
  },
  {
    nameAr: 'جينز أزرق غامق',
    nameEn: 'Dark blue jeans',
    type: 'jeans',
    occasions: ['CASUAL'],
    price: 900,
    ageDays: 0,
    visible: false,
    variants: [{ nameAr: 'أزرق غامق', nameEn: 'Dark blue', hex: '#22324F', sizes: NUM(30, 40), images: 1 }],
  },
  {
    nameAr: 'تيشيرت قطن أبيض',
    nameEn: 'White cotton T-shirt',
    type: 'tshirt',
    occasions: ['CASUAL'],
    price: 450,
    ageDays: 0,
    variants: [
      { nameAr: 'أبيض', nameEn: 'White', hex: '#F4F2EC', sizes: LET('M', 'XL'), images: 1, ready: false },
    ],
  },
];

/** Plain listed products for paging tests: "بليزر تجريبي ١", … */
export function demoExtra(n: number): DemoProduct {
  return {
    nameAr: `بليزر تجريبي ${n}`,
    nameEn: `Demo blazer ${n}`,
    type: 'blazer',
    occasions: ['WORK'],
    price: 2000 + n,
    ageDays: 30 + n,
    variants: [{ nameAr: 'كحلي', nameEn: 'Navy', hex: '#1F2A44', sizes: LET('M', 'XL'), images: 1 }],
  };
}

export type DemoImage = { key: string; hex: string };

const DAY = 24 * 60 * 60 * 1000;

/**
 * Adds the demo products that are not there yet (matched by Arabic name), so running it
 * twice changes nothing. Images are marked READY under demo/{code}-{n}.svg; uploading
 * them is the caller's job (scripts/seed-demo.ts).
 */
export async function seedDemo(db: Db, extra = 0): Promise<{ imageKeys: string[]; images: DemoImage[] }> {
  const wanted = [...DEMO, ...Array.from({ length: extra }, (_, i) => demoExtra(i + 1))];
  const now = Date.now();

  await db.transaction(async (tx) => {
    const types = await tx.select().from(productTypes);
    const existing = await tx
      .selectDistinct({ nameAr: products.nameAr })
      .from(products)
      .innerJoin(variants, eq(variants.productId, products.id))
      .innerJoin(productImages, eq(productImages.variantId, variants.id))
      .where(like(productImages.originalKey, 'demo/%'));
    const have = new Set(existing.map((e) => e.nameAr));

    for (const d of wanted) {
      if (have.has(d.nameAr)) continue;
      const type = types.find((t) => t.key === d.type);
      if (!type) throw new Error(`Demo type ${d.type} is missing: run the seed first`);
      const all = d.variants.flatMap((v) => v.sizes);
      const created = new Date(now - d.ageDays * DAY);
      const [p] = await tx
        .insert(products)
        .values({
          nameAr: d.nameAr,
          nameEn: d.nameEn,
          descriptionAr: d.descriptionAr ?? null,
          descriptionEn: d.descriptionEn ?? null,
          materialAr: d.materialAr ?? null,
          materialEn: d.materialEn ?? null,
          typeId: type.id,
          occasions: [...d.occasions],
          price: d.price,
          isNew: d.ageDays <= 7,
          isVisible: d.visible ?? true,
          sizeSystemId: type.sizeSystemId,
          rangeFrom: all[0]!,
          rangeTo: all[all.length - 1]!,
          translationStatus: d.nameEn ? 'COMPLETE' : 'MISSING',
          createdAt: created,
          updatedAt: created,
        })
        .returning({ id: products.id, code: products.code });

      let n = 0;
      for (const [position, v] of d.variants.entries()) {
        const [variant] = await tx
          .insert(variants)
          .values({
            productId: p!.id,
            colorNameAr: v.nameAr,
            colorNameEn: v.nameEn,
            colorHex: v.hex,
            position,
          })
          .returning({ id: variants.id });
        await tx.insert(variantSizes).values(
          v.sizes.map((size) => ({
            variantId: variant!.id,
            size,
            available: !(v.soldOut ?? []).includes(size),
          })),
        );
        await tx.insert(productImages).values(
          Array.from({ length: v.images }, (_, i) => {
            n += 1;
            const key = `demo/${p!.code}-${n}.svg`;
            const ready = v.ready ?? true;
            return {
              variantId: variant!.id,
              originalKey: key,
              processedKey: ready ? key : null,
              position: i,
              status: ready ? ('READY' as const) : ('PENDING' as const),
            };
          }),
        );
      }
    }
  });

  const rows = await db
    .select({ key: productImages.originalKey, hex: variants.colorHex })
    .from(productImages)
    .innerJoin(variants, eq(variants.id, productImages.variantId))
    .where(and(like(productImages.originalKey, 'demo/%'), inArray(productImages.status, ['READY'])));
  return { imageKeys: rows.map((r) => r.key), images: rows };
}
