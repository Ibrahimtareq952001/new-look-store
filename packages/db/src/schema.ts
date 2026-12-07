/**
 * New Look database schema (design doc §7, plus sessions and login attempts for auth).
 * Arabic fields are required; English fields are nullable until translated (§9 c).
 */
import type { AiJobSubject, OpeningHours } from '@newlook/core';
import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const sizeKind = pgEnum('size_kind', ['letters', 'numbers']);
export const occasion = pgEnum('occasion', ['WEDDINGS', 'WORK', 'CASUAL', 'WINTER']);
export const translationStatus = pgEnum('translation_status', ['COMPLETE', 'MISSING', 'STALE']);
export const imageStatus = pgEnum('image_status', ['PENDING', 'PROCESSING', 'READY', 'FAILED']);
export const role = pgEnum('role', ['OWNER', 'EDITOR']);
export const aiJobKind = pgEnum('ai_job_kind', ['SUGGEST', 'TRANSLATE']);
export const aiJobStatus = pgEnum('ai_job_status', ['QUEUED', 'RUNNING', 'DONE', 'FAILED']);
/**
 * Styling of a photo (P6). styled_key only ever holds a READY result, and the site shows it whenever
 * it is there and not use_original: a new styling leaves the previous copy on the site until its own
 * result is READY (decision 2026-12-07, 35110ee).
 */
export const styleStatus = pgEnum('style_status', ['NONE', 'PENDING', 'READY', 'FAILED', 'COLOR_CHANGED']);

/** Size systems are data, editable in the admin (letters S–4XL, numbers 30–54, …). */
export const sizeSystems = pgTable('size_systems', {
  id: id(),
  key: text('key').notNull().unique(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  kind: sizeKind('kind').notNull(),
  values: text('values').array().notNull(),
});

/** Shirt, blazer, …: each has a default size system and range, filled in when chosen. */
export const productTypes = pgTable('product_types', {
  id: id(),
  key: text('key').notNull().unique(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  sizeSystemId: uuid('size_system_id')
    .notNull()
    .references(() => sizeSystems.id),
  defaultFrom: text('default_from').notNull(),
  defaultTo: text('default_to').notNull(),
});

export const products = pgTable(
  'products',
  {
    id: id(),
    // NL-0001…: from product_code_seq via next_product_code() (see migration 0000).
    code: text('code')
      .notNull()
      .unique()
      .default(sql`next_product_code()`),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en'),
    /** Fingerprint of the Arabic the English was translated from; null = unknown (never stale). */
    nameEnFrom: text('name_en_from'),
    descriptionAr: text('description_ar'),
    descriptionEn: text('description_en'),
    descriptionEnFrom: text('description_en_from'),
    materialAr: text('material_ar'),
    materialEn: text('material_en'),
    materialEnFrom: text('material_en_from'),
    typeId: uuid('type_id')
      .notNull()
      .references(() => productTypes.id),
    occasions: occasion('occasions')
      .array()
      .notNull()
      .default(sql`'{}'`),
    /** Whole Egyptian pounds. Null shows "اسأل عن السعر". */
    price: integer('price'),
    isNew: boolean('is_new').notNull().default(true),
    isVisible: boolean('is_visible').notNull().default(true),
    sizeSystemId: uuid('size_system_id')
      .notNull()
      .references(() => sizeSystems.id),
    rangeFrom: text('range_from').notNull(),
    rangeTo: text('range_to').notNull(),
    translationStatus: translationStatus('translation_status').notNull().default('MISSING'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index('products_visible_new_idx').on(t.isVisible, t.createdAt)],
);

/** One colour of a product, with its ordered photos (first = cover). */
export const variants = pgTable(
  'variants',
  {
    id: id(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    colorNameAr: text('color_name_ar').notNull(),
    colorNameEn: text('color_name_en'),
    colorNameEnFrom: text('color_name_en_from'),
    colorHex: text('color_hex').notNull(),
    position: integer('position').notNull().default(0),
    /** "امسح اللون ده" is a soft delete: no read shows the colour, its photos and originals stay. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [index('variants_product_idx').on(t.productId)],
);

export const variantSizes = pgTable(
  'variant_sizes',
  {
    id: id(),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    size: text('size').notNull(),
    available: boolean('available').notNull().default(true),
    /** Reserved for stock tracking after launch; unused now. */
    quantity: integer('quantity'),
  },
  (t) => [uniqueIndex('variant_sizes_variant_size_uq').on(t.variantId, t.size)],
);

export const productImages = pgTable(
  'product_images',
  {
    id: id(),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    originalKey: text('original_key').notNull(),
    processedKey: text('processed_key'),
    position: integer('position').notNull().default(0),
    status: imageStatus('status').notNull().default('PENDING'),
    /** True when the family chose the original over the processed photo. */
    useOriginal: boolean('use_original').notNull().default(false),
    /** The latest READY styled copy; a later attempt replaces it only with its own READY copy. */
    styledKey: text('styled_key'),
    styleStatus: styleStatus('style_status').notNull().default('NONE'),
    /** Delta E 2000 between the processed and the styled photo. */
    colorDelta: real('color_delta'),
    /**
     * COLOR_CHANGED only: the styled copy the colour check rejected, in the private originals bucket
     * (`rejected/{id}.webp`), shown beside the original on StateBadImage. Never on the site (Task 9b).
     */
    rejectedKey: text('rejected_key'),
    /**
     * When styling went PENDING (queued); null otherwise. A waiting photo fails only when the queue has
     * not moved for 10 minutes since max(this, ai_queue_state.moved_at) (decision 2026-12-07).
     * Milliseconds, as a JS Date holds them: the sweep reads a row and fails it only if these two are
     * still what it read, so the stored value must survive the round trip (`now()` alone has
     * microseconds, which a Date drops, and then the row never matched: review C1, 0013).
     */
    stylePendingAt: timestamp('style_pending_at', { withTimezone: true, precision: 3 }),
    /** When the worker began styling it (right before the AI call); null while it waits. Fails 3 min after. */
    styleStartedAt: timestamp('style_started_at', { withTimezone: true, precision: 3 }),
    /**
     * The upload this photo came from, so a late style result finds it. No foreign key: a save
     * deletes the uploads row in the same transaction that inserts the image.
     */
    uploadId: uuid('upload_id'),
    createdAt: createdAt(),
    /** "×" on a photo: gone from the admin and the site; the row and its original stay (decision 2026-12-05). */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('product_images_upload_idx').on(t.uploadId),
    index('product_images_style_pending_idx').on(t.styleStatus, t.stylePendingAt),
    // A READY photo is shown from its styled copy, so it must have one (0010).
    check(
      'product_images_ready_needs_styled_key',
      sql`${t.styleStatus} <> 'READY' OR ${t.styledKey} IS NOT NULL`,
    ),
  ],
);

/** Photos uploaded in the admin that aren't attached to a colour yet (P7 cleans up old ones). */
export const uploads = pgTable(
  'uploads',
  {
    id: id(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    originalKey: text('original_key').notNull(),
    publicKey: text('public_key').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    styledKey: text('styled_key'),
    styleStatus: styleStatus('style_status').notNull().default('NONE'),
    colorDelta: real('color_delta'),
    /** COLOR_CHANGED only: the rejected styled copy, private (see product_images). */
    rejectedKey: text('rejected_key'),
    /** When styling went PENDING; null otherwise. Milliseconds (see product_images). */
    stylePendingAt: timestamp('style_pending_at', { withTimezone: true, precision: 3 }),
    /** When the worker began styling it; null while it waits. Milliseconds (see product_images). */
    styleStartedAt: timestamp('style_started_at', { withTimezone: true, precision: 3 }),
    createdAt: createdAt(),
  },
  (t) => [
    index('uploads_user_idx').on(t.userId),
    index('uploads_style_pending_idx').on(t.styleStatus, t.stylePendingAt),
    check('uploads_ready_needs_styled_key', sql`${t.styleStatus} <> 'READY' OR ${t.styledKey} IS NOT NULL`),
  ],
);

/** Single row (id = 1). */
export const shopSettings = pgTable('shop_settings', {
  id: integer('id').primaryKey().default(1),
  whatsappNumber: text('whatsapp_number').notNull(),
  addressAr: text('address_ar').notNull(),
  addressEn: text('address_en').notNull(),
  mapsUrl: text('maps_url'),
  openingHours: jsonb('opening_hours').$type<OpeningHours>().notNull(),
  timezone: text('timezone').notNull().default('Africa/Cairo'),
  sitePublic: boolean('site_public').notNull().default(false),
});

export type { OpeningHours };

export const users = pgTable('users', {
  id: id(),
  /** Login name, lowercase (e.g. tarek). The frozen login screen asks for a username, not an email. */
  username: text('username').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: role('role').notNull().default('EDITOR'),
  /** A closed account can't log in; login and sessions treat it like a missing user. */
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/** id = SHA-256 of the session token; the token itself is never stored. */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const loginAttempts = pgTable(
  'login_attempts',
  {
    id: id(),
    key: text('key').notNull(),
    succeeded: boolean('succeeded').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('login_attempts_key_time_idx').on(t.key, t.createdAt)],
);

/** "زبون جه من النت" button. */
export const walkInLogs = pgTable('walk_in_logs', {
  id: id(),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

/**
 * The answers of admin saves, by a key the phone makes for each save (final review, Important
 * #2). On a weak connection a save can arrive while its answer is lost; the phone sends it again
 * with the same key and gets the first answer, so nothing is made twice and photos used by the
 * first save don't make every retry fail.
 */
export const adminWrites = pgTable(
  'admin_writes',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    key: uuid('key').notNull(),
    result: jsonb('result').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

/** A slow AI call (suggest, translate) the phone starts and then polls. */
export const aiJobs = pgTable('ai_jobs', {
  id: id(),
  kind: aiJobKind('kind').notNull(),
  status: aiJobStatus('status').notNull().default('QUEUED'),
  subject: jsonb('subject').$type<AiJobSubject>().notNull(),
  result: jsonb('result'),
  error: text('error'),
  attempts: integer('attempts').notNull().default(0),
  /** When the worker started its last attempt (startJob); its running limit counts from here (2026-12-07). */
  startedAt: timestamp('started_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Single row (id = 1): when the worker last finished any AI item, DONE or FAILED, of any kind. A
 * waiting item fails only when the queue has not moved for 10 minutes (decision 2026-12-07, choice أ).
 * In Postgres, not Redis: the worker's sweep and the web's reads judge in the same place as the
 * items themselves, and a Redis restart does not forget it.
 */
export const aiQueueState = pgTable(
  'ai_queue_state',
  {
    id: integer('id').primaryKey().default(1),
    movedAt: timestamp('moved_at', { withTimezone: true }).notNull(),
  },
  (t) => [check('ai_queue_state_single_row', sql`${t.id} = 1`)],
);

export const auditLogs = pgTable('audit_logs', {
  id: id(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entityId: text('entity_id').notNull(),
  diff: jsonb('diff')
    .notNull()
    .default(sql`'{}'::jsonb`),
  createdAt: createdAt(),
});

// ── relations (for db.query.*.findMany({ with })) ──
export const productsRelations = relations(products, ({ one, many }) => ({
  type: one(productTypes, { fields: [products.typeId], references: [productTypes.id] }),
  sizeSystem: one(sizeSystems, { fields: [products.sizeSystemId], references: [sizeSystems.id] }),
  variants: many(variants),
}));
export const variantsRelations = relations(variants, ({ one, many }) => ({
  product: one(products, { fields: [variants.productId], references: [products.id] }),
  sizes: many(variantSizes),
  images: many(productImages),
}));
export const variantSizesRelations = relations(variantSizes, ({ one }) => ({
  variant: one(variants, { fields: [variantSizes.variantId], references: [variants.id] }),
}));
export const productImagesRelations = relations(productImages, ({ one }) => ({
  variant: one(variants, { fields: [productImages.variantId], references: [variants.id] }),
}));
export const productTypesRelations = relations(productTypes, ({ one }) => ({
  sizeSystem: one(sizeSystems, { fields: [productTypes.sizeSystemId], references: [sizeSystems.id] }),
}));
export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));
