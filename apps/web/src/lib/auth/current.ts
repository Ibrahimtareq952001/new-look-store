/** Server-side helpers for pages and actions under /admin. */
import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { forbidden, redirect } from 'next/navigation';
import { getDb } from '@/lib/server/clients';
import { validateSession, type SessionUser } from './session';
import { decideAccess, type Role } from './roles';
import { SESSION_COOKIE } from './cookie';

export { SESSION_COOKIE };

/** Once per request: the admin layout and its page both ask. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const s = await validateSession(getDb(), token);
  return s?.user ?? null;
});

/**
 * For admin pages and actions: no session → login screen; role too low → 403.
 * EDITOR means "any logged-in family member".
 */
export async function requireRole(role: Role): Promise<SessionUser> {
  const access = decideAccess(await getCurrentUser(), role);
  if (access === 'login') redirect('/admin/login');
  if (access === 'forbidden') forbidden();
  return access;
}

export const requireUser = () => requireRole('EDITOR');
