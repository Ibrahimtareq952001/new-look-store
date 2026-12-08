/**
 * Direct database access for the admin specs: each spec puts back what it changes in afterAll,
 * so a test that stops halfway does not leave the demo data changed for the next run.
 */
import { and, asc, eq, inArray, like, or } from 'drizzle-orm';
import {
  createDb,
  productImages,
  products,
  shopSettings,
  sizeSystems,
  users,
  variants,
  variantSizes,
  walkInLogs,
} from '@newlook/db';
import { E2E_EDITOR, E2E_USER } from './global-setup';

export async function withDb<T>(fn: (db: ReturnType<typeof createDb>['db']) => Promise<T>): Promise<T> {
  const { db, pool } = createDb();
  try {
    return await fn(db);
  } finally {
    await pool.end();
  }
}

/** Open these sizes again in a product's colour (by its Arabic name). */
export function openSizes(code: string, colourAr: string, sizes: string[]) {
  return withDb(async (db) => {
    const [v] = await db
      .select({ id: variants.id })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.code, code), eq(variants.colorNameAr, colourAr)));
    if (!v) throw new Error(`no colour ${colourAr} on ${code}`);
    await db
      .update(variantSizes)
      .set({ available: true })
      .where(and(eq(variantSizes.variantId, v.id), inArray(variantSizes.size, sizes)));
  });
}

/** Walk-ins by the e2e owner, at these times (the numbers screen counts them by period). */
export function logE2eWalkInsAt(times: Date[]) {
  return withDb(async (db) => {
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.username, E2E_USER.username));
    if (!u) throw new Error('no e2e owner');
    await db.insert(walkInLogs).values(times.map((createdAt) => ({ createdById: u.id, createdAt })));
  });
}

/** Remove the walk-ins the e2e accounts logged. */
export function deleteE2eWalkIns() {
  return withDb(async (db) => {
    const ids = await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.username, [E2E_USER.username, E2E_EDITOR.username]));
    if (ids.length)
      await db.delete(walkInLogs).where(
        inArray(
          walkInLogs.createdById,
          ids.map((u) => u.id),
        ),
      );
  });
}

/** The products and size systems the add/edit specs made: every name they type has "تجربة" in it. Only global-teardown.ts calls this. */
export function deleteE2eProducts() {
  return withDb(async (db) => {
    await db.delete(products).where(like(products.nameAr, '%تجربة%'));
    await db.delete(sizeSystems).where(like(sizeSystems.nameAr, '%تجربة%'));
  });
}

/** The stored originals of a product's colour (by its Arabic name), in photo order, deleted ones too. */
export function originalKeysOf(code: string, colourAr: string) {
  return withDb(async (db) => {
    const rows = await db
      .select({ key: productImages.originalKey })
      .from(productImages)
      .innerJoin(variants, eq(variants.id, productImages.variantId))
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(eq(products.code, code), eq(variants.colorNameAr, colourAr)))
      .orderBy(asc(productImages.position), asc(productImages.createdAt));
    return rows.map((r) => r.key);
  });
}

/**
 * The file names a photo can have on the site: its clean copy, and its styled copy once the worker
 * made one (P6). The photo is known by the file the admin shows, which is the one the site shows
 * (imageKeyOf): either of the two. Read it after the page (site or admin): a styled key appears at most once.
 */
export function siteNamesOf(file: string) {
  return withDb(async (db) => {
    const [row] = await db
      .select({ processedKey: productImages.processedKey, styledKey: productImages.styledKey })
      .from(productImages)
      .where(
        or(eq(productImages.processedKey, `products/${file}`), eq(productImages.styledKey, `styled/${file}`)),
      );
    if (!row) throw new Error(`no photo with the file ${file}`);
    return [row.processedKey, row.styledKey].flatMap((k) => (k ? [k.split('/').pop()!] : []));
  });
}

type ShopRow = typeof shopSettings.$inferSelect;

/** The shop settings as they are now, to put back after a spec that changes them. */
export function readShopSettings(): Promise<ShopRow> {
  return withDb(async (db) => (await db.select().from(shopSettings).where(eq(shopSettings.id, 1)))[0]!);
}

export function restoreShopSettings(row: ShopRow) {
  return withDb((db) => db.update(shopSettings).set(row).where(eq(shopSettings.id, 1)));
}

/**
 * Hold every read of product_images until release(). A render of a page that lists products then
 * waits in the database, so a spec can keep a render of the home page going across a save (NLK-116).
 */
export async function holdProductPhotos() {
  const { pool } = createDb();
  const client = await pool.connect();
  await client.query('BEGIN');
  await client.query('LOCK TABLE product_images IN ACCESS EXCLUSIVE MODE');
  let released = false;
  return {
    /** How many list queries (the home page's new arrivals, a collection page) wait on the hold. */
    async listsWaiting(): Promise<number> {
      const { rows } = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%count(*) OVER ()%'`,
      );
      return rows[0]!.n;
    },
    async release() {
      if (released) return;
      released = true;
      try {
        await client.query('ROLLBACK');
      } finally {
        client.release();
        await pool.end();
      }
    },
  };
}

/**
 * Keep a catalog read going after it has read the photos (NLK-119). Its card queries end; its
 * facet counts wait in the database. The styled photo's result writes neither table held here.
 *
 *   0. wait until no other query runs (the warming after a publish is done);
 *   1. hold variant_sizes: every list query waits (the card query already holds size_systems);
 *   2. keepFacets(): queue a hold of size_systems behind that card query, then let 1 go. The
 *      card queries end; the facets query, which reaches size_systems last, waits behind 2.
 *
 * `waiting` counts the queries of /collection's own catalog read: an occasion's has `p.occasions`.
 */
export async function holdCatalogAfterPhotos() {
  const { pool } = createDb();
  const until = async (ok: () => Promise<boolean>, what: string, ms = 10_000) => {
    for (const t0 = Date.now(); !(await ok());) {
      if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  let quietSince = Date.now();
  await until(
    async () => {
      const { rows } = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()`,
      );
      if (rows[0]!.n > 0) quietSince = Date.now();
      return Date.now() - quietSince >= 1_000;
    },
    'the database to be quiet',
    30_000,
  );
  const sizes = await pool.connect();
  const systems = await pool.connect();
  await sizes.query('BEGIN');
  await sizes.query('LOCK TABLE variant_sizes IN ACCESS EXCLUSIVE MODE');
  let sizesHeld = true;
  let released = false;
  const letSizesGo = async () => {
    if (!sizesHeld) return;
    sizesHeld = false;
    try {
      await sizes.query('ROLLBACK');
    } finally {
      sizes.release();
    }
  };
  /** How many queries whose text is like `like`, and not about an occasion, wait on a lock. */
  const waiting = async (like: string): Promise<number> => {
    const { rows } = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'
         AND query LIKE $1 AND query NOT LIKE '%p.occasions%'`,
      [like],
    );
    return rows[0]!.n;
  };
  return {
    waiting,
    /** Called once a catalog read's card and facets queries wait on variant_sizes. */
    async keepFacets() {
      await systems.query('BEGIN');
      const held = systems.query('LOCK TABLE size_systems IN ACCESS EXCLUSIVE MODE');
      await until(
        async () => (await waiting('LOCK TABLE size_systems%')) === 1,
        'the size_systems hold to queue',
      );
      await letSizesGo();
      await held;
      await until(async () => (await waiting('%WITH base AS%')) > 0, 'the facets query to wait');
    },
    async release() {
      if (released) return;
      released = true;
      try {
        await letSizesGo();
        await systems.query('ROLLBACK');
      } finally {
        systems.release();
        await pool.end();
      }
    },
  };
}

/** Accounts a spec made; their usernames start with this. Sessions go with them (cascade). */
export const E2E_NEW_USER_PREFIX = 'e2e-new-';
export function deleteE2eNewUsers() {
  return withDb((db) => db.delete(users).where(like(users.username, `${E2E_NEW_USER_PREFIX}%`)));
}
