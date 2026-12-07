import { randomBytes } from 'node:crypto';
import { DeleteObjectsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import {
  adminWrites,
  aiJobs,
  auditLogs,
  loginAttempts,
  productImages,
  productTypes,
  products,
  sessions,
  shopSettings,
  sizeSystems,
  uploads,
  users,
  variantSizes,
  variants,
  walkInLogs,
} from '@newlook/db';
import { createS3Client, ensureBuckets, s3ConfigFromEnv } from '@newlook/db/s3';
import { seed } from '@newlook/db/seed';
import { createTestDb, TEST_BUCKETS, type TestDb } from '@newlook/db/test-utils';
import { eq } from 'drizzle-orm';
import { listBucket } from './backup';
import { cleanupTarget, planCleanup, runCleanup, type CleanupBuckets } from './clean-test-data';

// The target guard: pure.
describe('cleanupTarget', () => {
  const env = (db: string, extra: Record<string, string> = {}) => ({
    DATABASE_URL: `postgresql://newlook:secret-pw@localhost:15432/${db}`,
    ...extra,
  });

  test('cleans the shop dev database and its buckets', () => {
    expect(cleanupTarget(env('newlook'))).toMatchObject({
      database: 'newlook',
      buckets: { originals: 'originals', public: 'public' },
    });
  });

  test('accepts a test database', () => {
    expect(cleanupTarget(env('newlook_test')).database).toBe('newlook_test');
    expect(cleanupTarget(env('t_0123456789ab')).database).toBe('t_0123456789ab');
  });

  test('refuses the e2e database and its buckets', () => {
    expect(() => cleanupTarget(env('newlook_e2e'))).toThrow(/newlook_e2e/);
    expect(() => cleanupTarget(env('newlook', { S3_BUCKET_ORIGINALS: 'newlook-e2e-originals' }))).toThrow(
      /newlook-e2e-originals/,
    );
  });

  test('refuses an unknown database, a remote one, and a public site', () => {
    expect(() => cleanupTarget(env('shop'))).toThrow(/"shop"/);
    expect(() =>
      cleanupTarget({ DATABASE_URL: 'postgresql://newlook:secret-pw@db.example.com:5432/newlook' }),
    ).toThrow(/not on this machine/);
    expect(() => cleanupTarget(env('newlook', { SITE_PUBLIC: 'true' }))).toThrow(/SITE_PUBLIC/);
    expect(() => cleanupTarget({})).toThrow(/DATABASE_URL/);
  });

  test('never puts the connection string in an error', () => {
    for (const db of ['newlook_e2e', 'shop']) {
      try {
        cleanupTarget(env(db));
      } catch (e) {
        expect((e as Error).message).not.toMatch(/secret-pw|postgres(ql)?:/);
      }
    }
  });
});

// The plan and the run: a throwaway database and the newlook-test-* buckets, every key under
// this run's own prefix so other tests' objects in the shared test buckets are never touched.
const s3cfg = {
  ...s3ConfigFromEnv(),
  originalsBucket: TEST_BUCKETS.originals,
  publicBucket: TEST_BUCKETS.public,
};
const s3 = createS3Client(s3cfg);
const run = `clean-test-${randomBytes(4).toString('hex')}`;
const buckets: CleanupBuckets = {
  originals: TEST_BUCKETS.originals,
  public: TEST_BUCKETS.public,
  prefix: `${run}/`,
};
const O = TEST_BUCKETS.originals;
const P = TEST_BUCKETS.public;
const k = (name: string) => `${run}/${name}`;

let t: TestDb;
const ids = {
  users: [] as string[],
  uploads: [] as string[],
  aiJobs: [] as string[],
  auditLogs: [] as string[],
  walkInLogs: [] as string[],
  loginAttempts: [] as string[],
  products: [] as string[],
};
const keep = {} as Record<string, string>;
const expectedObjects: Record<string, string[]> = { [O]: [], [P]: [] };
const keptObjects: Record<string, string[]> = { [O]: [], [P]: [] };

async function put(bucket: string, key: string, deleted: boolean): Promise<string> {
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: Buffer.from(`x-${key}`) }));
  (deleted ? expectedObjects : keptObjects)[bucket]!.push(key);
  return key;
}

const TABLES = {
  users,
  sessions,
  admin_writes: adminWrites,
  uploads,
  ai_jobs: aiJobs,
  audit_logs: auditLogs,
  login_attempts: loginAttempts,
  walk_in_logs: walkInLogs,
  products,
  variants,
  variant_sizes: variantSizes,
  product_images: productImages,
  size_systems: sizeSystems,
  product_types: productTypes,
  shop_settings: shopSettings,
};
async function counts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const [name, table] of Object.entries(TABLES)) out[name] = await t.db.$count(table);
  return out;
}
async function objects(): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const b of [O, P]) out[b] = (await listBucket(s3, b, buckets.prefix)).map((o) => o.key).sort();
  return out;
}
const sorted = (a: readonly string[]) => [...a].sort();

async function addUser(username: string, role: 'OWNER' | 'EDITOR', test: boolean): Promise<string> {
  const [u] = await t.db
    .insert(users)
    .values({ username, name: username, role, passwordHash: 'x' })
    .returning();
  if (test) ids.users.push(u!.id);
  return u!.id;
}

async function addProduct(
  nameAr: string,
  test: boolean,
  imageKeys: { o: string; p: string; s?: string; r?: string },
) {
  const [type] = await t.db.select().from(productTypes).where(eq(productTypes.key, 'blazer'));
  const [p] = await t.db
    .insert(products)
    .values({ nameAr, typeId: type!.id, sizeSystemId: type!.sizeSystemId, rangeFrom: 'S', rangeTo: 'XL' })
    .returning();
  if (test) ids.products.push(p!.id);
  const [v] = await t.db
    .insert(variants)
    .values({ productId: p!.id, colorNameAr: 'كحلي', colorHex: '#1F2A44' })
    .returning();
  await t.db.insert(variantSizes).values([
    { variantId: v!.id, size: 'M' },
    { variantId: v!.id, size: 'L' },
  ]);
  await t.db.insert(productImages).values({
    variantId: v!.id,
    originalKey: imageKeys.o,
    processedKey: imageKeys.p,
    styledKey: imageKeys.s ?? null,
    styleStatus: imageKeys.s ? 'READY' : 'NONE',
    rejectedKey: imageKeys.r ?? null,
    status: 'READY',
  });
  return p!;
}

beforeAll(async () => {
  await ensureBuckets(s3cfg, { timeoutMs: 10_000 });
  t = await createTestDb();
  await seed(t.db, {
    whatsappNumber: '201000000000',
    ownerUsername: 'ibrahim',
    ownerPassword: 'not-a-real-password',
    hashPassword: async (p) => `hashed:${p}`,
  });
  const [ibrahim] = await t.db.select().from(users).where(eq(users.username, 'ibrahim'));
  keep.ibrahim = ibrahim!.id;
  const owner = await addUser('e2e-owner', 'OWNER', true);
  const editor = await addUser('e2e-editor', 'EDITOR', true);
  const newcomer = await addUser('e2e-new-7f3a', 'EDITOR', true);
  // Look-alikes that are not test users.
  keep.lookalike = await addUser('e2e-ownerx', 'EDITOR', false);
  keep.underscore = await addUser('e2e_new_1', 'EDITOR', false);

  await t.db.insert(sessions).values([
    { id: `s-${run}-1`, userId: owner, expiresAt: new Date(Date.now() + 86_400_000) },
    { id: `s-${run}-2`, userId: owner, expiresAt: new Date(Date.now() + 86_400_000) },
    { id: `s-${run}-3`, userId: editor, expiresAt: new Date(Date.now() + 86_400_000) },
    { id: `s-${run}-4`, userId: keep.ibrahim, expiresAt: new Date(Date.now() + 86_400_000) },
  ]);
  await t.db.insert(adminWrites).values([
    { userId: owner, key: '00000000-0000-4000-8000-000000000001', result: {} },
    { userId: keep.ibrahim, key: '00000000-0000-4000-8000-000000000002', result: {} },
  ]);

  // Uploads: the test users' go with all their objects; Ibrahim's and the orphaned (user_id null) stay.
  const up = async (userId: string | null, name: string, test: boolean, full = false) => {
    const [u] = await t.db
      .insert(uploads)
      .values({
        userId,
        originalKey: await put(O, k(`uploads/${name}.jpg`), test),
        publicKey: await put(P, k(`uploads/${name}.webp`), test),
        styledKey: full ? await put(P, k(`styled/${name}.webp`), test) : null,
        rejectedKey: full ? await put(O, k(`rejected/${name}.webp`), test) : null,
        styleStatus: full ? 'COLOR_CHANGED' : 'NONE',
        width: 800,
        height: 1000,
      })
      .returning();
    if (test) ids.uploads.push(u!.id);
    else keep[`upload-${name}`] = u!.id;
  };
  await up(owner, 'owner-1', true, true);
  await up(editor, 'editor-1', true);
  await up(keep.ibrahim, 'ibrahim-1', false, true);
  await up(null, 'nobody-1', false);

  const job = async (createdBy: string | null, test: boolean) => {
    const [j] = await t.db
      .insert(aiJobs)
      .values({ kind: 'SUGGEST', subject: { kind: 'SUGGEST', keys: [] }, createdBy })
      .returning();
    if (test) ids.aiJobs.push(j!.id);
  };
  await job(editor, true);
  await job(newcomer, true);
  await job(keep.ibrahim, false);
  await job(null, false);

  // Products: one the e2e made (تجربة), one demo-like (تجريبي, stays).
  const trial = await addProduct('قميص تجربة أكسفورد', true, {
    o: await put(O, k('products/trial.jpg'), true),
    p: await put(P, k('products/trial.webp'), true),
    s: await put(P, k('styled/trial.webp'), true),
    r: await put(O, k('rejected/trial.webp'), true),
  });
  const demoKey = await put(P, k('demo/NL-0001-1.svg'), false);
  const demo = await addProduct('بليزر تجريبي 1', false, { o: demoKey, p: demoKey });
  keep.demo = demo.id;
  keep.demoCode = demo.code;

  const audit = async (userId: string | null, action: string, entityId: string, test: boolean) => {
    const [a] = await t.db
      .insert(auditLogs)
      .values({ userId, action, entity: 'product', entityId })
      .returning();
    if (test) ids.auditLogs.push(a!.id);
    else keep[`audit-${action}-${entityId}`] = a!.id;
  };
  await audit(owner, 'product.created', trial.code, true);
  await audit(owner, 'product.updated', demo.code, true);
  await audit(newcomer, 'user.created', newcomer, true);
  await audit(keep.ibrahim, 'product.updated', demo.code, false);
  await audit(null, 'image.styled', 'NL-9999', true); // its product is gone
  await audit(null, 'image.styled', trial.code, true); // its product goes in this cleanup
  await audit(null, 'image.styled', demo.code, false); // its product stays
  await audit(null, 'image.styled', demo.id, false); // the same, by id
  await audit(null, 'product.deleted', 'NL-9999', false); // not image.styled: stays

  const walkIn = async (createdById: string | null, test: boolean) => {
    const [w] = await t.db.insert(walkInLogs).values({ createdById }).returning();
    if (test) ids.walkInLogs.push(w!.id);
  };
  await walkIn(owner, true);
  await walkIn(keep.ibrahim, false);
  await walkIn(null, false);

  const attempt = async (key: string, test: boolean) => {
    const [a] = await t.db.insert(loginAttempts).values({ key, succeeded: true }).returning();
    if (test) ids.loginAttempts.push(a!.id);
  };
  await attempt('e2e-owner|127.0.0.1', true);
  await attempt('e2e-editor|::1', true);
  await attempt('e2e-new-7f3a|10.0.0.2', true);
  await attempt('e2e-new-gone|10.0.0.3', true); // a test user deleted long ago
  await attempt('ibrahim|127.0.0.1', false);
  await attempt('e2e-ownerx|127.0.0.1', false);
  await attempt('e2e_new_1|127.0.0.1', false);
  await attempt('e2e-owner', false); // not the login key format

  // Objects nothing references: the cleanup takes them too.
  await put(O, k('uploads/stray.jpg'), true);
  await put(P, k('styled/replaced.webp'), true);
});

afterAll(async () => {
  for (const b of [O, P]) {
    const keys = (await listBucket(s3, b, buckets.prefix)).map((o) => o.key);
    if (keys.length)
      await s3.send(
        new DeleteObjectsCommand({ Bucket: b, Delete: { Objects: keys.map((Key) => ({ Key })) } }),
      );
  }
  s3.destroy();
  await t?.close();
});

describe('planCleanup and runCleanup', () => {
  test('the plan lists exactly the test rows and the orphaned objects', async () => {
    const plan = await planCleanup(t.db, s3, buckets);
    expect(plan.rows).toEqual({
      uploads: 2,
      ai_jobs: 2,
      audit_logs: 5,
      walk_in_logs: 1,
      login_attempts: 4,
      products: 1,
      variants: 1,
      variant_sizes: 2,
      product_images: 1,
      users: 3,
      sessions: 3,
      admin_writes: 1,
    });
    expect(sorted(plan.delete.users)).toEqual(sorted(ids.users));
    expect(sorted(plan.delete.uploads)).toEqual(sorted(ids.uploads));
    expect(sorted(plan.delete.aiJobs)).toEqual(sorted(ids.aiJobs));
    expect(sorted(plan.delete.auditLogs)).toEqual(sorted(ids.auditLogs));
    expect(sorted(plan.delete.walkInLogs)).toEqual(sorted(ids.walkInLogs));
    expect(sorted(plan.delete.loginAttempts)).toEqual(sorted(ids.loginAttempts));
    expect(sorted(plan.delete.products)).toEqual(sorted(ids.products));
    expect(sorted(plan.delete.objects[O]!)).toEqual(sorted(expectedObjects[O]!));
    expect(sorted(plan.delete.objects[P]!)).toEqual(sorted(expectedObjects[P]!));
    expect(plan.objects[O]).toMatchObject({ count: 6 });
    expect(plan.objects[P]).toMatchObject({ count: 6 });
    expect(plan.objects[O]!.bytes).toBeGreaterThan(0);
    expect(plan.objects[P]!.mb).toBe(0); // a few bytes: 0.0 MB
  });

  test("never lists ibrahim's rows, the demo product, its image and objects, or a styled row on a kept product", async () => {
    const plan = await planCleanup(t.db, s3, buckets);
    const listed = new Set(Object.values(plan.delete).flatMap((v) => (Array.isArray(v) ? v : [])));
    for (const id of Object.values(keep)) expect(listed.has(id)).toBe(false);
    for (const b of [O, P])
      for (const key of keptObjects[b]!) expect(plan.delete.objects[b]).not.toContain(key);
    expect(plan.delete.objects[P]).not.toContain(k('demo/NL-0001-1.svg'));
  });

  test('the examples name usernames, codes and keys, never a URL or a password', async () => {
    const plan = await planCleanup(t.db, s3, buckets);
    const text = plan.examples.join('\n');
    expect(text).toContain('e2e-owner');
    expect(text).toContain('قميص تجربة أكسفورد');
    expect(text).toMatch(new RegExp(`${run}/`));
    expect(text).not.toMatch(/https?:|postgres|hashed:|not-a-real-password/);
    expect(JSON.stringify(plan)).not.toMatch(/https?:|postgres|hashed:|not-a-real-password/);
  });

  test('planning deletes nothing (the dry run)', async () => {
    const before = { rows: await counts(), objects: await objects() };
    await planCleanup(t.db, s3, buckets);
    expect({ rows: await counts(), objects: await objects() }).toEqual(before);
  });

  test('a plan that no longer matches rolls back and deletes nothing', async () => {
    const plan = await planCleanup(t.db, s3, buckets);
    // After planning, a test user uploads one more photo: deleting the user now would orphan it.
    const [late] = await t.db
      .insert(uploads)
      .values({
        userId: ids.users[0]!,
        originalKey: k('late.jpg'),
        publicKey: k('late.webp'),
        width: 1,
        height: 1,
      })
      .returning();
    const before = { rows: await counts(), objects: await objects() };
    await expect(runCleanup(t.db, s3, plan)).rejects.toThrow(/uploads.*plan/);
    expect({ rows: await counts(), objects: await objects() }).toEqual(before);
    await t.db.delete(uploads).where(eq(uploads.id, late!.id));

    // A planned row that vanished is a mismatch too.
    const [gone] = await t.db.insert(walkInLogs).values({ createdById: ids.users[0]! }).returning();
    const stale = await planCleanup(t.db, s3, buckets);
    await t.db.delete(walkInLogs).where(eq(walkInLogs.id, gone!.id));
    const before2 = { rows: await counts(), objects: await objects() };
    await expect(runCleanup(t.db, s3, stale)).rejects.toThrow(/walk_in_logs.*plan/);
    expect({ rows: await counts(), objects: await objects() }).toEqual(before2);
  });

  test('runCleanup deletes exactly the plan, and a second plan is empty', async () => {
    const plan = await planCleanup(t.db, s3, buckets);
    const before = { rows: await counts(), objects: await objects() };
    const result = await runCleanup(t.db, s3, plan);
    expect(result.rows).toEqual(plan.rows);
    expect(result.objects).toEqual({ [O]: 6, [P]: 6 });

    const after = await counts();
    for (const [table, n] of Object.entries(before.rows)) {
      expect({ table, n: after[table] }).toEqual({ table, n: n - (plan.rows[table] ?? 0) });
    }
    expect(await objects()).toEqual({ [O]: sorted(keptObjects[O]!), [P]: sorted(keptObjects[P]!) });

    const left = await t.db.select({ username: users.username }).from(users);
    expect(left.map((u) => u.username).sort()).toEqual(['e2e-ownerx', 'e2e_new_1', 'ibrahim']);
    const [demo] = await t.db.select().from(products).where(eq(products.id, keep.demo!));
    expect(demo?.nameAr).toBe('بليزر تجريبي 1');
    expect(await t.db.$count(sessions, eq(sessions.userId, keep.ibrahim!))).toBe(1);
    expect(await t.db.$count(auditLogs, eq(auditLogs.entityId, keep.demoCode!))).toBe(2);

    const again = await planCleanup(t.db, s3, buckets);
    expect(Object.values(again.rows).every((n) => n === 0)).toBe(true);
    expect(again.objects).toEqual({ [O]: { count: 0, bytes: 0, mb: 0 }, [P]: { count: 0, bytes: 0, mb: 0 } });
    // Deleting objects is idempotent: running the old plan's objects again is safe.
    await expect(runCleanup(t.db, s3, again)).resolves.toMatchObject({ objects: { [O]: 0, [P]: 0 } });
  });
});
