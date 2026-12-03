/** Server-side helpers for pages and actions under /admin. */
import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/server/clients';
import { validateSession, type SessionUser } from './session';
import { assertRole, type Role } from './roles';

export const SESSION_COOKIE = 'nl_session';

export async function getCurrentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const s = await validateSession(getDb(), token);
  return s?.user ?? null;
}

/** For admin pages: no session → login screen. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/admin/login');
  return user;
}

/** For admin actions: throws ForbiddenError (403) when the role is not enough. */
export async function requireRole(role: Role): Promise<SessionUser> {
  const user = await requireUser();
  assertRole(user, role);
  return user;
}
