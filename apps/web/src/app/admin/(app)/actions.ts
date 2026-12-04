'use server';

import { updateTag } from 'next/cache';
import { after } from 'next/server';
import { logWalkIn, setSizeAvailable, undoWalkIn } from '@newlook/db/admin';
import { walkInsToday } from '@/lib/admin/walk-ins';
import { getCurrentUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { TAGS } from '@/lib/site/cache-tags';
import { sitePagesFor } from '@/lib/site/warm';
import { warmSite } from '@/lib/site/warm-site';

/**
 * Server Actions of the products screen. Each one checks the session itself (an action is a
 * public endpoint, whatever page it came from), answers "login" instead of redirecting, so the
 * button can roll back first, and never throws at the browser.
 */
export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; reason: 'login' | 'error' };

async function asActor() {
  const user = await getCurrentUser();
  return user ? { id: user.id, role: user.role } : null;
}

/** Close or open one size of one colour. The site shows it at once (updateTag, then warming). */
export async function setSizeAction(variantId: string, size: string, available: boolean): Promise<ActionResult> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  let code: string;
  try {
    ({ code } = await setSizeAvailable(getDb(), actor, variantId, size, available));
  } catch (error) {
    console.error('setSizeAction', error);
    return { ok: false, reason: 'error' };
  }
  updateTag(TAGS.products);
  // The tag expires when this action ends; then visit the pages so customers get the new state.
  after(() => warmSite(sitePagesFor(code)));
  return { ok: true };
}

/** "زبون جه من النت". */
export async function logWalkInAction(): Promise<ActionResult<{ id: string; today: number }>> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  try {
    const { id } = await logWalkIn(getDb(), actor);
    return { ok: true, id, today: await walkInsToday() };
  } catch (error) {
    console.error('logWalkInAction', error);
    return { ok: false, reason: 'error' };
  }
}

/** "تراجع": the actor's own walk-in, within 10 minutes. */
export async function undoWalkInAction(id: string): Promise<ActionResult<{ today: number }>> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  try {
    if (!(await undoWalkIn(getDb(), actor, id))) return { ok: false, reason: 'error' };
    return { ok: true, today: await walkInsToday() };
  } catch (error) {
    console.error('undoWalkInAction', error);
    return { ok: false, reason: 'error' };
  }
}
