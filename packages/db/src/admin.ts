/**
 * The admin's reads and writes (P5). Every write runs in one transaction and leaves one
 * audit_logs row, and only when it changes something. Roles are checked here too, so a
 * Server Action that forgets its own check still can't change the WhatsApp number.
 */
import { randomBytes } from 'node:crypto';
import { arabicFingerprint } from './fingerprint';
import {
  cleanSize,
  codeFromSearch,
  effectiveStyleStatus,
  expandRange,
  imageKeyOf,
  siteShowsStyled,
  isStale,
  nextSource,
  normalizeArabic,
  reconcileSizes,
  staleFieldsOf,
  translationStatusOf,
  type ArabicFingerprints,
  type Occasion,
  type ProductDraft,
  type SizeState,
  type SizeSystemDef,
  type StaleField,
  type StyleStatus,
  type AiQueueView,
} from '@newlook/core';
import { and, asc, eq, gt, gte, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { queueMovedAt, type WorkerView } from './ai';
import type { Db } from './client';
import { productSellable, productShown } from './catalog';
import {
  adminWrites,
  auditLogs,
  productImages,
  products,
  productTypes,
  sessions,
  shopSettings,
  sizeSystems,
  uploads,
  users,
  variants,
  variantSizes,
  walkInLogs,
  type OpeningHours,
} from './schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export type Actor = { id: string; role: 'OWNER' | 'EDITOR' };

/** Most photos per colour. */
export const MAX_PHOTOS = 8;
/** How long "تراجع" works after "زبون جه من النت". */
const WALK_IN_UNDO_MS = 10 * 60_000;

// ── errors ──────────────────────────────────────────────────────────────────

export class ForbiddenError extends Error {
  readonly needed = 'OWNER' as const;
  constructor() {
    super('needs role OWNER');
    this.name = 'ForbiddenError';
  }
}
export class NotFoundError extends Error {
  constructor(
    readonly what: string,
    readonly key: string,
  ) {
    super(`${what} ${key} not found`);
    this.name = 'NotFoundError';
  }
}
export class UploadNotFoundError extends Error {
  constructor() {
    super('an upload is missing or belongs to someone else');
    this.name = 'UploadNotFoundError';
  }
}
export class LastColourError extends Error {
  constructor() {
    super("a product's last colour can't be deleted");
    this.name = 'LastColourError';
  }
}
export class PhotoLimitError extends Error {
  constructor() {
    super(`a colour has at most ${MAX_PHOTOS} photos`);
    this.name = 'PhotoLimitError';
  }
}
export class OwnerAccountError extends Error {
  constructor() {
    super("the owner's account can't be closed");
    this.name = 'OwnerAccountError';
  }
}
/** Showing a product the site would not list: no colour with a ready photo, or no available size. */
export class NotSellableError extends Error {
  constructor(readonly reason: 'photo' | 'size') {
    super(`a product needs a ${reason} before it is shown`);
    this.name = 'NotSellableError';
  }
}
/** "الترجمة لسه صح" from a screen that no longer shows what the database holds: nothing is written. */
export class TranslationChangedError extends Error {
  constructor() {
    super('the translation changed since the screen was built');
    this.name = 'TranslationChangedError';
  }
}
export class UsernameTakenError extends Error {
  constructor(readonly username: string) {
    super(`username ${username} is taken`);
    this.name = 'UsernameTakenError';
  }
}

function requireOwner(actor: Actor): void {
  if (actor.role !== 'OWNER') throw new ForbiddenError();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (s: string) => UUID.test(s);

// ── audit ───────────────────────────────────────────────────────────────────

export type AuditAction =
  | 'product.create'
  | 'product.update'
  // "الترجمة لسه صح": the English stands for the Arabic as it is now (NLK-101).
  | 'translation.confirm'
  | 'size.set'
  | 'variant.add'
  | 'variant.delete'
  | 'image.add'
  | 'image.reorder'
  | 'image.delete'
  | 'image.original'
  | 'image.restyle'
  // A styling result, written by the worker (ai.ts, actor null).
  | 'image.styled'
  | 'walkin.log'
  | 'walkin.undo'
  | 'settings.update'
  | 'user.create'
  | 'user.password'
  | 'user.close'
  | 'sizesystem.create';

/** Changes to a product's colours, sizes and photos are filed under the product's code. */
async function audit(
  tx: Tx,
  actor: Actor,
  action: AuditAction,
  entity: 'product' | 'walk_in' | 'settings' | 'user' | 'size_system',
  entityId: string,
  diff: Record<string, unknown> = {},
): Promise<void> {
  await tx.insert(auditLogs).values({ userId: actor.id, action, entity, entityId, diff });
}

/** `{ field: [before, after] }` for the fields that change. */
function changes<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): Record<string, [unknown, unknown]> {
  const out: Record<string, [unknown, unknown]> = {};
  for (const [k, v] of Object.entries(after)) {
    if (v === undefined) continue;
    if (JSON.stringify(before[k]) !== JSON.stringify(v)) out[k] = [before[k], v];
  }
  return out;
}

/** The `*_from` records for a product write: each English text keeps or takes the Arabic it now stands on. */
function productSources(
  p: typeof products.$inferSelect,
  next: {
    nameAr: string;
    nameEn: string | null;
    descriptionAr: string | null;
    descriptionEn: string | null;
    materialAr: string | null;
    materialEn: string | null;
  },
) {
  return {
    nameEnFrom: nextSource(p.nameEn, p.nameEnFrom, next.nameEn, arabicFingerprint(next.nameAr)),
    descriptionEnFrom: nextSource(
      p.descriptionEn,
      p.descriptionEnFrom,
      next.descriptionEn,
      arabicFingerprint(next.descriptionAr),
    ),
    materialEnFrom: nextSource(
      p.materialEn,
      p.materialEnFrom,
      next.materialEn,
      arabicFingerprint(next.materialAr),
    ),
  };
}

// ── shared lookups ──────────────────────────────────────────────────────────

/** Postgres may send enum arrays as "{WORK,WEDDINGS}". */
const enumArray = (s: string | string[]): string[] =>
  Array.isArray(s)
    ? s
    : s
        .replace(/^\{|\}$/g, '')
        .split(',')
        .filter(Boolean);

const systemDef = (s: { key: string; kind: 'letters' | 'numbers'; values: string[] }): SizeSystemDef => ({
  key: s.key,
  kind: s.kind,
  values: s.values,
});

async function systemByKey(tx: Tx, key: string) {
  const [s] = await tx.select().from(sizeSystems).where(eq(sizeSystems.key, key));
  if (!s) throw new NotFoundError('size system', key);
  return s;
}

async function typeByKey(tx: Tx, key: string) {
  const [t] = await tx.select().from(productTypes).where(eq(productTypes.key, key));
  if (!t) throw new NotFoundError('product type', key);
  return t;
}

/** The product row, locked for this transaction, with its size system. */
async function productForUpdate(tx: Tx, code: string) {
  const [row] = await tx
    .select({ p: products, system: sizeSystems })
    .from(products)
    .innerJoin(sizeSystems, eq(sizeSystems.id, products.sizeSystemId))
    .where(eq(products.code, code))
    .for('update', { of: products });
  if (!row) throw new NotFoundError('product', code);
  return row;
}

/** A live colour with its product's code, the product row locked. */
async function variantForUpdate(tx: Tx, variantId: string) {
  if (!isUuid(variantId)) throw new NotFoundError('colour', variantId);
  const [row] = await tx
    .select({ variant: variants, code: products.code, productId: products.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(variants.id, variantId), isNull(variants.deletedAt)))
    .for('update', { of: products });
  if (!row) throw new NotFoundError('colour', variantId);
  return row;
}

/** The actor's own uploads, in the order given; they are consumed (deleted) here. */
async function takeUploads(tx: Tx, actor: Actor, ids: readonly string[]) {
  if (ids.length === 0) return [];
  if (new Set(ids).size !== ids.length || !ids.every(isUuid)) throw new UploadNotFoundError();
  const rows = await tx
    .delete(uploads)
    .where(and(inArray(uploads.id, [...ids]), eq(uploads.userId, actor.id)))
    .returning();
  if (rows.length !== ids.length) throw new UploadNotFoundError();
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)!);
}

async function insertImages(
  tx: Tx,
  variantId: string,
  ups: (Pick<typeof uploads.$inferSelect, 'id' | 'originalKey' | 'publicKey'> &
    Partial<
      Pick<
        typeof uploads.$inferSelect,
        'styledKey' | 'rejectedKey' | 'styleStatus' | 'colorDelta' | 'stylePendingAt' | 'styleStartedAt'
      >
    >)[],
  from: number,
) {
  if (ups.length === 0) return;
  await tx.insert(productImages).values(
    ups.map((u, i) => ({
      variantId,
      originalKey: u.originalKey,
      processedKey: u.publicKey,
      position: from + i,
      status: 'READY' as const,
      uploadId: u.id,
      styledKey: u.styledKey ?? null,
      rejectedKey: u.rejectedKey ?? null,
      styleStatus: u.styleStatus ?? ('NONE' as const),
      colorDelta: u.colorDelta ?? null,
      stylePendingAt: u.stylePendingAt ?? null,
      styleStartedAt: u.styleStartedAt ?? null,
    })),
  );
}

/** A product's texts and the `*_from` records beside them, as products holds them. */
type ProductTexts = Pick<
  typeof products.$inferSelect,
  | 'nameAr'
  | 'nameEn'
  | 'nameEnFrom'
  | 'descriptionAr'
  | 'descriptionEn'
  | 'descriptionEnFrom'
  | 'materialAr'
  | 'materialEn'
  | 'materialEnFrom'
>;
/** A colour's names and its record. */
type ColourTexts = { colorNameAr: string; colorNameEn: string | null; colorNameEnFrom: string | null };

/**
 * How the English stands against the Arabic now: the status, the product's stale fields and each
 * colour's (in the order given). The fingerprints are taken here, so no caller hashes anything.
 */
function freshness(p: ProductTexts, colours: readonly ColourTexts[]) {
  const now: ArabicFingerprints = {
    nameAr: arabicFingerprint(p.nameAr),
    descriptionAr: arabicFingerprint(p.descriptionAr),
    materialAr: arabicFingerprint(p.materialAr),
    colours: colours.map((c) => arabicFingerprint(c.colorNameAr)),
  };
  return {
    status: translationStatusOf(p, colours, now),
    staleFields: staleFieldsOf(p, now),
    staleColours: colours.map((c, i) => isStale(c.colorNameEn, c.colorNameEnFrom, now.colours[i]!)),
    now,
  };
}

/** The live colours' names and records, for freshness. */
const colourTexts = (tx: Tx, productId: string) =>
  tx
    .select({
      id: variants.id,
      colorNameAr: variants.colorNameAr,
      colorNameEn: variants.colorNameEn,
      colorNameEnFrom: variants.colorNameEnFrom,
    })
    .from(variants)
    .where(and(eq(variants.productId, productId), isNull(variants.deletedAt)))
    .orderBy(asc(variants.position), asc(variants.id));

/** Recompute the product's stored translation status from its texts and its live colours. */
async function refreshTranslation(tx: Tx, productId: string): Promise<void> {
  const [p] = await tx.select().from(products).where(eq(products.id, productId));
  const { status } = freshness(p!, await colourTexts(tx, productId));
  if (status !== p!.translationStatus) {
    await tx.update(products).set({ translationStatus: status }).where(eq(products.id, productId));
  }
}

// ── reads ───────────────────────────────────────────────────────────────────

/** The translation's state, read from the texts as they are now (never the stored column). */
export type TranslationStatus = 'COMPLETE' | 'MISSING' | 'STALE';

export type AdminProductRow = {
  code: string;
  nameAr: string;
  typeNameAr: string;
  isVisible: boolean;
  translationStatus: TranslationStatus;
  coverKey: string | null;
  variants: { id: string; nameAr: string; hex: string; sizes: SizeState[] }[];
};

/**
 * A photo on the edit screen. `publicKey` is the photo the site shows (imageKeyOf), and
 * `styleStatus` the one to show (effectiveStyleStatus: a PENDING past its limit is FAILED).
 * `rejectedKey` is the private styled copy the colour check rejected, for StateBadImage only: a
 * key in the originals bucket, served by /admin/api/photos/rejected, never a public URL (Task 9b).
 */
export type AdminImage = {
  id: string;
  publicKey: string | null;
  /** The clean copy ("الأصلية"), whatever the site shows: StateBadImage's original. */
  cleanKey: string | null;
  position: number;
  styleStatus: StyleStatus;
  useOriginal: boolean;
  colorDelta: number | null;
  rejectedKey: string | null;
};

/** As liveVariants reads a photo: the stored status and keys, before the two rules above. */
type ImageRow = {
  id: string;
  position: number;
  processedKey: string | null;
  styledKey: string | null;
  rejectedKey: string | null;
  styleStatus: StyleStatus;
  stylePendingAt: string | null;
  styleStartedAt: string | null;
  useOriginal: boolean;
  colorDelta: number | null;
};

const dateOf = (s: string | null) => (s ? new Date(s) : null);

function adminImage(i: ImageRow, now: Date, queue: AiQueueView): AdminImage {
  // The admin says what the site shows: a photo the site shows styled is READY here, whatever its
  // stored status (a failed or running restyle leaves the earlier styled copy up, NLK-114).
  const styleStatus: StyleStatus = siteShowsStyled(i)
    ? 'READY'
    : effectiveStyleStatus(
        {
          styleStatus: i.styleStatus,
          stylePendingAt: dateOf(i.stylePendingAt),
          styleStartedAt: dateOf(i.styleStartedAt),
        },
        now,
        queue,
      );
  return {
    id: i.id,
    position: i.position,
    publicKey: imageKeyOf(i),
    cleanKey: i.processedKey,
    styleStatus,
    useOriginal: i.useOriginal,
    colorDelta: i.colorDelta,
    rejectedKey: styleStatus === 'COLOR_CHANGED' && !i.useOriginal ? i.rejectedKey : null,
  };
}

export type AdminProduct = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  descriptionAr: string | null;
  descriptionEn: string | null;
  materialAr: string | null;
  materialEn: string | null;
  typeKey: string;
  typeNameAr: string;
  occasions: Occasion[];
  price: number | null;
  isNew: boolean;
  isVisible: boolean;
  translationStatus: TranslationStatus;
  /** The product's English fields older than their Arabic ("قديمة"). */
  staleFields: StaleField[];
  systemKey: string;
  systemValues: string[];
  rangeFrom: string;
  rangeTo: string;
  variants: {
    id: string;
    nameAr: string;
    nameEn: string | null;
    hex: string;
    sizes: SizeState[];
    images: AdminImage[];
    /** Its English name is older than its Arabic name ("قديمة"). */
    stale: boolean;
  }[];
};

/** LIKE pattern for "contains", with % and _ taken literally (escape character "!"). */
const contains = (s: string) => `%${s.replace(/[!%_]/g, '!$&')}%`;

const inSystemOrder = (values: readonly string[], sizes: SizeState[]) => {
  const at = (s: string) => {
    const i = values.indexOf(s);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return [...sizes].sort((a, b) => at(a.size) - at(b.size));
};

type VariantRow = {
  id: string;
  productId: string;
  nameAr: string;
  nameEn: string | null;
  nameEnFrom: string | null;
  hex: string;
  sizes: SizeState[];
  images: AdminImage[];
};

/**
 * Live colours of these products, in position order, with sizes and photos (one query). `view`: the
 * worker's heartbeat as the caller reads it (the web reads Redis), or how to read it, asked only when
 * a photo is PENDING; unknown counts as there, so only the time limits apply.
 */
async function liveVariants(
  db: Db,
  productIds: string[],
  view: WorkerView | (() => Promise<WorkerView>) = { alive: true },
): Promise<VariantRow[]> {
  if (productIds.length === 0) return [];
  const { rows } = await db.execute<Omit<VariantRow, 'images'> & { images: ImageRow[] }>(sql`
    SELECT v.id, v.product_id AS "productId", v.color_name_ar AS "nameAr", v.color_name_en AS "nameEn",
           v.color_name_en_from AS "nameEnFrom", v.color_hex AS hex,
           coalesce((SELECT json_agg(json_build_object('size', s.size, 'available', s.available))
                     FROM variant_sizes s WHERE s.variant_id = v.id), '[]'::json) AS sizes,
           coalesce((SELECT json_agg(json_build_object('id', i.id, 'position', i.position,
                                       'processedKey', i.processed_key, 'styledKey', i.styled_key,
                                       'rejectedKey', i.rejected_key,
                                       'styleStatus', i.style_status, 'stylePendingAt', i.style_pending_at,
                                       'styleStartedAt', i.style_started_at,
                                       'useOriginal', i.use_original, 'colorDelta', i.color_delta)
                                     ORDER BY i.position, i.created_at)
                     FROM product_images i WHERE i.variant_id = v.id AND i.deleted_at IS NULL), '[]'::json) AS images
    FROM variants v
    WHERE v.product_id = ANY(${`{${productIds.join(',')}}`}::uuid[]) AND v.deleted_at IS NULL
    ORDER BY v.product_id, v.position, v.id`);
  const now = new Date();
  const waiting = rows.some((v) => v.images.some((i) => i.styleStatus === 'PENDING'));
  const queue = waiting
    ? { alive: (typeof view === 'function' ? await view() : view).alive, movedAt: await queueMovedAt(db) }
    : { alive: true, movedAt: null }; // judges nothing: no photo is PENDING
  return rows.map((v) => ({ ...v, images: v.images.map((i) => adminImage(i, now, queue)) }));
}

const colourOf = (v: VariantRow): ColourTexts => ({
  colorNameAr: v.nameAr,
  colorNameEn: v.nameEn,
  colorNameEnFrom: v.nameEnFrom,
});

/** The products screen: newest first, searched by name or code. Two queries, whatever the count. */
export async function listAdminProducts(db: Db, q?: string): Promise<AdminProductRow[]> {
  const typed = q?.trim() ?? '';
  let where: SQL = sql`TRUE`;
  if (typed) {
    const code = codeFromSearch(typed);
    const name = sql`nl_normalize(p.name_ar) LIKE ${contains(normalizeArabic(typed))} ESCAPE '!'`;
    where = code ? sql`(${name} OR p.code = ${code})` : name;
  }
  const { rows } = await db.execute<
    Omit<ProductTexts, 'nameAr'> & {
      id: string;
      code: string;
      nameAr: string;
      typeNameAr: string;
      isVisible: boolean;
      systemValues: string[];
    }
  >(sql`
    SELECT p.id, p.code, p.name_ar AS "nameAr", pt.name_ar AS "typeNameAr", p.is_visible AS "isVisible",
           p.name_en AS "nameEn", p.name_en_from AS "nameEnFrom",
           p.description_ar AS "descriptionAr", p.description_en AS "descriptionEn",
           p.description_en_from AS "descriptionEnFrom",
           p.material_ar AS "materialAr", p.material_en AS "materialEn",
           p.material_en_from AS "materialEnFrom",
           ss.values AS "systemValues"
    FROM products p
    JOIN product_types pt ON pt.id = p.type_id
    JOIN size_systems ss ON ss.id = p.size_system_id
    WHERE ${where}
    ORDER BY p.created_at DESC, p.code DESC`);
  const vs = await liveVariants(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) => {
    const own = vs.filter((v) => v.productId === r.id);
    return {
      code: r.code,
      nameAr: r.nameAr,
      typeNameAr: r.typeNameAr,
      isVisible: r.isVisible,
      translationStatus: freshness(r, own.map(colourOf)).status,
      coverKey: own.flatMap((v) => v.images).find((i) => i.publicKey)?.publicKey ?? null,
      variants: own.map((v) => ({
        id: v.id,
        nameAr: v.nameAr,
        hex: v.hex,
        sizes: inSystemOrder(r.systemValues, v.sizes),
      })),
    };
  });
}

/**
 * Everything the edit page needs, or null for an unknown code. `view`: the worker's heartbeat as the
 * web read it, so a PENDING photo shows FAILED at once when the worker is down (decision 2026-12-07).
 */
export async function getAdminProduct(
  db: Db,
  code: string,
  view: WorkerView | (() => Promise<WorkerView>) = { alive: true },
): Promise<AdminProduct | null> {
  const [row] = await db
    .select({ p: products, typeKey: productTypes.key, typeNameAr: productTypes.nameAr, system: sizeSystems })
    .from(products)
    .innerJoin(productTypes, eq(productTypes.id, products.typeId))
    .innerJoin(sizeSystems, eq(sizeSystems.id, products.sizeSystemId))
    .where(eq(products.code, code));
  if (!row) return null;
  const { p, system } = row;
  const vs = await liveVariants(db, [p.id], view);
  const fresh = freshness(p, vs.map(colourOf));
  return {
    id: p.id,
    code: p.code,
    nameAr: p.nameAr,
    nameEn: p.nameEn,
    descriptionAr: p.descriptionAr,
    descriptionEn: p.descriptionEn,
    materialAr: p.materialAr,
    materialEn: p.materialEn,
    typeKey: row.typeKey,
    typeNameAr: row.typeNameAr,
    occasions: enumArray(p.occasions) as Occasion[],
    price: p.price,
    isNew: p.isNew,
    isVisible: p.isVisible,
    translationStatus: fresh.status,
    staleFields: fresh.staleFields,
    systemKey: system.key,
    systemValues: system.values,
    rangeFrom: p.rangeFrom,
    rangeTo: p.rangeTo,
    variants: vs.map((v, i) => ({
      id: v.id,
      nameAr: v.nameAr,
      nameEn: v.nameEn,
      hex: v.hex,
      sizes: inSystemOrder(system.values, v.sizes),
      images: v.images,
      stale: fresh.staleColours[i]!,
    })),
  };
}

// ── product writes ──────────────────────────────────────────────────────────

/** A new product with its first colour, sizes and photos. */
export async function createProduct(
  db: Db,
  actor: Actor,
  draft: ProductDraft,
  mode: 'publish' | 'hidden',
  key?: string,
): Promise<{ code: string }> {
  if (draft.uploadIds.length > MAX_PHOTOS) throw new PhotoLimitError();
  return db.transaction(async (tx) =>
    once(tx, actor, key, async () => {
      const type = await typeByKey(tx, draft.typeKey);
      const system = await systemByKey(tx, draft.systemKey);
      // The range comes from the stored system, not from what the form sent.
      const sizes = reconcileSizes(
        draft.sizes,
        expandRange(systemDef(system), draft.rangeFrom, draft.rangeTo),
      );
      const ups = await takeUploads(tx, actor, draft.uploadIds);
      const [p] = await tx
        .insert(products)
        .values({
          nameAr: draft.nameAr,
          nameEn: draft.nameEn,
          descriptionAr: draft.descriptionAr,
          descriptionEn: draft.descriptionEn,
          materialAr: draft.materialAr,
          materialEn: draft.materialEn,
          nameEnFrom: nextSource(null, null, draft.nameEn, arabicFingerprint(draft.nameAr)),
          descriptionEnFrom: nextSource(
            null,
            null,
            draft.descriptionEn,
            arabicFingerprint(draft.descriptionAr),
          ),
          materialEnFrom: nextSource(null, null, draft.materialEn, arabicFingerprint(draft.materialAr)),
          typeId: type.id,
          occasions: draft.occasions,
          price: draft.price,
          isNew: draft.isNew,
          isVisible: mode === 'publish',
          sizeSystemId: system.id,
          rangeFrom: draft.rangeFrom,
          rangeTo: draft.rangeTo,
          translationStatus: translationStatusOf(draft, [{ colorNameEn: draft.colour.nameEn }]),
        })
        .returning({ id: products.id, code: products.code });
      const [v] = await tx
        .insert(variants)
        .values({
          productId: p!.id,
          colorNameAr: draft.colour.nameAr,
          colorNameEn: draft.colour.nameEn,
          colorNameEnFrom: nextSource(
            null,
            null,
            draft.colour.nameEn,
            arabicFingerprint(draft.colour.nameAr),
          ),
          colorHex: draft.colour.hex,
          position: 0,
        })
        .returning({ id: variants.id });
      if (sizes.length) await tx.insert(variantSizes).values(sizes.map((s) => ({ variantId: v!.id, ...s })));
      await insertImages(tx, v!.id, ups, 0);
      await audit(tx, actor, 'product.create', 'product', p!.code, {
        mode,
        nameAr: draft.nameAr,
        variantId: v!.id,
        photos: ups.length,
      });
      return { code: p!.code };
    }),
  );
}

/**
 * Run a save once per key: a repeat of the same key by the same person gets the first answer.
 * Two copies arriving together wait for each other on the key's lock. No key: just run it.
 */
async function once<T>(tx: Tx, actor: Actor, key: string | undefined, run: () => Promise<T>): Promise<T> {
  if (key === undefined || !isUuid(key)) return run();
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${actor.id}:${key}`}, 0))`);
  const [hit] = await tx
    .select({ result: adminWrites.result })
    .from(adminWrites)
    .where(and(eq(adminWrites.userId, actor.id), eq(adminWrites.key, key)));
  if (hit) return hit.result as T;
  const result = await run();
  await tx.insert(adminWrites).values({ userId: actor.id, key, result });
  return result;
}

/** The edit form's fields: everything in a draft except the first colour, its photos and sizes. */
export type ProductEdits = Omit<ProductDraft, 'colour' | 'uploadIds' | 'sizes'> & {
  isVisible: boolean;
  /** The colours' English names, as typed in the same English section (optional). */
  colours?: Translation['colours'];
};

/**
 * Save the edit form. When the size system or range changes, every colour's sizes follow:
 * a size that stays keeps its state, a new one starts closed.
 */
export async function updateProduct(db: Db, actor: Actor, code: string, edits: ProductEdits): Promise<void> {
  await db.transaction(async (tx) => {
    const { p, system: before } = await productForUpdate(tx, code);
    const type = await typeByKey(tx, edits.typeKey);
    const system = before.key === edits.systemKey ? before : await systemByKey(tx, edits.systemKey);
    const wanted = expandRange(systemDef(system), edits.rangeFrom, edits.rangeTo);

    const next = {
      nameAr: edits.nameAr,
      nameEn: edits.nameEn,
      descriptionAr: edits.descriptionAr,
      descriptionEn: edits.descriptionEn,
      materialAr: edits.materialAr,
      materialEn: edits.materialEn,
      typeId: type.id,
      occasions: edits.occasions,
      price: edits.price,
      isNew: edits.isNew,
      isVisible: edits.isVisible,
      sizeSystemId: system.id,
      rangeFrom: edits.rangeFrom,
      rangeTo: edits.rangeTo,
    };
    const diff: Record<string, unknown> = changes({ ...p, occasions: enumArray(p.occasions) }, next);
    if (Object.keys(diff).length) {
      await tx
        .update(products)
        .set({ ...next, ...productSources(p, next) })
        .where(eq(products.id, p.id));
    }
    if (diff.sizeSystemId || diff.rangeFrom || diff.rangeTo) {
      const vs = await tx.select({ id: variants.id }).from(variants).where(eq(variants.productId, p.id));
      for (const v of vs) {
        const current = await tx
          .select({ size: variantSizes.size, available: variantSizes.available })
          .from(variantSizes)
          .where(eq(variantSizes.variantId, v.id));
        const keep = new Set(wanted);
        const dropped = current.filter((s) => !keep.has(s.size)).map((s) => s.size);
        if (dropped.length) {
          await tx
            .delete(variantSizes)
            .where(and(eq(variantSizes.variantId, v.id), inArray(variantSizes.size, dropped)));
        }
        const had = new Set(current.map((s) => s.size));
        const added = reconcileSizes(current, wanted).filter((s) => !had.has(s.size));
        if (added.length) await tx.insert(variantSizes).values(added.map((s) => ({ variantId: v.id, ...s })));
      }
    }
    await saveColourNames(tx, p.id, edits.colours ?? [], diff);
    if (Object.keys(diff).length === 0) return;
    if (!p.isVisible && edits.isVisible) await assertSellable(tx, p.id);
    await refreshTranslation(tx, p.id);
    await audit(tx, actor, 'product.update', 'product', code, diff);
  });
}

/**
 * Before a hidden product is shown: it needs what publishing needs (plan Choice 3), checked with
 * the site's own listed rule, so "ظاهر" never says yes to a product the site leaves out.
 */
async function assertSellable(tx: Tx, productId: string): Promise<void> {
  const [row] = (
    await tx.execute<{ shown: boolean; sellable: boolean }>(
      sql`SELECT ${productShown()} AS shown, ${productSellable()} AS sellable FROM products p WHERE p.id = ${productId}`,
    )
  ).rows;
  if (!row?.shown) throw new NotSellableError('photo');
  if (!row.sellable) throw new NotSellableError('size');
}

/** Show or hide a product, or mark it new. */
export async function setProductFlags(
  db: Db,
  actor: Actor,
  code: string,
  flags: { isVisible?: boolean; isNew?: boolean },
): Promise<void> {
  await db.transaction(async (tx) => {
    const { p } = await productForUpdate(tx, code);
    const diff = changes(p, flags);
    if (Object.keys(diff).length === 0) return;
    if (!p.isVisible && flags.isVisible) await assertSellable(tx, p.id);
    await tx.update(products).set(flags).where(eq(products.id, p.id));
    await audit(tx, actor, 'product.update', 'product', code, diff);
  });
}

/** Set a size open or closed. It sets the wanted state, never flips it; a repeat writes nothing. */
export async function setSizeAvailable(
  db: Db,
  actor: Actor,
  variantId: string,
  size: string,
  available: boolean,
): Promise<{ code: string }> {
  return db.transaction(async (tx) => {
    const { code } = await variantForUpdate(tx, variantId);
    const wanted = cleanSize(size);
    const [row] = await tx
      .select()
      .from(variantSizes)
      .where(and(eq(variantSizes.variantId, variantId), eq(variantSizes.size, wanted)));
    if (!row) throw new NotFoundError('size', `${variantId}/${wanted}`);
    if (row.available === available) return { code };
    await tx.update(variantSizes).set({ available }).where(eq(variantSizes.id, row.id));
    await audit(tx, actor, 'size.set', 'product', code, {
      variantId,
      size: wanted,
      available: [row.available, available],
    });
    return { code };
  });
}

/** A new colour: sizes from the product's range, `available` open, the rest closed. */
export async function addVariant(
  db: Db,
  actor: Actor,
  code: string,
  colour: { nameAr: string; nameEn: string | null; hex: string },
  uploadIds: string[],
  available: string[],
  key?: string,
): Promise<{ variantId: string }> {
  if (uploadIds.length > MAX_PHOTOS) throw new PhotoLimitError();
  return db.transaction(async (tx) =>
    once(tx, actor, key, async () => {
      const { p, system } = await productForUpdate(tx, code);
      const open = new Set(available.map(cleanSize));
      const sizes = expandRange(systemDef(system), p.rangeFrom, p.rangeTo).map((size) => ({
        size,
        available: open.has(size),
      }));
      const [{ next }] = (await tx
        .select({ next: sql<number>`coalesce(max(${variants.position}), -1)::int + 1` })
        .from(variants)
        .where(eq(variants.productId, p.id))) as [{ next: number }];
      const ups = await takeUploads(tx, actor, uploadIds);
      const [v] = await tx
        .insert(variants)
        .values({
          productId: p.id,
          colorNameAr: colour.nameAr,
          colorNameEn: colour.nameEn,
          colorNameEnFrom: nextSource(null, null, colour.nameEn, arabicFingerprint(colour.nameAr)),
          colorHex: colour.hex,
          position: next,
        })
        .returning({ id: variants.id });
      if (sizes.length) await tx.insert(variantSizes).values(sizes.map((s) => ({ variantId: v!.id, ...s })));
      await insertImages(tx, v!.id, ups, 0);
      await refreshTranslation(tx, p.id);
      await audit(tx, actor, 'variant.add', 'product', code, {
        variantId: v!.id,
        nameAr: colour.nameAr,
        photos: ups.length,
      });
      return { variantId: v!.id };
    }),
  );
}

/**
 * "امسح اللون ده": a soft delete. The colour leaves the site and the admin; its sizes, photo
 * rows and stored originals stay. The last colour of a product can't go.
 */
export async function deleteVariant(db: Db, actor: Actor, variantId: string): Promise<{ code: string }> {
  return db.transaction(async (tx) => {
    const { productId, code, variant } = await variantForUpdate(tx, variantId);
    const [{ live }] = (await tx
      .select({ live: sql<number>`count(*)::int` })
      .from(variants)
      .where(and(eq(variants.productId, productId), isNull(variants.deletedAt)))) as [{ live: number }];
    if (live <= 1) throw new LastColourError();
    await tx.update(variants).set({ deletedAt: new Date() }).where(eq(variants.id, variantId));
    await refreshTranslation(tx, productId);
    await audit(tx, actor, 'variant.delete', 'product', code, { variantId, nameAr: variant.colorNameAr });
    return { code };
  });
}

export type Translation = {
  nameEn: string;
  descriptionEn: string;
  materialEn: string;
  colours: { variantId: string; nameEn: string }[];
};

/**
 * "احفظ الترجمة": the English fields only (the product's and its colours'), nothing else.
 * An empty field is cleared. A colour that isn't this product's live colour is refused.
 */
/** Write the colours' English names that changed, and add each change to diff. */
async function saveColourNames(
  tx: Tx,
  productId: string,
  colours: Translation['colours'],
  diff: Record<string, unknown>,
): Promise<void> {
  for (const c of colours) {
    const [v] = isUuid(c.variantId)
      ? await tx
          .select()
          .from(variants)
          .where(
            and(eq(variants.id, c.variantId), eq(variants.productId, productId), isNull(variants.deletedAt)),
          )
      : [];
    if (!v) throw new NotFoundError('colour', c.variantId);
    const nameEn = c.nameEn.trim() === '' ? null : c.nameEn.trim();
    if (v.colorNameEn === nameEn) continue;
    await tx
      .update(variants)
      .set({
        colorNameEn: nameEn,
        colorNameEnFrom: nextSource(
          v.colorNameEn,
          v.colorNameEnFrom,
          nameEn,
          arabicFingerprint(v.colorNameAr),
        ),
      })
      .where(eq(variants.id, v.id));
    diff[`colour:${v.colorNameAr}`] = [v.colorNameEn, nameEn];
  }
}

export async function saveTranslation(db: Db, actor: Actor, code: string, t: Translation): Promise<void> {
  const text = (s: string) => (s.trim() === '' ? null : s.trim());
  await db.transaction(async (tx) => {
    const { p } = await productForUpdate(tx, code);
    const next = {
      nameEn: text(t.nameEn),
      descriptionEn: text(t.descriptionEn),
      materialEn: text(t.materialEn),
    };
    const diff: Record<string, unknown> = changes(p, next);
    if (Object.keys(diff).length) {
      await tx
        .update(products)
        .set({
          ...next,
          ...productSources(p, {
            ...next,
            nameAr: p.nameAr,
            descriptionAr: p.descriptionAr,
            materialAr: p.materialAr,
          }),
        })
        .where(eq(products.id, p.id));
    }
    await saveColourNames(tx, p.id, t.colours, diff);
    if (Object.keys(diff).length === 0) return;
    await refreshTranslation(tx, p.id);
    await audit(tx, actor, 'product.update', 'product', code, diff);
  });
}

/**
 * What a stale edit screen showed when "الترجمة لسه صح" was pressed: each stale field's English
 * and the saved Arabic the screen was built from, the colours' names included.
 */
export type ConfirmSeen = {
  fields: { field: StaleField; en: string; ar: string }[];
  colours: { variantId: string; en: string; ar: string }[];
};

/** The screen shows exactly the stale fields the database has now, with their English and Arabic. */
function screenMatches(
  p: ProductTexts,
  colours: readonly (ColourTexts & { id: string })[],
  fresh: ReturnType<typeof freshness>,
  seen: ConfirmSeen,
): boolean {
  const { staleFields, staleColours, now } = fresh;
  const arabicNow = { nameEn: now.nameAr, descriptionEn: now.descriptionAr, materialEn: now.materialAr };
  const same = (shown: { en: string; ar: string }[], en: string | null, arabic: string | null) =>
    shown.length === 1 && shown[0]!.en === (en ?? '') && arabicFingerprint(shown[0]!.ar) === arabic;
  const staleIds = colours.filter((_, i) => staleColours[i]);
  return (
    seen.fields.length === staleFields.length &&
    staleFields.every((field) =>
      same(
        seen.fields.filter((f) => f.field === field),
        p[field],
        arabicNow[field],
      ),
    ) &&
    seen.colours.length === staleIds.length &&
    colours.every(
      (c, i) =>
        !staleColours[i] ||
        same(
          seen.colours.filter((s) => s.variantId === c.id),
          c.colorNameEn,
          now.colours[i]!,
        ),
    )
  );
}

/**
 * "الترجمة لسه صح": the person read the English and it still says what the Arabic says now. Every
 * stale field, the colours' names included, records the Arabic as it is now; no text changes.
 * Only for what the screen showed (`seen`): when the stale fields, their English or their Arabic
 * differ from the database, it refuses (TranslationChangedError) and writes nothing. With nothing
 * stale it writes nothing. A repeat of the same key gets the first answer.
 */
export async function confirmTranslation(
  db: Db,
  actor: Actor,
  code: string,
  seen: ConfirmSeen,
  key?: string,
): Promise<{ code: string }> {
  return db.transaction(async (tx) =>
    once(tx, actor, key, async () => {
      const { p } = await productForUpdate(tx, code);
      const colours = await colourTexts(tx, p.id);
      const fresh = freshness(p, colours);
      if (!screenMatches(p, colours, fresh, seen)) throw new TranslationChangedError();
      const { staleFields, staleColours, now } = fresh;
      const confirmed: string[] = [];
      const record: Partial<Record<'nameEnFrom' | 'descriptionEnFrom' | 'materialEnFrom', string | null>> =
        {};
      const arabicOf = { nameEn: now.nameAr, descriptionEn: now.descriptionAr, materialEn: now.materialAr };
      for (const field of staleFields) {
        record[`${field}From`] = arabicOf[field];
        confirmed.push(field);
      }
      if (staleFields.length) await tx.update(products).set(record).where(eq(products.id, p.id));
      for (const [i, c] of colours.entries()) {
        if (!staleColours[i]) continue;
        await tx.update(variants).set({ colorNameEnFrom: now.colours[i]! }).where(eq(variants.id, c.id));
        confirmed.push(`colour:${c.colorNameAr}`);
      }
      if (confirmed.length === 0) return { code };
      await refreshTranslation(tx, p.id);
      await audit(tx, actor, 'translation.confirm', 'product', code, { confirmed });
      return { code };
    }),
  );
}

// ── photo writes ────────────────────────────────────────────────────────────

/** More photos for a colour, after the ones it has. */
export async function addImages(
  db: Db,
  actor: Actor,
  variantId: string,
  uploadIds: string[],
  key?: string,
): Promise<{ code: string }> {
  return db.transaction(async (tx) =>
    once(tx, actor, key, async () => {
      const { code } = await variantForUpdate(tx, variantId);
      const have = await tx
        .select({ position: productImages.position })
        .from(productImages)
        .where(and(eq(productImages.variantId, variantId), isNull(productImages.deletedAt)));
      if (have.length + uploadIds.length > MAX_PHOTOS) throw new PhotoLimitError();
      const ups = await takeUploads(tx, actor, uploadIds);
      if (ups.length === 0) return { code };
      const from = have.reduce((m, i) => Math.max(m, i.position + 1), 0);
      await insertImages(tx, variantId, ups, from);
      await audit(tx, actor, 'image.add', 'product', code, { variantId, photos: ups.length });
      return { code };
    }),
  );
}

/** A colour's photos in a new order; the first is the cover. `imageIds` must be all of them. */
export async function reorderImages(
  db: Db,
  actor: Actor,
  variantId: string,
  imageIds: string[],
): Promise<{ code: string }> {
  return db.transaction(async (tx) => {
    const { code } = await variantForUpdate(tx, variantId);
    const have = await tx
      .select({ id: productImages.id, position: productImages.position })
      .from(productImages)
      .where(and(eq(productImages.variantId, variantId), isNull(productImages.deletedAt)))
      .orderBy(asc(productImages.position), asc(productImages.createdAt));
    const ids = new Set(have.map((i) => i.id));
    if (
      imageIds.length !== have.length ||
      new Set(imageIds).size !== have.length ||
      !imageIds.every((id) => ids.has(id))
    ) {
      throw new NotFoundError('photo order', variantId);
    }
    if (imageIds.every((id, i) => have[i]!.id === id && have[i]!.position === i)) return { code };
    for (const [position, id] of imageIds.entries()) {
      await tx.update(productImages).set({ position }).where(eq(productImages.id, id));
    }
    await audit(tx, actor, 'image.reorder', 'product', code, { variantId, order: imageIds });
    return { code };
  });
}

/** "×": a soft delete, like a colour's. The photo leaves the admin and the site; its row and original stay. */
export async function deleteImage(db: Db, actor: Actor, imageId: string): Promise<{ code: string }> {
  if (!isUuid(imageId)) throw new NotFoundError('photo', imageId);
  return db.transaction(async (tx) => {
    const [img] = await tx
      .select()
      .from(productImages)
      .where(and(eq(productImages.id, imageId), isNull(productImages.deletedAt)));
    if (!img) throw new NotFoundError('photo', imageId);
    const { code } = await variantForUpdate(tx, img.variantId);
    await tx.update(productImages).set({ deletedAt: new Date() }).where(eq(productImages.id, imageId));
    await audit(tx, actor, 'image.delete', 'product', code, {
      variantId: img.variantId,
      imageId,
      originalKey: img.originalKey,
    });
    return { code };
  });
}

/** A live photo with its product's code, the product row locked; NotFoundError otherwise. */
async function imageForUpdate(tx: Tx, imageId: string) {
  if (!isUuid(imageId)) throw new NotFoundError('photo', imageId);
  const [img] = await tx
    .select()
    .from(productImages)
    .where(and(eq(productImages.id, imageId), isNull(productImages.deletedAt)));
  if (!img) throw new NotFoundError('photo', imageId);
  const { code } = await variantForUpdate(tx, img.variantId);
  return { img, code };
}

/**
 * "استخدم الأصلية" (StateBadImage, P6): with `true` the site keeps this photo's clean copy, even if
 * a styled one lands later (imageKeyOf), and the rejected copy is let go: the screen that showed it
 * is done (Task 9b; the object stays in storage). The caller refreshes the site with the code.
 */
export async function setUseOriginal(
  db: Db,
  actor: Actor,
  imageId: string,
  value: boolean,
): Promise<{ code: string }> {
  return db.transaction(async (tx) => {
    const { img, code } = await imageForUpdate(tx, imageId);
    if (img.useOriginal === value) return { code };
    await tx
      .update(productImages)
      .set(value ? { useOriginal: true, rejectedKey: null } : { useOriginal: false })
      .where(eq(productImages.id, imageId));
    await audit(tx, actor, 'image.original', 'product', code, {
      variantId: img.variantId,
      imageId,
      useOriginal: value,
    });
    return { code };
  });
}

/**
 * The code of the product whose photo the site shows styled (siteShowsStyled), else null (also for
 * an unknown or deleted photo, which retryStyle reports). A read, so the worker check can come after it.
 */
export async function styledOnSite(db: Db, imageId: string): Promise<string | null> {
  if (!isUuid(imageId)) return null;
  const [row] = await db
    .select({
      code: products.code,
      styledKey: productImages.styledKey,
      useOriginal: productImages.useOriginal,
    })
    .from(productImages)
    .innerJoin(variants, eq(variants.id, productImages.variantId))
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(productImages.id, imageId), isNull(productImages.deletedAt)));
  return row && siteShowsStyled(row) ? row.code : null;
}

/**
 * "جرّب المعالجة تاني", and "جرّب تاني" on a photo whose styling failed (P6): the photo is PENDING
 * again, with its clock started as setStyleResult starts it, so the worker's next result lands and
 * a dead worker still ends as FAILED. What the site shows does not change here (decision 2026-12-07,
 * 35110ee): a styled copy stays until the new result is READY (setStyleResult replaces it only then).
 * A kept original stays too: asking for the cleaned photo again lets go of the kept original and of
 * the styled copy the family turned down, so the site goes on showing the clean copy.
 * A photo whose site copy is the styled one (siteShowsStyled) is left as it is: `restyled: false`.
 * The caller checks the worker's heartbeat first and queues STYLE for `{ imageId }` after this (lib/admin/ai.ts).
 */
export async function retryStyle(
  db: Db,
  actor: Actor,
  imageId: string,
): Promise<{ code: string; restyled: boolean }> {
  return db.transaction(async (tx) => {
    const { img, code } = await imageForUpdate(tx, imageId);
    // The site shows the styled copy: nothing to redo, so no write, no audit (NLK-114).
    if (siteShowsStyled(img)) return { code, restyled: false };
    await tx
      .update(productImages)
      .set({
        styleStatus: 'PENDING',
        rejectedKey: null,
        colorDelta: null,
        stylePendingAt: sql`now()`,
        styleStartedAt: null,
        ...(img.useOriginal ? { useOriginal: false, styledKey: null } : {}),
      })
      .where(eq(productImages.id, imageId));
    await audit(tx, actor, 'image.restyle', 'product', code, {
      variantId: img.variantId,
      imageId,
      from: img.styleStatus,
    });
    return { code, restyled: true };
  });
}

// ── walk-ins ────────────────────────────────────────────────────────────────

/** "زبون جه من النت". */
export async function logWalkIn(db: Db, actor: Actor): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(walkInLogs)
      .values({ createdById: actor.id })
      .returning({ id: walkInLogs.id });
    await audit(tx, actor, 'walkin.log', 'walk_in', row!.id);
    return { id: row!.id };
  });
}

/** "تراجع": only the actor's own visit, within 10 minutes. False when there is nothing to undo. */
export async function undoWalkIn(db: Db, actor: Actor, id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  return db.transaction(async (tx) => {
    const gone = await tx
      .delete(walkInLogs)
      .where(
        and(
          eq(walkInLogs.id, id),
          eq(walkInLogs.createdById, actor.id),
          gt(walkInLogs.createdAt, sql`now() - ${`${WALK_IN_UNDO_MS} milliseconds`}::interval`),
        ),
      )
      .returning({ id: walkInLogs.id });
    if (gone.length === 0) return false;
    await audit(tx, actor, 'walkin.undo', 'walk_in', id);
    return true;
  });
}

export async function countWalkIns(db: Db, since: Date | null): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(walkInLogs)
    .where(since ? gte(walkInLogs.createdAt, since) : undefined);
  return row?.n ?? 0;
}

// ── settings ────────────────────────────────────────────────────────────────

export type ShopSettings = {
  whatsappNumber: string;
  addressAr: string;
  addressEn: string;
  mapsUrl: string | null;
  openingHours: OpeningHours;
  timezone: string;
  sitePublic: boolean;
};

export type SettingsPatch = Partial<
  Pick<ShopSettings, 'whatsappNumber' | 'addressAr' | 'addressEn' | 'mapsUrl' | 'openingHours'>
>;

export async function getSettings(db: Db): Promise<ShopSettings> {
  const [s] = await db.select().from(shopSettings).where(eq(shopSettings.id, 1));
  if (!s) throw new Error('shop_settings is empty: run pnpm db:seed');
  return s;
}

/** Save shop data. The WhatsApp number is the owner's alone: a wrong one breaks every order. */
export async function updateSettings(db: Db, actor: Actor, patch: SettingsPatch): Promise<void> {
  if (patch.whatsappNumber !== undefined) requireOwner(actor);
  await db.transaction(async (tx) => {
    const [s] = await tx.select().from(shopSettings).where(eq(shopSettings.id, 1)).for('update');
    if (!s) throw new Error('shop_settings is empty: run pnpm db:seed');
    const diff = changes(s, patch);
    if (Object.keys(diff).length === 0) return;
    await tx.update(shopSettings).set(patch).where(eq(shopSettings.id, 1));
    await audit(tx, actor, 'settings.update', 'settings', '1', diff);
  });
}

// ── accounts ────────────────────────────────────────────────────────────────

export type AdminUser = { id: string; username: string; name: string; role: 'OWNER' | 'EDITOR' };

/** Open accounts, the owner first. */
export async function listUsers(db: Db): Promise<AdminUser[]> {
  return db
    .select({ id: users.id, username: users.username, name: users.name, role: users.role })
    .from(users)
    .where(isNull(users.closedAt))
    .orderBy(sql`${users.role} = 'OWNER' DESC`, asc(users.createdAt), asc(users.username));
}

/** A new account that adds and edits (owner only). */
export async function createUser(
  db: Db,
  actor: Actor,
  input: { name: string; username: string; passwordHash: string },
): Promise<{ id: string }> {
  requireOwner(actor);
  return db.transaction(async (tx) => {
    const [taken] = await tx.select({ id: users.id }).from(users).where(eq(users.username, input.username));
    if (taken) throw new UsernameTakenError(input.username);
    const [u] = await tx
      .insert(users)
      .values({
        name: input.name,
        username: input.username,
        passwordHash: input.passwordHash,
        role: 'EDITOR',
      })
      .returning({ id: users.id });
    await audit(tx, actor, 'user.create', 'user', u!.id, {
      username: input.username,
      name: input.name,
      role: 'EDITOR',
    });
    return { id: u!.id };
  });
}

/**
 * A new password (owner only). Every session of that account ends, except `keepSessionId`
 * (the sessions.id of the owner's own phone, when the owner changes their own password).
 */
export async function setPassword(
  db: Db,
  actor: Actor,
  userId: string,
  passwordHash: string,
  keepSessionId?: string,
): Promise<void> {
  requireOwner(actor);
  if (!isUuid(userId)) throw new NotFoundError('user', userId);
  await db.transaction(async (tx) => {
    const done = await tx
      .update(users)
      .set({ passwordHash })
      .where(and(eq(users.id, userId), isNull(users.closedAt)))
      .returning({ id: users.id });
    if (done.length === 0) throw new NotFoundError('user', userId);
    await tx
      .delete(sessions)
      .where(and(eq(sessions.userId, userId), keepSessionId ? ne(sessions.id, keepSessionId) : undefined));
    await audit(tx, actor, 'user.password', 'user', userId);
  });
}

/** Close an account (owner only): it can't log in, and its sessions end now. */
export async function closeUser(db: Db, actor: Actor, userId: string): Promise<void> {
  requireOwner(actor);
  if (!isUuid(userId)) throw new NotFoundError('user', userId);
  await db.transaction(async (tx) => {
    const [u] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
    if (!u) throw new NotFoundError('user', userId);
    if (u.role === 'OWNER') throw new OwnerAccountError();
    if (u.closedAt) return;
    await tx.update(users).set({ closedAt: new Date() }).where(eq(users.id, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await audit(tx, actor, 'user.close', 'user', userId, { username: u.username });
  });
}

// ── size systems ────────────────────────────────────────────────────────────

export type AdminSizeSystem = {
  key: string;
  nameAr: string;
  kind: 'letters' | 'numbers';
  values: string[];
  inUse: boolean;
};

export type AdminProductType = {
  key: string;
  nameAr: string;
  systemKey: string;
  defaultFrom: string;
  defaultTo: string;
};

/** The "النوع" choices, in Arabic order, with the system and range choosing one fills in. */
export async function listProductTypes(db: Db): Promise<AdminProductType[]> {
  const { rows } = await db.execute<AdminProductType>(sql`
    SELECT pt.key, pt.name_ar AS "nameAr", ss.key AS "systemKey",
           pt.default_from AS "defaultFrom", pt.default_to AS "defaultTo"
    FROM product_types pt JOIN size_systems ss ON ss.id = pt.size_system_id`);
  return rows.sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'));
}

/** The shop's systems first (letters, numbers), then the ones added in the admin. */
export async function listSizeSystems(db: Db): Promise<AdminSizeSystem[]> {
  const { rows } = await db.execute<AdminSizeSystem>(sql`
    SELECT ss.key, ss.name_ar AS "nameAr", ss.kind, ss.values,
           EXISTS (SELECT 1 FROM products p WHERE p.size_system_id = ss.id) AS "inUse"
    FROM size_systems ss
    ORDER BY ss.key IN ('letters', 'numbers') DESC, ss.key`);
  return rows;
}

/** A latin slug of the name ("custom" when it has none) plus a random suffix, so names may repeat. */
function systemKey(nameAr: string): string {
  const slug = nameAr
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return `${slug || 'custom'}-${randomBytes(3).toString('hex')}`;
}

/** "نظام جديد": values as parsed by parseSizeList (@newlook/core). */
export async function createSizeSystem(
  db: Db,
  actor: Actor,
  input: { nameAr: string; values: string[] },
): Promise<{ key: string }> {
  const nameAr = input.nameAr.trim();
  if (nameAr === '' || input.values.length === 0 || new Set(input.values).size !== input.values.length) {
    throw new Error('a size system needs a name and distinct values');
  }
  const kind = input.values.every((v) => /^\d+$/.test(v)) ? 'numbers' : 'letters';
  return db.transaction(async (tx) => {
    const key = systemKey(nameAr);
    await tx.insert(sizeSystems).values({ key, nameAr, nameEn: nameAr, kind, values: input.values });
    await audit(tx, actor, 'sizesystem.create', 'size_system', key, { nameAr, values: input.values });
    return { key };
  });
}

// ── numbers ─────────────────────────────────────────────────────────────────

/** Products the site lists now (the P4 listed rule), optionally only those added since a date. */
export async function countListedProducts(db: Db, since: Date | null): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM products p
    WHERE p.is_visible AND ${productSellable()}${since ? sql` AND p.created_at >= ${since.toISOString()}` : sql``}`);
  return rows[0]?.n ?? 0;
}
