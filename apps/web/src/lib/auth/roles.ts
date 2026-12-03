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
