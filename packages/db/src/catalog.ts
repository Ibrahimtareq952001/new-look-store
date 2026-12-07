/**
 * The reads behind the public site (P4).
 *
 * Listed rule: a product shows when it is visible and some colour has at least one available
 * size AND at least one READY photo with a processed_key. A colour with no ready photo is left
 * out entirely. A colour with photos and no available size stays (the sold-out colour state).
 * The display key is displayKey below: the styled photo whenever there is one and not use_original, else processed_key.
 * A deleted colour (variants.deleted_at, P5) is never shown and never makes a product sellable.
 */
import {
  normalizeArabic,
  sizeSpan,
  type CatalogQuery,
  type OpeningHours,
  type Occasion,
  type SizeSystemDef,
} from '@newlook/core';
import { eq, sql, type SQL } from 'drizzle-orm';
import type { Db } from './client';
import { shopSettings } from './schema';

export type CardColor = { nameAr: string; nameEn: string | null; hex: string };

export type CatalogCard = {
  code: string;
  nameAr: string;
  nameEn: string | null;
  price: number | null;
  isNew: boolean;
  sizeSpan: string;
  colors: CardColor[];
  coverKey: string;
};

export type CatalogFacets = {
  types: { key: string; nameAr: string; nameEn: string; count: number }[];
  sizes: {
    systemKey: string;
    nameAr: string;
    nameEn: string;
    /** Every size of the system, in order (for the nearest size when a size has nothing). */
    allValues: string[];
    /** Sizes with pieces, in system order. */
    values: { size: string; count: number }[];
  }[];
  colors: CardColor[];
};

export type ProductTypeName = { key: string; nameAr: string; nameEn: string };

export type ProductDetail = {
  code: string;
  nameAr: string;
  nameEn: string | null;
  descriptionAr: string | null;
  descriptionEn: string | null;
  materialAr: string | null;
  materialEn: string | null;
  price: number | null;
  isNew: boolean;
  occasions: Occasion[];
  type: { key: string; nameAr: string; nameEn: string };
  systemValues: string[];
  variants: {
    id: string;
    nameAr: string;
    nameEn: string | null;
    hex: string;
    sizes: { size: string; available: boolean }[];
    imageKeys: string[];
  }[];
  updatedAt: Date;
};

export type ShopInfo = {
  whatsappNumber: string;
  addressAr: string;
  addressEn: string;
  mapsUrl: string | null;
  openingHours: OpeningHours;
  timezone: string;
};

// ── SQL pieces ──────────────────────────────────────────────────────────────

const textArray = (values: readonly string[]): SQL =>
  values.length
    ? sql`ARRAY[${sql.join(
        values.map((v) => sql`${v}`),
        sql`, `,
      )}]::text[]`
    : sql`'{}'::text[]`;

/** LIKE pattern for "contains", with % and _ taken literally (escape character "!"). */
const contains = (s: string) => `%${s.replace(/[!%_]/g, '!$&')}%`;

/**
 * The photo the site shows (the one rule, used by every query that picks an image key; core's
 * imageKeyOf has the same table): the styled one whenever there is one and the family did not keep
 * the original. styled_key only ever holds a READY result, so while a new styling runs, or after it
 * fails, the site keeps the previous styled copy (decision 2026-12-07, 35110ee).
 */
const displayKey = (i: SQL) =>
  sql`(CASE WHEN ${i}.styled_key IS NOT NULL AND NOT ${i}.use_original THEN ${i}.styled_key ELSE ${i}.processed_key END)`;

const readyImage = (v: SQL) =>
  sql`EXISTS (SELECT 1 FROM product_images i WHERE i.variant_id = ${v}.id AND i.deleted_at IS NULL AND i.status = 'READY' AND i.processed_key IS NOT NULL)`;

/** A colour the site can show: not deleted, with a ready photo. */
const shownVariant = (v: SQL) => sql`${v}.deleted_at IS NULL AND ${readyImage(v)}`;

const hexOf = (v: SQL) => sql`lower(ltrim(${v}.color_hex, '#'))`;

type VariantFilter = { sizes: readonly string[]; colors: readonly string[] };

/** A colour that can be bought now: a ready photo and an available size (of the chosen ones). */
function sellableVariant(v: SQL, f: VariantFilter): SQL {
  const size = f.sizes.length ? sql` AND s.size = ANY(${textArray(f.sizes)})` : sql``;
  const color = f.colors.length ? sql` AND ${hexOf(v)} = ANY(${textArray(f.colors)})` : sql``;
  return sql`${shownVariant(v)} AND EXISTS (SELECT 1 FROM variant_sizes s WHERE s.variant_id = ${v}.id AND s.available${size})${color}`;
}

const V = sql.raw('v');
const I = sql.raw('i');

/** The listed rule's colour part, for the admin's numbers too (packages/db/src/admin.ts). */
/** The product (alias p) has a colour the site can show: not deleted, with a ready photo. */
export const productShown = () =>
  sql`EXISTS (SELECT 1 FROM variants v WHERE v.product_id = p.id AND ${shownVariant(V)})`;

export const productSellable = (f: VariantFilter = { sizes: [], colors: [] }) =>
  sql`EXISTS (SELECT 1 FROM variants v WHERE v.product_id = p.id AND ${sellableVariant(V, f)})`;

/** Visible, plus the occasion and search filters (never faceted). */
function baseWhere(q: Pick<CatalogQuery, 'occasion' | 'q'>): SQL {
  const parts: SQL[] = [sql`p.is_visible`];
  if (q.occasion) parts.push(sql`${q.occasion}::occasion = ANY(p.occasions)`);
  if (q.q) {
    const ar = contains(normalizeArabic(q.q));
    const en = contains(q.q.toLowerCase());
    parts.push(sql`(
      nl_normalize(p.name_ar) LIKE ${ar} ESCAPE '!'
      OR lower(coalesce(p.name_en, '')) LIKE ${en} ESCAPE '!'
      OR lower(p.code) LIKE ${en} ESCAPE '!'
      OR nl_normalize(pt.name_ar) LIKE ${ar} ESCAPE '!'
      OR lower(pt.name_en) LIKE ${en} ESCAPE '!'
    )`);
  }
  return sql.join(parts, sql` AND `);
}

const typeIn = (types: readonly string[]) =>
  types.length ? sql`pt.key = ANY(${textArray(types)})` : sql`TRUE`;

const ORDER: Record<CatalogQuery['sort'], SQL> = {
  newest: sql`p.created_at DESC, p.code DESC`,
  'price-asc': sql`p.price ASC NULLS LAST, p.created_at DESC, p.code DESC`,
  'price-desc': sql`p.price DESC NULLS LAST, p.created_at DESC, p.code DESC`,
};

// ── Cards ───────────────────────────────────────────────────────────────────

type CardRow = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  price: number | null;
  isNew: boolean;
  systemKey: string;
  systemKind: 'letters' | 'numbers';
  systemValues: string[];
  total: number;
};

type CardVariantRow = {
  productId: string;
  nameAr: string;
  nameEn: string | null;
  hex: string;
  sizes: string[];
  cover: string;
};

async function cards(
  db: Db,
  o: { where: SQL; filter: VariantFilter; order: SQL; limit: number; offset: number },
): Promise<{ items: CatalogCard[]; total: number }> {
  const { rows } = await db.execute<CardRow>(sql`
    SELECT p.id, p.code, p.name_ar AS "nameAr", p.name_en AS "nameEn", p.price, p.is_new AS "isNew",
           ss.key AS "systemKey", ss.kind AS "systemKind", ss.values AS "systemValues",
           (count(*) OVER ())::int AS total
    FROM products p
    JOIN product_types pt ON pt.id = p.type_id
    JOIN size_systems ss ON ss.id = p.size_system_id
    WHERE ${o.where} AND ${productSellable(o.filter)}
    ORDER BY ${o.order}
    LIMIT ${o.limit} OFFSET ${o.offset}`);

  let total = rows[0]?.total ?? 0;
  if (rows.length === 0 && o.offset > 0) total = await countWhere(db, o.where, o.filter);
  if (rows.length === 0) return { items: [], total };

  const { rows: vs } = await db.execute<CardVariantRow>(sql`
    SELECT v.product_id AS "productId", v.color_name_ar AS "nameAr", v.color_name_en AS "nameEn",
           v.color_hex AS hex,
           ARRAY(SELECT s.size FROM variant_sizes s WHERE s.variant_id = v.id AND s.available) AS sizes,
           (SELECT ${displayKey(I)} FROM product_images i
             WHERE i.variant_id = v.id AND i.deleted_at IS NULL AND i.status = 'READY' AND i.processed_key IS NOT NULL
             ORDER BY i.position, i.created_at LIMIT 1) AS cover
    FROM variants v
    WHERE v.product_id = ANY(${textArray(rows.map((r) => r.id))}::uuid[]) AND ${shownVariant(V)}
    ORDER BY v.product_id, v.position, v.id`);

  const items = rows.map((r): CatalogCard => {
    const own = vs.filter((v) => v.productId === r.id);
    const system: SizeSystemDef = { key: r.systemKey, kind: r.systemKind, values: r.systemValues };
    const inStock = own.flatMap((v) => v.sizes).filter((s) => r.systemValues.includes(s));
    const wantedColor = (v: CardVariantRow) =>
      !o.filter.colors.length || o.filter.colors.includes(v.hex.replace(/^#/, '').toLowerCase());
    const coverVariant = own.find((v) => v.sizes.length > 0 && wantedColor(v)) ?? own[0];
    return {
      code: r.code,
      nameAr: r.nameAr,
      nameEn: r.nameEn,
      price: r.price,
      isNew: r.isNew,
      sizeSpan: sizeSpan(system, inStock),
      colors: own.map((v) => ({ nameAr: v.nameAr, nameEn: v.nameEn, hex: v.hex })),
      coverKey: coverVariant?.cover ?? '',
    };
  });
  return { items, total };
}

async function countWhere(db: Db, where: SQL, filter: VariantFilter) {
  const { rows } = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM products p JOIN product_types pt ON pt.id = p.type_id
    WHERE ${where} AND ${productSellable(filter)}`);
  return rows[0]?.n ?? 0;
}

// ── Facets ──────────────────────────────────────────────────────────────────

type FacetRow = {
  types: CatalogFacets['types'];
  sizes: {
    systemKey: string;
    nameAr: string;
    nameEn: string;
    values: string[];
    size: string;
    count: number;
  }[];
  colors: (CardColor & { count: number })[];
};

/** Each facet counts with every filter applied except its own. */
async function facets(db: Db, q: CatalogQuery): Promise<CatalogFacets> {
  const sizeIn = q.sizes.length ? sql`lvs.size = ANY(${textArray(q.sizes)})` : sql`TRUE`;
  const colorIn = q.colors.length ? sql`lvs.hex = ANY(${textArray(q.colors)})` : sql`TRUE`;
  const { rows } = await db.execute<FacetRow>(sql`
    WITH base AS (
      SELECT p.id, p.size_system_id, pt.key AS type_key, pt.name_ar AS type_ar, pt.name_en AS type_en
      FROM products p JOIN product_types pt ON pt.id = p.type_id
      WHERE ${baseWhere(q)}
    ),
    lvs AS (
      SELECT v.product_id, v.position, ${hexOf(V)} AS hex, v.color_hex, v.color_name_ar, v.color_name_en, s.size
      FROM variants v
      JOIN base b ON b.id = v.product_id
      JOIN variant_sizes s ON s.variant_id = v.id AND s.available
      WHERE ${shownVariant(V)}
    )
    SELECT
      (SELECT coalesce(json_agg(t ORDER BY t.count DESC, t.key), '[]'::json) FROM (
        SELECT b.type_key AS key, b.type_ar AS "nameAr", b.type_en AS "nameEn", count(DISTINCT b.id)::int AS count
        FROM base b JOIN lvs ON lvs.product_id = b.id
        WHERE ${sizeIn} AND ${colorIn}
        GROUP BY 1, 2, 3) t) AS types,
      (SELECT coalesce(json_agg(z), '[]'::json) FROM (
        SELECT ss.key AS "systemKey", ss.name_ar AS "nameAr", ss.name_en AS "nameEn", ss.values,
               lvs.size, count(DISTINCT b.id)::int AS count
        FROM base b JOIN lvs ON lvs.product_id = b.id JOIN size_systems ss ON ss.id = b.size_system_id
        WHERE ${q.types.length ? sql`b.type_key = ANY(${textArray(q.types)})` : sql`TRUE`} AND ${colorIn}
        GROUP BY 1, 2, 3, 4, 5) z) AS sizes,
      (SELECT coalesce(json_agg(c ORDER BY c.count DESC, c.hex), '[]'::json) FROM (
        SELECT (array_agg(lvs.color_hex ORDER BY lvs.position))[1] AS hex,
               (array_agg(lvs.color_name_ar ORDER BY lvs.position))[1] AS "nameAr",
               (array_agg(lvs.color_name_en ORDER BY lvs.position))[1] AS "nameEn",
               count(DISTINCT b.id)::int AS count
        FROM base b JOIN lvs ON lvs.product_id = b.id
        WHERE ${q.types.length ? sql`b.type_key = ANY(${textArray(q.types)})` : sql`TRUE`} AND ${sizeIn}
        GROUP BY lvs.hex) c) AS colors`);

  const row = rows[0]!;
  const systems = new Map<string, Omit<CatalogFacets['sizes'][number], 'allValues'> & { order: string[] }>();
  for (const s of row.sizes) {
    const sys = systems.get(s.systemKey) ?? {
      systemKey: s.systemKey,
      nameAr: s.nameAr,
      nameEn: s.nameEn,
      values: [],
      order: s.values,
    };
    sys.values.push({ size: s.size, count: s.count });
    systems.set(s.systemKey, sys);
  }
  return {
    types: row.types,
    sizes: [...systems.values()]
      .sort((a, b) => a.systemKey.localeCompare(b.systemKey))
      .map(({ order, ...sys }) => ({
        ...sys,
        allValues: order,
        values: sys.values
          .filter((v) => order.includes(v.size))
          .sort((a, b) => order.indexOf(a.size) - order.indexOf(b.size)),
      })),
    colors: row.colors.map(({ nameAr, nameEn, hex }) => ({ nameAr, nameEn, hex })),
  };
}

// ── Public reads ────────────────────────────────────────────────────────────

/** Cards on one catalog page. */
export const CATALOG_PAGE_SIZE = 24;

export async function listCatalog(
  db: Db,
  q: CatalogQuery,
  pageSize = CATALOG_PAGE_SIZE,
): Promise<{ items: CatalogCard[]; total: number; facets: CatalogFacets }> {
  const [page, facetCounts] = await Promise.all([
    cards(db, {
      where: sql`${baseWhere(q)} AND ${typeIn(q.types)}`,
      filter: q,
      order: ORDER[q.sort],
      limit: pageSize,
      offset: (q.page - 1) * pageSize,
    }),
    facets(db, q),
  ]);
  return { ...page, facets: facetCounts };
}

/** How many products the catalog query lists, without fetching them (for page-past-the-end). */
export function countCatalog(db: Db, q: CatalogQuery): Promise<number> {
  return countWhere(db, sql`${baseWhere(q)} AND ${typeIn(q.types)}`, q);
}

export async function newArrivals(db: Db, limit = 4): Promise<CatalogCard[]> {
  const { items } = await cards(db, {
    where: sql`p.is_visible`,
    filter: { sizes: [], colors: [] },
    order: ORDER.newest,
    limit,
    offset: 0,
  });
  return items;
}

type ProductRow = Omit<ProductDetail, 'variants' | 'type' | 'occasions'> & {
  id: string;
  occasions: string;
  typeKey: string;
  typeAr: string;
  typeEn: string;
};

type VariantRow = {
  id: string;
  nameAr: string;
  nameEn: string | null;
  hex: string;
  sizes: { size: string; available: boolean }[];
  imageKeys: string[];
};

/** Postgres sends enum arrays as "{WORK,WEDDINGS}". */
const enumArray = (s: string | string[]): string[] =>
  Array.isArray(s)
    ? s
    : s
        .replace(/^\{|\}$/g, '')
        .split(',')
        .filter(Boolean);

export async function getListedProduct(db: Db, code: string): Promise<ProductDetail | null> {
  const { rows } = await db.execute<ProductRow>(sql`
    SELECT p.id, p.code, p.name_ar AS "nameAr", p.name_en AS "nameEn",
           p.description_ar AS "descriptionAr", p.description_en AS "descriptionEn",
           p.material_ar AS "materialAr", p.material_en AS "materialEn",
           p.price, p.is_new AS "isNew", p.occasions::text AS occasions, p.updated_at AS "updatedAt",
           pt.key AS "typeKey", pt.name_ar AS "typeAr", pt.name_en AS "typeEn",
           ss.values AS "systemValues"
    FROM products p
    JOIN product_types pt ON pt.id = p.type_id
    JOIN size_systems ss ON ss.id = p.size_system_id
    WHERE p.code = ${code} AND p.is_visible AND ${productSellable({ sizes: [], colors: [] })}`);
  const p = rows[0];
  if (!p) return null;

  const { rows: vs } = await db.execute<VariantRow>(sql`
    SELECT v.id, v.color_name_ar AS "nameAr", v.color_name_en AS "nameEn", v.color_hex AS hex,
           coalesce((SELECT json_agg(json_build_object('size', s.size, 'available', s.available))
                     FROM variant_sizes s WHERE s.variant_id = v.id), '[]'::json) AS sizes,
           ARRAY(SELECT ${displayKey(I)} FROM product_images i
                  WHERE i.variant_id = v.id AND i.deleted_at IS NULL AND i.status = 'READY' AND i.processed_key IS NOT NULL
                  ORDER BY i.position, i.created_at) AS "imageKeys"
    FROM variants v
    WHERE v.product_id = ${p.id} AND ${shownVariant(V)}
    ORDER BY v.position, v.id`);

  const order = (size: string) => {
    const i = p.systemValues.indexOf(size);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return {
    code: p.code,
    nameAr: p.nameAr,
    nameEn: p.nameEn,
    descriptionAr: p.descriptionAr,
    descriptionEn: p.descriptionEn,
    materialAr: p.materialAr,
    materialEn: p.materialEn,
    price: p.price,
    isNew: p.isNew,
    occasions: enumArray(p.occasions) as Occasion[],
    type: { key: p.typeKey, nameAr: p.typeAr, nameEn: p.typeEn },
    systemValues: p.systemValues,
    variants: vs.map((v) => ({
      ...v,
      sizes: [...v.sizes].sort((a, b) => order(a.size) - order(b.size)),
    })),
    updatedAt: new Date(p.updatedAt),
  };
}

export async function completeTheLook(db: Db, p: ProductDetail, limit = 4): Promise<CatalogCard[]> {
  if (p.occasions.length === 0) return [];
  const { items } = await cards(db, {
    where: sql`p.is_visible
      AND p.occasions && ${textArray(p.occasions)}::occasion[]
      AND pt.key <> ${p.type.key}
      AND p.code <> ${p.code}`,
    filter: { sizes: [], colors: [] },
    order: ORDER.newest,
    limit,
    offset: 0,
  });
  return items;
}

export async function getShopInfo(db: Db): Promise<ShopInfo> {
  const [s] = await db
    .select({
      whatsappNumber: shopSettings.whatsappNumber,
      addressAr: shopSettings.addressAr,
      addressEn: shopSettings.addressEn,
      mapsUrl: shopSettings.mapsUrl,
      openingHours: shopSettings.openingHours,
      timezone: shopSettings.timezone,
    })
    .from(shopSettings)
    .where(eq(shopSettings.id, 1));
  if (!s) throw new Error('shop_settings is empty: run pnpm db:seed');
  return s;
}

export async function listedCodes(db: Db): Promise<{ code: string; updatedAt: Date }[]> {
  const { rows } = await db.execute<{ code: string; updatedAt: string | Date }>(sql`
    SELECT p.code, p.updated_at AS "updatedAt" FROM products p
    WHERE p.is_visible AND ${productSellable({ sizes: [], colors: [] })}
    ORDER BY p.code`);
  return rows.map((r) => ({ code: r.code, updatedAt: new Date(r.updatedAt) }));
}

/** All product types, for chip and empty-state labels. */
export async function productTypes(db: Db): Promise<ProductTypeName[]> {
  const { rows } = await db.execute<ProductTypeName>(sql`
    SELECT key, name_ar AS "nameAr", name_en AS "nameEn" FROM product_types ORDER BY key`);
  return rows;
}

/** True when this code's product page would show (the listed rule), for search by code. */
export async function isListedCode(db: Db, code: string): Promise<boolean> {
  const { rows } = await db.execute<{ ok: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM products p
      WHERE p.code = ${code} AND p.is_visible AND ${productSellable({ sizes: [], colors: [] })}
    ) AS ok`);
  return rows[0]?.ok === true;
}
