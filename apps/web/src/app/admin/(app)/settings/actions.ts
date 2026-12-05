'use server';

import { cookies } from 'next/headers';
import { updateTag } from 'next/cache';
import { after } from 'next/server';
import { hashPassword } from '@newlook/core';
import {
  normalizeUsername,
  passwordProblem,
  validateShopSettings,
  type ShopSettingsField,
  type ShopSettingsInput,
} from '@newlook/core/admin';
import {
  closeUser,
  createUser,
  NotFoundError,
  OwnerAccountError,
  setPassword,
  updateSettings,
  UsernameTakenError,
} from '@newlook/db/admin';
import { getCurrentUser, SESSION_COOKIE } from '@/lib/auth/current';
import { sessionIdOf } from '@/lib/auth/session';
import { getDb } from '@/lib/server/clients';
import { TAGS } from '@/lib/site/cache-tags';
import { warmSiteFor } from '@/lib/site/warm-site';

/**
 * Server Actions of the settings screens. Each checks the session itself and answers instead of
 * throwing. Account actions are the owner's alone: an editor gets "forbidden" here, and the
 * database refuses them too (requireOwner).
 */
type Fail = { ok: false; reason: 'login' | 'forbidden' | 'error' };

async function asActor() {
  const user = await getCurrentUser();
  return user ? { id: user.id, role: user.role } : null;
}

/** "احفظ" on "بيانات المحل". The site shows it at once: the settings tag, then warming the lists. */
export async function updateSettingsAction(
  input: ShopSettingsInput,
): Promise<{ ok: true } | Fail | { ok: false; errors: Partial<Record<ShopSettingsField, true>> }> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  const checked = validateShopSettings(input, { owner: actor.role === 'OWNER' });
  if (!checked.ok) return { ok: false, errors: checked.errors };
  try {
    await updateSettings(getDb(), actor, checked.value);
  } catch (error) {
    console.error('updateSettingsAction', error);
    return { ok: false, reason: 'error' };
  }
  updateTag(TAGS.settings);
  // Every page shows the address and hours in its footer. The lists are warmed; product pages
  // show the new details from their first visit (patched Next, ADR 0005).
  after(() => warmSiteFor());
  return { ok: true };
}

export type AccountError = 'name' | 'username' | 'usernameTaken' | 'password';

/** "+ حساب جديد": always an editor ("بيضيف ويعدّل"). */
export async function createUserAction(input: {
  name: string;
  username: string;
  password: string;
}): Promise<{ ok: true } | Fail | { ok: false; error: AccountError }> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  if (actor.role !== 'OWNER') return { ok: false, reason: 'forbidden' };
  const name = input.name.trim();
  if (name === '') return { ok: false, error: 'name' };
  const username = normalizeUsername(input.username);
  if (!username) return { ok: false, error: 'username' };
  if (passwordProblem(input.password)) return { ok: false, error: 'password' };
  try {
    await createUser(getDb(), actor, { name, username, passwordHash: await hashPassword(input.password) });
  } catch (error) {
    if (error instanceof UsernameTakenError) return { ok: false, error: 'usernameTaken' };
    console.error('createUserAction', error);
    return { ok: false, reason: 'error' };
  }
  return { ok: true };
}

/** "كلمة سر جديدة": that account leaves every phone, except the owner's own phone when it is theirs. */
export async function setPasswordAction(
  userId: string,
  password: string,
): Promise<{ ok: true } | Fail | { ok: false; error: 'password' }> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  if (actor.role !== 'OWNER') return { ok: false, reason: 'forbidden' };
  if (passwordProblem(password)) return { ok: false, error: 'password' };
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const keep = userId === actor.id && token ? sessionIdOf(token) : undefined;
  try {
    await setPassword(getDb(), actor, userId, await hashPassword(password), keep);
  } catch (error) {
    if (!(error instanceof NotFoundError)) console.error('setPasswordAction', error);
    return { ok: false, reason: 'error' };
  }
  return { ok: true };
}

/** "اقفل الحساب ده": the person is signed out of every phone at once. Never the owner's account. */
export async function closeUserAction(userId: string): Promise<{ ok: true } | Fail> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  if (actor.role !== 'OWNER') return { ok: false, reason: 'forbidden' };
  try {
    await closeUser(getDb(), actor, userId);
  } catch (error) {
    if (!(error instanceof NotFoundError || error instanceof OwnerAccountError)) {
      console.error('closeUserAction', error);
    }
    return { ok: false, reason: 'error' };
  }
  return { ok: true };
}
