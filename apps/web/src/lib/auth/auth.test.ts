import { Redis } from 'ioredis';
import { hashPassword } from '@newlook/core';
import { users, sessions } from '@newlook/db';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';
import { closeUser } from '@newlook/db/admin';
import { eq } from 'drizzle-orm';
import { createSession, validateSession, invalidateSession, SESSION_DAYS } from './session';
import { reserveAttempt, reserveInWindow, clearFailures, MAX_FAILURES } from './rate-limit';
import { login } from './login';
import { assertRole, decideAccess, ForbiddenError } from './roles';

let t: TestDb;
let redis: Redis;
const prefix = `test:${Date.now()}:`;
let ownerId: string;
let editorId: string;

beforeAll(async () => {
  t = await createTestDb();
  redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:16379', { keyPrefix: prefix });
  const [o] = await t.db
    .insert(users)
    .values({
      username: 'ibrahim',
      name: 'إبراهيم',
      role: 'OWNER',
      passwordHash: await hashPassword('owner-pass-1'),
    })
    .returning();
  const [e] = await t.db
    .insert(users)
    .values({
      username: 'tarek',
      name: 'طارق',
      role: 'EDITOR',
      passwordHash: await hashPassword('editor-pass-1'),
    })
    .returning();
  ownerId = o!.id;
  editorId = e!.id;
});
afterAll(async () => {
  const keys = await redis.keys(`${prefix}*`);
  if (keys.length) await redis.del(...keys.map((k) => k.slice(prefix.length)));
  redis.disconnect();
  await t.close();
});

describe('sessions', () => {
  test('stores only a hash of the token, and validates it', async () => {
    const { token, expiresAt } = await createSession(t.db, ownerId, 'phone-a');
    const rows = await t.db.select().from(sessions).where(eq(sessions.userId, ownerId));
    expect(rows.some((r) => r.id === token)).toBe(false);
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan((SESSION_DAYS - 1) * 86_400_000);
    const v = await validateSession(t.db, token);
    expect(v?.user).toMatchObject({ id: ownerId, role: 'OWNER', name: 'إبراهيم' });
  });

  test('logging in on a second phone keeps the first one in (Review Focus 4)', async () => {
    const a = await createSession(t.db, editorId, 'phone-a');
    const b = await createSession(t.db, editorId, 'phone-b');
    expect(await validateSession(t.db, a.token)).not.toBeNull();
    expect(await validateSession(t.db, b.token)).not.toBeNull();
  });

  test('expired, unknown and logged-out sessions are refused', async () => {
    const { token } = await createSession(t.db, editorId);
    await t.db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await validateSession(t.db, token)).toBeNull();
    expect(await validateSession(t.db, 'nonsense')).toBeNull();
    const fresh = await createSession(t.db, editorId);
    await invalidateSession(t.db, fresh.token);
    expect(await validateSession(t.db, fresh.token)).toBeNull();
  });
});

describe('rate limit (Review Focus 4)', () => {
  test(`the ${MAX_FAILURES + 1}th try within 15 minutes is refused, with a TTL`, async () => {
    const key = 'user:someone';
    for (let i = 0; i < MAX_FAILURES; i++) expect((await reserveAttempt(redis, key)).allowed).toBe(true);
    const r = await reserveAttempt(redis, key);
    expect(r.allowed).toBe(false);
    expect(r.retryAfterSec).toBeGreaterThan(0);
    await clearFailures(redis, key);
    expect((await reserveAttempt(redis, key)).allowed).toBe(true);
    await clearFailures(redis, key);
  });

  test('parallel attempts cannot get past the limit (review blocker 1)', async () => {
    const results = await Promise.all(Array.from({ length: 50 }, () => reserveAttempt(redis, 'user:race')));
    expect(results.filter((r) => r.allowed)).toHaveLength(MAX_FAILURES);
    await clearFailures(redis, 'user:race');
  });

  test('any limit: 60 uploads in 10 minutes, the 61st waits (P5)', async () => {
    const key = 'upload-rate:someone';
    const results = await Promise.all(Array.from({ length: 61 }, () => reserveInWindow(redis, key, 60, 600)));
    expect(results.filter((r) => r.allowed)).toHaveLength(60);
    const refused = results.find((r) => !r.allowed)!;
    expect(refused.retryAfterSec).toBeGreaterThan(0);
    expect(refused.retryAfterSec).toBeLessThanOrEqual(600);
    await redis.del(key);
  });
});

describe('login', () => {
  const ctx = () => ({ db: t.db, redis, ip: '10.0.0.7', userAgent: 'test' });

  test('right password logs in; username is case- and space-insensitive', async () => {
    const r = await login(ctx(), { username: '  Ibrahim ', password: 'owner-pass-1', remember: true });
    expect(r.ok).toBe(true);
  });

  test('wrong password and unknown user give the same answer', async () => {
    const a = await login(ctx(), { username: 'ibrahim', password: 'nope', remember: false });
    const b = await login(ctx(), { username: 'nobody', password: 'nope', remember: false });
    expect(a).toEqual({ ok: false, reason: 'invalid' });
    expect(b).toEqual({ ok: false, reason: 'invalid' });
  });

  test('30 parallel wrong guesses: at most 10 are checked, the rest are locked', async () => {
    const c = { ...ctx(), ip: '10.5.5.5' };
    const rs = await Promise.all(
      Array.from({ length: 30 }, () =>
        login(c, { username: 'ghost-user', password: 'guess', remember: false }),
      ),
    );
    expect(rs.filter((r) => !r.ok && r.reason === 'invalid').length).toBeLessThanOrEqual(MAX_FAILURES);
    expect(rs.filter((r) => !r.ok && r.reason === 'locked').length).toBeGreaterThanOrEqual(20);
  });

  test('after too many failures even the right password waits', async () => {
    const c = { ...ctx(), ip: '10.9.9.9' };
    for (let i = 0; i < MAX_FAILURES; i++)
      await login(c, { username: 'tarek', password: 'bad', remember: false });
    const r = await login(c, { username: 'tarek', password: 'editor-pass-1', remember: false });
    expect(r).toMatchObject({ ok: false, reason: 'locked' });
  });
});

describe('closed accounts', () => {
  test("a closed account can't log in and its sessions are gone", async () => {
    const [u] = await t.db
      .insert(users)
      .values({
        username: 'closing',
        name: 'مؤقت',
        role: 'EDITOR',
        passwordHash: await hashPassword('closing-pass-1'),
      })
      .returning();
    const ctx = { db: t.db, redis, ip: '10.1.2.3', userAgent: 'test' };
    const first = await login(ctx, { username: 'closing', password: 'closing-pass-1', remember: true });
    if (!first.ok) throw new Error('login failed');

    // Closed but with a session left behind: the session is refused anyway.
    await t.db.update(users).set({ closedAt: new Date() }).where(eq(users.id, u!.id));
    expect(await validateSession(t.db, first.token)).toBeNull();
    expect(await login(ctx, { username: 'closing', password: 'closing-pass-1', remember: false })).toEqual({
      ok: false,
      reason: 'invalid',
    });

    // closeUser ends every session at once.
    await t.db.update(users).set({ closedAt: null }).where(eq(users.id, u!.id));
    const second = await createSession(t.db, u!.id);
    await closeUser(t.db, { id: ownerId, role: 'OWNER' }, u!.id);
    expect(await t.db.select().from(sessions).where(eq(sessions.userId, u!.id))).toEqual([]);
    expect(await validateSession(t.db, second.token)).toBeNull();
  });
});

describe('roles', () => {
  test('an editor cannot do owner things; an owner can do editor things', () => {
    expect(() => assertRole({ role: 'EDITOR' }, 'OWNER')).toThrow(ForbiddenError);
    expect(() => assertRole({ role: 'OWNER' }, 'EDITOR')).not.toThrow();
    expect(() => assertRole({ role: 'EDITOR' }, 'EDITOR')).not.toThrow();
  });
});

describe('decideAccess (what requireRole does)', () => {
  const editor = { id: 'e', name: 'طارق', role: 'EDITOR' as const };
  const owner = { id: 'o', name: 'إبراهيم', role: 'OWNER' as const };
  test('no session goes to login, an editor on an owner page gets 403', () => {
    expect(decideAccess(null, 'EDITOR')).toBe('login');
    expect(decideAccess(editor, 'OWNER')).toBe('forbidden');
    expect(decideAccess(editor, 'EDITOR')).toBe(editor);
    expect(decideAccess(owner, 'OWNER')).toBe(owner);
  });
});
