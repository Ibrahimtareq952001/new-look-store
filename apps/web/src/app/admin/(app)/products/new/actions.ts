'use server';

import { updateTag } from 'next/cache';
import { after } from 'next/server';
import { parseSizeList, validateProductForm, type ProductFormInput } from '@newlook/core/admin';
import { createProduct, createSizeSystem, listSizeSystems } from '@newlook/db/admin';
import { startSuggestions, startTranslation } from '@/lib/admin/ai';
import type { TranslationSource } from '@/lib/admin/translation';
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

/** 'unavailable': the worker or the queue is down, and the job already FAILED: the failure, at once. */
export type SuggestionsResult =
  { ok: true; jobId: string } | { ok: false; reason: 'login' | 'error' | 'unavailable' };

const startAnswer = (started: { jobId: string; queued: boolean } | null): SuggestionsResult =>
  !started
    ? { ok: false, reason: 'error' }
    : started.queued
      ? { ok: true, jobId: started.jobId }
      : { ok: false, reason: 'unavailable' };

/**
 * Suggestions from photos (P6): a job from the person's own uploads (the first three, in the
 * order given). The form then polls /admin/api/ai/jobs/[id]. Starting never waits for the AI: when
 * the queue or the worker is down the job is already FAILED, and this answer says so, so the form
 * shows the failure on it, without a poll (decision 2026-12-07).
 */
export async function startSuggestionsAction(uploadIds: string[]): Promise<SuggestionsResult> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  if (!Array.isArray(uploadIds) || !uploadIds.every((id) => typeof id === 'string')) {
    return { ok: false, reason: 'error' };
  }
  try {
    return startAnswer(await startSuggestions(getDb(), actor.id, uploadIds));
  } catch (error) {
    console.error('startSuggestionsAction', error);
    return { ok: false, reason: 'error' };
  }
}

/**
 * Translation to English on request (P6): "ترجم تاني من العربي" on the add form and the edit
 * screen, "ترجم الناقص" on the edit screen. A TRANSLATE job from a saved product or the Arabic on
 * screen (startTranslation, in lib/admin/ai.ts); the screen then polls it as it polls suggestions.
 * Nothing is written to the product: the English comes back to the form for the person to save.
 * With the queue or the worker down, the answer is the failure, as startSuggestionsAction.
 */
export async function startTranslationAction(source: TranslationSource): Promise<SuggestionsResult> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  try {
    return startAnswer(await startTranslation(getDb(), actor.id, source));
  } catch (error) {
    console.error('startTranslationAction', error);
    return { ok: false, reason: 'error' };
  }
}
