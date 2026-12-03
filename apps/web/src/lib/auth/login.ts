/**
 * Username + password login. Wrong user and wrong password get the same answer.
 * Failures are limited per username and per IP (Review Focus 4), and every try is logged.
 */
import { eq } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { verifyPassword } from '@newlook/core';
import { users, loginAttempts, type Db } from '@newlook/db';
import { checkLoginAllowed, recordFailure, clearFailures } from './rate-limit';
import { createSession } from './session';

export type LoginContext = { db: Db; redis: Redis; ip: string; userAgent?: string };
export type LoginInput = { username: string; password: string; remember: boolean };
export type LoginResult =
  | { ok: true; token: string; expiresAt: Date; remember: boolean }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'locked'; retryAfterSec: number };

// Verifying against a real-looking hash keeps "unknown user" as slow as "wrong password".
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$J0R0iCz6cOYQ1sZ5bU0x0m6h0yUuQe3nqv9b8mV2N2c';

export async function login(ctx: LoginContext, input: LoginInput): Promise<LoginResult> {
  const username = input.username.trim().toLowerCase();
  const keys = [`user:${username}`, `ip:${ctx.ip}`];

  for (const key of keys) {
    const r = await checkLoginAllowed(ctx.redis, key);
    if (!r.allowed) return { ok: false, reason: 'locked', retryAfterSec: r.retryAfterSec ?? 0 };
  }

  const [user] = await ctx.db.select().from(users).where(eq(users.username, username)).limit(1);
  const ok = await verifyPassword(user?.passwordHash ?? DUMMY_HASH, input.password);

  await ctx.db.insert(loginAttempts).values({ key: `${username}|${ctx.ip}`, succeeded: Boolean(user && ok) });

  if (!user || !ok) {
    await Promise.all(keys.map((key) => recordFailure(ctx.redis, key)));
    return { ok: false, reason: 'invalid' };
  }
  await Promise.all(keys.map((key) => clearFailures(ctx.redis, key)));
  const session = await createSession(ctx.db, user.id, ctx.userAgent);
  return { ok: true, ...session, remember: input.remember };
}
