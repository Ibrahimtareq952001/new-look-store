/**
 * Database sessions. The browser holds a random token; the database holds only its SHA-256,
 * so a leaked database dump cannot be replayed as logins.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { sessions, users, type Db } from '@newlook/db';

export const SESSION_DAYS = 30;
const DAY = 86_400_000;
/** Sessions are extended when less than this much time is left. */
const RENEW_BELOW = 15 * DAY;

export type SessionUser = { id: string; name: string; role: 'OWNER' | 'EDITOR' };

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** The sessions.id of a browser's token: what setPassword keeps when the owner changes their own. */
export const sessionIdOf = hashToken;

export async function createSession(
  db: Db,
  userId: string,
  userAgent?: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY);
  await db
    .insert(sessions)
    .values({ id: hashToken(token), userId, expiresAt, userAgent: userAgent?.slice(0, 300) });
  return { token, expiresAt };
}

export async function validateSession(
  db: Db,
  token: string,
): Promise<{ user: SessionUser; expiresAt: Date } | null> {
  if (!token) return null;
  const id = hashToken(token);
  const [row] = await db
    .select({ expiresAt: sessions.expiresAt, id: users.id, name: users.name, role: users.role })
    .from(sessions)
    // A closed account is like a missing user, even if a session was left behind.
    .innerJoin(users, and(eq(users.id, sessions.userId), isNull(users.closedAt)))
    .where(eq(sessions.id, id))
    .limit(1);
  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now()) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  let expiresAt = row.expiresAt;
  if (expiresAt.getTime() - Date.now() < RENEW_BELOW) {
    expiresAt = new Date(Date.now() + SESSION_DAYS * DAY);
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, id));
  }
  return { user: { id: row.id, name: row.name, role: row.role }, expiresAt };
}

export async function invalidateSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}
