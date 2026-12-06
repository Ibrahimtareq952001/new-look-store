/**
 * Seeds the shop's real data (NLK-18). Safe to run any number of times:
 * rows that already exist are left alone, so edits made in the admin survive.
 */
import { sql } from 'drizzle-orm';
import { LETTERS, NUMBERS } from '@newlook/core';
import { sizeSystems, productTypes, shopSettings, users } from './schema';
import type { Db } from './client';

export type SeedEnv = {
  whatsappNumber: string;
  ownerUsername: string;
  ownerPassword: string;
  hashPassword: (plain: string) => Promise<string>;
};

const SYSTEMS = [
  { ...LETTERS, nameAr: 'حروف', nameEn: 'Letters' },
  { ...NUMBERS, nameAr: 'أرقام', nameEn: 'Numbers' },
] as const;

/** [key, Arabic, English, size system, default from, default to] */
const TYPES: ReadonlyArray<readonly [string, string, string, 'letters' | 'numbers', string, string]> = [
  ['shirt', 'قميص', 'Shirt', 'numbers', '36', '54'],
  ['trousers', 'بنطلون قماش', 'Tailored trousers', 'numbers', '30', '50'],
  ['jeans', 'جينز', 'Jeans', 'numbers', '30', '50'],
  ['gabardine', 'جبردين', 'Gabardine trousers', 'numbers', '30', '50'],
  ['blazer', 'بليزر', 'Blazer', 'letters', 'S', '4XL'],
  ['wool-jacket', 'جاكيت جوخ', 'Wool jacket', 'letters', 'S', '4XL'],
  ['leather-jacket', 'جاكيت جلد', 'Leather jacket', 'letters', 'S', '4XL'],
  ['overcoat', 'بالطو', 'Overcoat', 'letters', 'S', '4XL'],
  ['tshirt', 'تيشيرت', 'T-shirt', 'letters', 'S', '4XL'],
  ['sweater', 'بلوفر', 'Sweater', 'letters', 'S', '4XL'],
];

/** The shop on Google Maps (NLK-21), as Ibrahim sent it. It shows the map button in "زورنا". */
export const SHOP_MAPS_URL = 'https://maps.app.goo.gl/X6q1bvmFgfoCME1Q6';

export async function seed(db: Db, env: SeedEnv): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .insert(sizeSystems)
      .values(
        SYSTEMS.map((s) => ({
          key: s.key,
          nameAr: s.nameAr,
          nameEn: s.nameEn,
          kind: s.kind,
          values: [...s.values],
        })),
      )
      .onConflictDoNothing({ target: sizeSystems.key });

    const systems = await tx.select({ id: sizeSystems.id, key: sizeSystems.key }).from(sizeSystems);
    const systemId = (key: string) => {
      const s = systems.find((x) => x.key === key);
      if (!s) throw new Error(`size system ${key} missing`);
      return s.id;
    };

    await tx
      .insert(productTypes)
      .values(
        TYPES.map(([key, nameAr, nameEn, sys, defaultFrom, defaultTo]) => ({
          key,
          nameAr,
          nameEn,
          sizeSystemId: systemId(sys),
          defaultFrom,
          defaultTo,
        })),
      )
      .onConflictDoNothing({ target: productTypes.key });

    await tx
      .insert(shopSettings)
      .values({
        id: 1,
        whatsappNumber: env.whatsappNumber,
        addressAr: 'العجمي – الهانوفيل، شارع رضوان',
        addressEn: 'Radwan Street, Hanoville, Agami, Alexandria',
        openingHours: { daily: { open: '12:00', close: '24:00' } },
        mapsUrl: SHOP_MAPS_URL,
        timezone: 'Africa/Cairo',
        sitePublic: false,
      })
      // An existing row keeps everything set in the admin; only a missing maps link is filled in.
      .onConflictDoUpdate({
        target: shopSettings.id,
        set: { mapsUrl: sql`coalesce(${shopSettings.mapsUrl}, excluded.maps_url)` },
      });

    await tx
      .insert(users)
      .values({
        username: env.ownerUsername.trim().toLowerCase(),
        name: 'إبراهيم',
        passwordHash: await env.hashPassword(env.ownerPassword),
        role: 'OWNER',
      })
      .onConflictDoNothing({ target: users.username });
  });
}
