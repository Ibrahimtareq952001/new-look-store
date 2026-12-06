/**
 * Username + password login. Wrong user and wrong password get the same answer.
 * Every attempt is reserved against the per-username and per-IP limits before the
 * password is checked (Review Focus 4), and every attempt is logged.
 */
import { randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { hashPassword, verifyPassword } from '@newlook/core';
import { users, loginAttempts, type Db } from '@newlook/db';
import { reserveAttempt, clearFailures } from './rate-limit';
import { createSession } from './session';

export type LoginContext = { db: Db; redis: Redis; ip: string; userAgent?: string };
export type LoginInput = { username: string; password: string; remember: boolean };
export type LoginResult =
  | { ok: true; token: string; expiresAt: Date; remember: boolean }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'locked'; retryAfterSec: number };

// Checking an unknown user against a real hash (same parameters as every stored one)
// keeps "no such user" as slow as "wrong password".
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword(randomBytes(16).toString('hex')));

export async function login(ctx: LoginContext, input: LoginInput): Promise<LoginResult> {
  const username = input.username.trim().toLowerCase().slice(0, 64);
  const keys = [`user:${username}`, `ip:${ctx.ip}`];
  const audit = (succeeded: boolean) =>
    ctx.db.insert(loginAttempts).values({ key: `${username}|${ctx.ip}`.slice(0, 200), succeeded });

  const reservations = await Promise.all(keys.map((key) => reserveAttempt(ctx.redis, key)));
  const blocked = reservations.find((r) => !r.allowed);
  if (blocked) {
    await audit(false);
    return { ok: false, reason: 'locked', retryAfterSec: blocked.retryAfterSec ?? 0 };
  }

  // A closed account is like a missing user: same answer, same time.
  const [user] = await ctx.db
    .select()
    .from(users)
    .where(and(eq(users.username, username), isNull(users.closedAt)))
    .limit(1);
  const ok = await verifyPassword(user?.passwordHash ?? (await getDummyHash()), input.password);
  await audit(Boolean(user && ok));

  if (!user || !ok) return { ok: false, reason: 'invalid' };
  await Promise.all(keys.map((key) => clearFailures(ctx.redis, key)));
  const session = await createSession(ctx.db, user.id, ctx.userAgent);
  return { ok: true, ...session, remember: input.remember };
}
