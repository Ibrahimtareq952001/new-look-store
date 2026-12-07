/**
 * `pnpm clean:test-data [-- --yes]`: a one-off cleanup of what the old e2e left in the shop's dev
 * data before it got its own stores (NLK-96, Choice 11 a). It takes only what the e2e made:
 * the test accounts and their rows, the "تجربة" products, and the objects no remaining row uses.
 *
 * A dry run by default: it prints the plan as JSON and changes nothing. `--yes` deletes exactly
 * that plan: the rows in one transaction (rolled back if anything differs from the plan), then
 * the objects. Runs only on `newlook` or a test database. Prints database and bucket names,
 * never a connection string.
 */
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { DeleteObjectsCommand, type S3Client } from '@aws-sdk/client-s3';
import {
  adminWrites,
  aiJobs,
  auditLogs,
  createDb,
  loginAttempts,
  productImages,
  products,
  sessions,
  uploads,
  users,
  variantSizes,
  variants,
  walkInLogs,
  type Db,
} from '@newlook/db';
import { E2E_DATABASE, parseUrl, refuseUnlessDevDatabase } from '@newlook/db/guard';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { and, asc, eq, inArray, isNull, like, or, sql } from 'drizzle-orm';
import { listBucket, parseDbUrl } from './backup';

// ── what counts as test data (Choice 11 a) ──

/** The e2e's accounts: `e2e-owner`, `e2e-editor` and the `e2e-new-*` it creates. */
const TEST_USERNAMES = ['e2e-owner', 'e2e-editor'] as const;
const NEW_USER_PREFIX = 'e2e-new-';
/** The e2e names every product it makes with this word ("بليزر تجريبي" of the demo is not it). */
const TRIAL_WORD = 'تجربة';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Q = Db | Tx;

const isTestUser = () =>
  or(inArray(users.username, [...TEST_USERNAMES]), like(users.username, `${NEW_USER_PREFIX}%`));
const testUserIds = (q: Q) => q.select({ id: users.id }).from(users).where(isTestUser());

const isTrialProduct = () => sql`strpos(${products.nameAr}, ${TRIAL_WORD}) > 0`;
const trialProductIds = (q: Q) => q.select({ id: products.id }).from(products).where(isTrialProduct());
const trialVariantIds = (q: Q) =>
  q
    .select({ id: variants.id })
    .from(variants)
    .where(inArray(variants.productId, trialProductIds(q)));

/** Login attempts are keyed `${username}|${ip}` (apps/web/src/lib/auth/login.ts). */
const isTestLogin = () => {
  const username = sql`split_part(${loginAttempts.key}, '|', 1)`;
  return sql`(strpos(${loginAttempts.key}, '|') > 0 and (${username} in (${sql.join(
    TEST_USERNAMES.map((u) => sql`${u}`),
    sql`, `,
  )}) or starts_with(${username}, ${NEW_USER_PREFIX})))`;
};

/**
 * The test users' audit rows, and the worker's `image.styled` rows (no user) whose product is
 * gone or goes in this cleanup: no product that stays has that code or id.
 */
const isTestAudit = (q: Q) =>
  or(
    inArray(auditLogs.userId, testUserIds(q)),
    and(
      isNull(auditLogs.userId),
      eq(auditLogs.action, 'image.styled'),
      sql`not exists (select 1 from ${products} p
        where (p.id::text = ${auditLogs.entityId} or p.code = ${auditLogs.entityId})
          and strpos(p.name_ar, ${TRIAL_WORD}) = 0)`,
    ),
  );

// ── the plan ──

export interface CleanupBuckets {
  originals: string;
  public: string;
  /** Only objects under this prefix: the tests' own keys in the shared test buckets. */
  prefix?: string;
}

export interface CleanupPlan {
  /** Rows per table, including what cascades (variants, sizes, images, sessions, admin_writes). */
  rows: Record<string, number>;
  /** Objects per bucket that no remaining row references. */
  objects: Record<string, { count: number; bytes: number; mb: number }>;
  /** A few usernames, product codes and object keys. Never a URL, never a password. */
  examples: string[];
  /** Exactly what runCleanup deletes. */
  delete: {
    uploads: string[];
    aiJobs: string[];
    auditLogs: string[];
    walkInLogs: string[];
    loginAttempts: string[];
    products: string[];
    users: string[];
    /** Bucket name -> keys. */
    objects: Record<string, string[]>;
  };
}

const idsOf = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

/** Every key a remaining row uses, skipping the uploads and products about to go. */
async function referencedKeys(
  q: Q,
  without: { uploads: readonly string[]; products: readonly string[] } = { uploads: [], products: [] },
): Promise<Set<string>> {
  const goneUploads = new Set(without.uploads);
  const goneProducts = new Set(without.products);
  const keys = new Set<string>();
  const add = (...ks: (string | null)[]) => {
    for (const key of ks) if (key) keys.add(key);
  };
  const ups = await q
    .select({
      id: uploads.id,
      o: uploads.originalKey,
      p: uploads.publicKey,
      s: uploads.styledKey,
      r: uploads.rejectedKey,
    })
    .from(uploads);
  for (const u of ups) if (!goneUploads.has(u.id)) add(u.o, u.p, u.s, u.r);
  const imgs = await q
    .select({
      productId: variants.productId,
      o: productImages.originalKey,
      p: productImages.processedKey,
      s: productImages.styledKey,
      r: productImages.rejectedKey,
    })
    .from(productImages)
    .innerJoin(variants, eq(variants.id, productImages.variantId));
  for (const i of imgs) if (!goneProducts.has(i.productId)) add(i.o, i.p, i.s, i.r);
  return keys;
}

const mb = (bytes: number) => Math.round((bytes / 1024 ** 2) * 10) / 10;

export async function planCleanup(db: Db, s3: S3Client, buckets: CleanupBuckets): Promise<CleanupPlan> {
  const testUsers = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(isTestUser())
    .orderBy(asc(users.username));
  const trial = await db
    .select({ id: products.id, code: products.code, nameAr: products.nameAr })
    .from(products)
    .where(isTrialProduct())
    .orderBy(asc(products.code));

  const del: CleanupPlan['delete'] = {
    uploads: idsOf(
      await db
        .select({ id: uploads.id })
        .from(uploads)
        .where(inArray(uploads.userId, testUserIds(db))),
    ),
    aiJobs: idsOf(
      await db
        .select({ id: aiJobs.id })
        .from(aiJobs)
        .where(inArray(aiJobs.createdBy, testUserIds(db))),
    ),
    auditLogs: idsOf(await db.select({ id: auditLogs.id }).from(auditLogs).where(isTestAudit(db))),
    walkInLogs: idsOf(
      await db
        .select({ id: walkInLogs.id })
        .from(walkInLogs)
        .where(inArray(walkInLogs.createdById, testUserIds(db))),
    ),
    loginAttempts: idsOf(await db.select({ id: loginAttempts.id }).from(loginAttempts).where(isTestLogin())),
    products: trial.map((p) => p.id).sort(),
    users: testUsers.map((u) => u.id).sort(),
    objects: {},
  };

  const rows: Record<string, number> = {
    uploads: del.uploads.length,
    ai_jobs: del.aiJobs.length,
    audit_logs: del.auditLogs.length,
    walk_in_logs: del.walkInLogs.length,
    login_attempts: del.loginAttempts.length,
    products: del.products.length,
    variants: await db.$count(variants, inArray(variants.productId, trialProductIds(db))),
    variant_sizes: await db.$count(variantSizes, inArray(variantSizes.variantId, trialVariantIds(db))),
    product_images: await db.$count(productImages, inArray(productImages.variantId, trialVariantIds(db))),
    users: del.users.length,
    sessions: await db.$count(sessions, inArray(sessions.userId, testUserIds(db))),
    admin_writes: await db.$count(adminWrites, inArray(adminWrites.userId, testUserIds(db))),
  };

  // Listed after the rows: an object uploaded since is unreferenced only if its row never came.
  const used = await referencedKeys(db, { uploads: del.uploads, products: del.products });
  const objects: CleanupPlan['objects'] = {};
  const objectExamples: string[] = [];
  for (const bucket of [buckets.originals, buckets.public]) {
    const orphans = (await listBucket(s3, bucket, buckets.prefix)).filter((o) => !used.has(o.key));
    orphans.sort((a, b) => a.key.localeCompare(b.key));
    del.objects[bucket] = orphans.map((o) => o.key);
    const bytes = orphans.reduce((n, o) => n + o.size, 0);
    objects[bucket] = { count: orphans.length, bytes, mb: mb(bytes) };
    objectExamples.push(...orphans.slice(0, 3).map((o) => `object ${bucket}: ${o.key}`));
  }

  const examples = [
    ...testUsers.slice(0, 5).map((u) => `user ${u.username}`),
    ...trial.slice(0, 3).map((p) => `product ${p.code} ${p.nameAr}`),
    ...objectExamples,
  ];
  return { rows, objects, examples, delete: del };
}

// ── the run ──

export class CleanupMismatchError extends Error {
  constructor(detail: string) {
    super(
      `cleanup stopped, nothing was deleted: ${detail}. Make a new plan (the dry run) and check it again.`,
    );
    this.name = 'CleanupMismatchError';
  }
}

async function deleteObjects(s3: S3Client, bucket: string, keys: readonly string[]): Promise<number> {
  for (let i = 0; i < keys.length; i += 1000) {
    const batch = keys.slice(i, i + 1000);
    const res = await s3.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
      }),
    );
    const failed = res.Errors ?? [];
    if (failed.length > 0) {
      const e = failed[0]!;
      throw new Error(
        `could not delete ${failed.length} objects in ${bucket} (first: ${e.Key}: ${e.Code}); run it again, deleting is safe to repeat`,
      );
    }
  }
  return keys.length;
}

/**
 * Deletes exactly the plan. The rows go in one transaction, in an order that keeps every row on
 * its criteria (uploads, AI jobs, audit rows and walk-ins lose their user_id once the user goes):
 * if any table's rows differ from the plan, or a planned object is still used by a row that
 * stays, it rolls back and throws. Then the objects, in batches; deleting them again is harmless.
 */
export async function runCleanup(
  db: Db,
  s3: S3Client,
  plan: CleanupPlan,
): Promise<{ rows: Record<string, number>; objects: Record<string, number> }> {
  const rows = await db.transaction(async (tx) => {
    const done: Record<string, number> = {};
    const same = (table: string, got: { id: string }[], planned: readonly string[]) => {
      done[table] = got.length;
      if (got.length !== planned.length)
        throw new CleanupMismatchError(
          `${table} has ${got.length} rows to delete, the plan lists ${planned.length}`,
        );
      const want = new Set(planned);
      if (got.some((r) => !want.has(r.id)))
        throw new CleanupMismatchError(`${table}: the rows to delete are not the ones the plan lists`);
    };
    const sameCount = (table: string, n: number) => {
      done[table] = n;
      if (n !== (plan.rows[table] ?? 0))
        throw new CleanupMismatchError(
          `${table} has ${n} rows to delete, the plan lists ${plan.rows[table] ?? 0}`,
        );
    };
    const d = plan.delete;

    same(
      'uploads',
      await tx
        .delete(uploads)
        .where(inArray(uploads.userId, testUserIds(tx)))
        .returning({ id: uploads.id }),
      d.uploads,
    );
    same(
      'ai_jobs',
      await tx
        .delete(aiJobs)
        .where(inArray(aiJobs.createdBy, testUserIds(tx)))
        .returning({ id: aiJobs.id }),
      d.aiJobs,
    );
    same(
      'audit_logs',
      await tx.delete(auditLogs).where(isTestAudit(tx)).returning({ id: auditLogs.id }),
      d.auditLogs,
    );
    same(
      'walk_in_logs',
      await tx
        .delete(walkInLogs)
        .where(inArray(walkInLogs.createdById, testUserIds(tx)))
        .returning({ id: walkInLogs.id }),
      d.walkInLogs,
    );
    same(
      'login_attempts',
      await tx.delete(loginAttempts).where(isTestLogin()).returning({ id: loginAttempts.id }),
      d.loginAttempts,
    );
    // What cascades goes first, explicitly, so each count is checked too.
    sameCount(
      'product_images',
      (
        await tx
          .delete(productImages)
          .where(inArray(productImages.variantId, trialVariantIds(tx)))
          .returning({ id: productImages.id })
      ).length,
    );
    sameCount(
      'variant_sizes',
      (
        await tx
          .delete(variantSizes)
          .where(inArray(variantSizes.variantId, trialVariantIds(tx)))
          .returning({ id: variantSizes.id })
      ).length,
    );
    sameCount(
      'variants',
      (
        await tx
          .delete(variants)
          .where(inArray(variants.productId, trialProductIds(tx)))
          .returning({ id: variants.id })
      ).length,
    );
    same(
      'products',
      await tx.delete(products).where(isTrialProduct()).returning({ id: products.id }),
      d.products,
    );
    sameCount(
      'sessions',
      (
        await tx
          .delete(sessions)
          .where(inArray(sessions.userId, testUserIds(tx)))
          .returning({ id: sessions.userId })
      ).length,
    );
    sameCount(
      'admin_writes',
      (
        await tx
          .delete(adminWrites)
          .where(inArray(adminWrites.userId, testUserIds(tx)))
          .returning({ id: adminWrites.userId })
      ).length,
    );
    same('users', await tx.delete(users).where(isTestUser()).returning({ id: users.id }), d.users);

    const used = await referencedKeys(tx);
    for (const [bucket, keys] of Object.entries(d.objects)) {
      const inUse = keys.find((key) => used.has(key));
      if (inUse) throw new CleanupMismatchError(`${bucket}: ${inUse} is used by a row that stays`);
    }
    return done;
  });

  const objects: Record<string, number> = {};
  for (const [bucket, keys] of Object.entries(plan.delete.objects)) {
    objects[bucket] = await deleteObjects(s3, bucket, keys);
  }
  return { rows, objects };
}

// ── the command ──

/** The CLI runs only on the shop's dev stores: this database and exactly these buckets. */
export const DEV_DATABASE = 'newlook';
export const DEV_BUCKETS = { originals: 'originals', public: 'public' } as const;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export interface CleanupTarget {
  database: string;
  databaseUrl: string;
  buckets: CleanupBuckets;
  /** The S3 endpoint's host and port: never its credentials. */
  s3: { host: string; port: number };
}

/**
 * Where the CLI may run: the database `newlook` on this machine, the buckets `originals` and
 * `public`, and an S3 on this machine. The tests call planCleanup/runCleanup directly on their own
 * test database and buckets; the CLI never does. Errors name what they found, never a URL.
 */
export function cleanupTarget(env: Record<string, string | undefined>): CleanupTarget {
  refuseUnlessDevDatabase(env.DATABASE_URL, env);
  const databaseUrl = env.DATABASE_URL!;
  const database = parseDbUrl(databaseUrl).db;
  if (database === E2E_DATABASE)
    throw new Error(
      `clean:test-data refuses "${E2E_DATABASE}": it cleans only the shop's dev database "${DEV_DATABASE}"`,
    );
  if (database !== DEV_DATABASE)
    throw new Error(`clean:test-data refuses the database "${database}": it runs only on "${DEV_DATABASE}"`);
  const buckets = {
    originals: env.S3_BUCKET_ORIGINALS ?? DEV_BUCKETS.originals,
    public: env.S3_BUCKET_PUBLIC ?? DEV_BUCKETS.public,
  };
  for (const [name, found, required] of [
    ['S3_BUCKET_ORIGINALS', buckets.originals, DEV_BUCKETS.originals],
    ['S3_BUCKET_PUBLIC', buckets.public, DEV_BUCKETS.public],
  ] as const)
    if (found !== required)
      throw new Error(
        `clean:test-data refuses the bucket "${found}" (${name}): it runs only on "${required}"`,
      );
  const endpoint = parseUrl('S3_ENDPOINT', s3ConfigFromEnv(env).endpoint);
  const host = endpoint.hostname.replace(/^\[(.*)\]$/, '$1');
  if (!LOCAL_HOSTS.has(host))
    throw new Error(`clean:test-data refuses the S3 at "${host}": it is not on this machine`);
  const port = endpoint.port ? Number(endpoint.port) : endpoint.protocol === 'https:' ? 443 : 80;
  return { database, databaseUrl, buckets, s3: { host, port } };
}

/** What the dry run shows and --yes checks: names, the S3 host and port, and the counts. */
export interface PlanSummary {
  database: string;
  buckets: string[];
  s3: string;
  rows: Record<string, number>;
  objects: Record<string, { count: number; bytes: number }>;
}

export function planSummary(
  target: Pick<CleanupTarget, 'database' | 'buckets' | 's3'>,
  plan: CleanupPlan,
): PlanSummary {
  const host = target.s3.host.includes(':') ? `[${target.s3.host}]` : target.s3.host;
  return {
    database: target.database,
    buckets: [target.buckets.originals, target.buckets.public],
    s3: `${host}:${target.s3.port}`,
    rows: { ...plan.rows },
    objects: Object.fromEntries(
      Object.entries(plan.objects).map(([b, o]) => [b, { count: o.count, bytes: o.bytes }]),
    ),
  };
}

/** Path -> value of every leaf, keys sorted: the stable form both the hash and the diff use. */
function leaves(v: unknown, path = '', out: [string, unknown][] = []): [string, unknown][] {
  if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of Object.keys(v).sort())
      leaves((v as Record<string, unknown>)[k], path ? `${path}.${k}` : k, out);
  } else out.push([path, v]);
  return out;
}

export function summaryHash(summary: PlanSummary): string {
  return createHash('sha256')
    .update(JSON.stringify(leaves(summary)))
    .digest('hex')
    .slice(0, 16);
}

function summaryDiff(was: PlanSummary, now: PlanSummary): string[] {
  const a = new Map(leaves(was).map(([k, v]) => [k, JSON.stringify(v)]));
  const b = new Map(leaves(now).map(([k, v]) => [k, JSON.stringify(v)]));
  const out: string[] = [];
  for (const k of [...new Set([...a.keys(), ...b.keys()])].sort())
    if (a.get(k) !== b.get(k)) out.push(`${k}: ${a.get(k) ?? 'none'} -> ${b.get(k) ?? 'none'}`);
  return out;
}

/**
 * Null when --yes may go ahead: the new plan has the hash the dry run printed (or the dry run's
 * summary, passed with --expect). Otherwise what is wrong, with the difference when known.
 */
export function expectationProblem(
  now: PlanSummary,
  expectHash: string | undefined,
  expected?: PlanSummary,
): string | null {
  const want = expectHash ?? (expected ? summaryHash(expected) : undefined);
  if (!want)
    return '--yes needs --expect-hash <hash>: run the dry run first (`pnpm clean:test-data`), check its plan, then pass the hash it printed';
  const got = summaryHash(now);
  if (want === got) return null;
  const diff = expected ? summaryDiff(expected, now) : [];
  return (
    `the plan changed since the dry run: it printed ${want}, the plan now is ${got}` +
    (diff.length ? ` (${diff.join('; ')})` : ' (compare the summary above with the dry run)') +
    '. Nothing was deleted; run the dry run again and check it'
  );
}

export interface CleanupArgs {
  yes: boolean;
  expectHash?: string;
  expect?: PlanSummary;
}

export function parseArgs(argv: readonly string[]): CleanupArgs {
  const value = (flag: string): string | undefined => {
    const eq = argv.find((a) => a.startsWith(`${flag}=`));
    if (eq) return eq.slice(flag.length + 1);
    const i = argv.indexOf(flag);
    if (i === -1) return undefined;
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new Error(`${flag} needs a value`);
    return v;
  };
  const args: CleanupArgs = { yes: argv.includes('--yes'), expectHash: value('--expect-hash') };
  const json = value('--expect');
  if (json !== undefined) {
    try {
      args.expect = JSON.parse(json) as PlanSummary;
    } catch {
      throw new Error('--expect needs the summary JSON the dry run printed');
    }
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const target = cleanupTarget(process.env);
  const { db, pool } = createDb(target.databaseUrl);
  const s3 = createS3Client(s3ConfigFromEnv());
  try {
    const plan = await planCleanup(db, s3, target.buckets);
    const summary = planSummary(target, plan);
    const hash = summaryHash(summary);
    console.log(JSON.stringify({ mode: args.yes ? 'delete' : 'dry run', summary, hash, plan }, null, 2));
    if (!args.yes) {
      console.error(
        `dry run: nothing was changed. To delete exactly this plan: pnpm clean:test-data -- --yes --expect-hash ${hash}`,
      );
      return;
    }
    const problem = expectationProblem(summary, args.expectHash, args.expect);
    if (problem) throw new Error(problem);
    const deleted = await runCleanup(db, s3, plan);
    console.log(JSON.stringify({ database: summary.database, buckets: summary.buckets, deleted }, null, 2));
  } finally {
    s3.destroy();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: Error) => {
    console.error(`could not clean: ${e.name}: ${e.message}`);
    process.exit(1);
  });
}
