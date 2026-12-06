'use server';

import { updateTag } from 'next/cache';
import { after } from 'next/server';
import { parseSizeList, validateProductForm, type ProductFormInput } from '@newlook/core/admin';
import { createProduct, createSizeSystem, listSizeSystems } from '@newlook/db/admin';
import { startSuggestions } from '@/lib/admin/ai';
import { getCurrentUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { TAGS } from '@/lib/site/cache-tags';
import { warmSiteFor } from '@/lib/site/warm-site';
import type { FormErrors } from '@/components/admin/ProductForm';
import type { SizeSystem } from '@/components/admin/SizeSystemPicker';

/**
 * Server Actions of the add screen. Like every admin action, each checks the session itself and
 * answers instead of throwing, so the form keeps what was typed whatever happens.
 */
export type CreateResult =
  { ok: true; code: string } | { ok: false; errors: FormErrors } | { ok: false; reason: 'login' | 'error' };

async function asActor() {
  const user = await getCurrentUser();
  return user ? { id: user.id, role: user.role } : null;
}

/**
 * A new product with its first colour, sizes and photos. The browser goes to /admin with
 * ?published= or ?saved= after it has cleared its draft.
 */
export async function createProductAction(
  input: ProductFormInput,
  mode: 'publish' | 'hidden',
  key?: string,
): Promise<CreateResult> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  if (mode !== 'publish' && mode !== 'hidden') return { ok: false, reason: 'error' };
  let code: string;
  try {
    const checked = validateProductForm(input, mode);
    if (!checked.ok) return { ok: false, errors: checked.errors };
    // The same key again (a retry after a lost answer) gets the first save's code.
    ({ code } = await createProduct(
      getDb(),
      actor,
      checked.value,
      mode,
      typeof key === 'string' ? key : undefined,
    ));
  } catch (error) {
    console.error('createProductAction', error);
    return { ok: false, reason: 'error' };
  }
  updateTag(TAGS.products);
  // A hidden product is on no page of the site; a published one is on its own and the lists.
  if (mode === 'publish') after(() => warmSiteFor(code));
  return { ok: true, code };
}

export type SystemResult =
  { ok: true; system: SizeSystem } | { ok: false; reason: 'name' | 'values' | 'login' | 'error' };

/** "نظام تاني" from the add form: a name and its sizes in order. */
export async function createSizeSystemAction(nameAr: string, valuesText: string): Promise<SystemResult> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  const name = String(nameAr ?? '').trim();
  if (name === '') return { ok: false, reason: 'name' };
  const values = parseSizeList(String(valuesText ?? ''));
  if (values === 'invalid') return { ok: false, reason: 'values' };
  try {
    const { key } = await createSizeSystem(getDb(), actor, { nameAr: name, values });
    const saved = (await listSizeSystems(getDb())).find((s) => s.key === key)!;
    return { ok: true, system: { key, nameAr: saved.nameAr, values: saved.values } };
  } catch (error) {
    console.error('createSizeSystemAction', error);
    return { ok: false, reason: 'error' };
  }
}

export type SuggestionsResult = { ok: true; jobId: string } | { ok: false; reason: 'login' | 'error' };

/**
 * Suggestions from photos (P6): a job from the person's own uploads (the first three, in the
 * order given). The form then polls /admin/api/ai/jobs/[id]. Starting never waits for the AI: when
 * the queue is down the job is already FAILED and the form says so at once.
 */
export async function startSuggestionsAction(uploadIds: string[]): Promise<SuggestionsResult> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  if (!Array.isArray(uploadIds) || !uploadIds.every((id) => typeof id === 'string')) {
    return { ok: false, reason: 'error' };
  }
  try {
    const started = await startSuggestions(getDb(), actor.id, uploadIds);
    return started ? { ok: true, jobId: started.jobId } : { ok: false, reason: 'error' };
  } catch (error) {
    console.error('startSuggestionsAction', error);
    return { ok: false, reason: 'error' };
  }
}
