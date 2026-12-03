import type { SessionUser } from './session';

export type Role = 'OWNER' | 'EDITOR';

export class ForbiddenError extends Error {
  constructor(readonly needed: Role) {
    super(`needs role ${needed}`);
    this.name = 'ForbiddenError';
  }
}

/** OWNER can do everything an EDITOR can. */
export function assertRole(user: { role: Role }, needed: Role): void {
  if (needed === 'OWNER' && user.role !== 'OWNER') throw new ForbiddenError(needed);
}

/** What an admin request should do: go to login, get a 403, or go ahead as this user. */
export function decideAccess(user: SessionUser | null, needed: Role): 'login' | 'forbidden' | SessionUser {
  if (!user) return 'login';
  if (needed === 'OWNER' && user.role !== 'OWNER') return 'forbidden';
  return user;
}
