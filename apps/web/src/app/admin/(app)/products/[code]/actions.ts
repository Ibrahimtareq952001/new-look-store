'use server';

import { updateTag } from 'next/cache';
import { after } from 'next/server';
import { validateProductEdits, type ProductEditInput } from '@newlook/core/admin';
import {
  addImages,
  addVariant,
  confirmTranslation,
  deleteImage,
  deleteVariant,
  LastColourError,
  NotSellableError,
  PhotoLimitError,
  reorderImages,
  saveTranslation,
  setUseOriginal,
  TranslationChangedError,
  updateProduct,
  type Actor,
  type ConfirmSeen,
  type Translation,
} from '@newlook/db/admin';
import { restyle } from '@/lib/admin/ai';
import { getCurrentUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { TAGS } from '@/lib/site/cache-tags';
import { warmSiteFor } from '@/lib/site/warm-site';
import type { FormErrors } from '@/components/admin/ProductForm';

/**
 * Server Actions of the edit and "لون جديد" screens. Each checks the session itself, answers
 * instead of throwing, and after a write updates the site and warms the product's pages. The
 * code to warm comes from the database, never from the browser.
 */
export type EditResult =
  | { ok: true }
  // 'changed': "الترجمة لسه صح" from a screen the database no longer matches (nothing written).
  // 'unavailable': the cleaning can't run now (no worker); nothing on the photo changed (35110ee).
  | { ok: false; reason: 'login' | 'error' | 'limit' | 'last' | 'changed' | 'unavailable' }
  // "ظاهر" on a product the site wouldn't list: what it still needs.
  | { ok: false; reason: 'needs'; needs: 'photo' | 'size' };

async function asActor() {
  const user = await getCurrentUser();
  return user ? { id: user.id, role: user.role } : null;
}

function siteChanged(code: string) {
  updateTag(TAGS.products);
  after(() => warmSiteFor(code));
}

/** Run one write; map the errors a person can act on, log the rest. A null code wrote nothing. */
async function write(
  name: string,
  run: (actor: Actor) => Promise<{ code: string | null }>,
): Promise<EditResult> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  let code: string | null;
  try {
    ({ code } = await run(actor));
  } catch (error) {
    if (error instanceof PhotoLimitError) return { ok: false, reason: 'limit' };
    if (error instanceof LastColourError) return { ok: false, reason: 'last' };
    if (error instanceof NotSellableError) return { ok: false, reason: 'needs', needs: error.reason };
    if (error instanceof TranslationChangedError) return { ok: false, reason: 'changed' };
    console.error(name, error);
    return { ok: false, reason: 'error' };
  }
  if (code !== null) siteChanged(code);
  return { ok: true };
}

/** "احفظ التعديلات". */
export async function updateProductAction(
  code: string,
  input: ProductEditInput,
  colours: Translation['colours'] = [],
): Promise<EditResult | { ok: false; errors: FormErrors }> {
  let checked;
  try {
    checked = validateProductEdits(input);
  } catch {
    return { ok: false, reason: 'error' };
  }
  if (!checked.ok) return { ok: false, errors: checked.errors };
  const value = checked.value;
  return write('updateProductAction', async (actor) => {
    // The colours' English names sit in the same English section, so this save keeps them too.
    await updateProduct(getDb(), actor, code, {
      ...value,
      colours: Array.isArray(colours)
        ? colours.map((c) => ({ variantId: String(c?.variantId ?? ''), nameEn: String(c?.nameEn ?? '') }))
        : [],
    });
    return { code };
  });
}

/** "احفظ الترجمة": the English fields only. */
export async function saveTranslationAction(code: string, t: Translation): Promise<EditResult> {
  return write('saveTranslationAction', async (actor) => {
    await saveTranslation(getDb(), actor, code, {
      nameEn: String(t.nameEn ?? ''),
      descriptionEn: String(t.descriptionEn ?? ''),
      materialEn: String(t.materialEn ?? ''),
      colours: Array.isArray(t.colours) ? t.colours : [],
    });
    return { code };
  });
}

/**
 * "الترجمة لسه صح": the English still says what the Arabic says now. No text changes; the key
 * makes a retry of the same press write nothing more. `seen` is what the screen showed: when the
 * database no longer matches it, nothing is written ('changed').
 */
export async function confirmTranslationAction(
  code: string,
  seen: ConfirmSeen,
  key?: string,
): Promise<EditResult> {
  const k = typeof key === 'string' ? key : undefined;
  const shown = seenFrom(seen);
  return write('confirmTranslationAction', (actor) =>
    confirmTranslation(getDb(), actor, String(code), shown, k),
  );
}

const STALE_FIELDS = new Set<string>(['nameEn', 'descriptionEn', 'materialEn']);
const text = (v: unknown) => String(v ?? '');
const records = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null) : [];

/** What the browser sent as `seen`, as strings; anything else is dropped (the database then refuses). */
function seenFrom(seen: unknown): ConfirmSeen {
  const s = typeof seen === 'object' && seen !== null ? (seen as Record<string, unknown>) : {};
  return {
    fields: records(s.fields)
      .filter((f) => STALE_FIELDS.has(text(f.field)))
      .map((f) => ({
        field: text(f.field) as ConfirmSeen['fields'][number]['field'],
        en: text(f.en),
        ar: text(f.ar),
      })),
    colours: records(s.colours).map((c) => ({
      variantId: text(c.variantId),
      en: text(c.en),
      ar: text(c.ar),
    })),
  };
}

export type NewColour = {
  colour: { nameAr: string; nameEn: string; hex: string };
  uploadIds: string[];
  available: string[];
};

/** "ضيف اللون": a name and its circle are needed; photos and sizes may come later. */
export async function addVariantAction(
  code: string,
  input: NewColour,
  key?: string,
): Promise<EditResult | { ok: false; errors: FormErrors }> {
  const nameAr = String(input?.colour?.nameAr ?? '').trim();
  const hex = String(input?.colour?.hex ?? '')
    .trim()
    .toUpperCase();
  if (nameAr === '' || !/^#[0-9A-F]{6}$/.test(hex)) return { ok: false, errors: { colour: 'colour' } };
  const nameEn = String(input.colour.nameEn ?? '').trim() || null;
  return write('addVariantAction', async (actor) => {
    const k = typeof key === 'string' ? key : undefined; // a retry of the same save adds nothing
    await addVariant(getDb(), actor, code, { nameAr, nameEn, hex }, input.uploadIds, input.available, k);
    return { code };
  });
}

/** "امسح اللون ده" (a soft delete; the stored originals stay). */
export async function deleteVariantAction(variantId: string): Promise<EditResult> {
  return write('deleteVariantAction', (actor) => deleteVariant(getDb(), actor, variantId));
}

export async function addImagesAction(
  variantId: string,
  uploadIds: string[],
  key?: string,
): Promise<EditResult> {
  const k = typeof key === 'string' ? key : undefined;
  return write('addImagesAction', (actor) => addImages(getDb(), actor, variantId, uploadIds, k));
}

export async function reorderImagesAction(variantId: string, imageIds: string[]): Promise<EditResult> {
  return write('reorderImagesAction', (actor) => reorderImages(getDb(), actor, variantId, imageIds));
}

export async function deleteImageAction(imageId: string): Promise<EditResult> {
  return write('deleteImageAction', (actor) => deleteImage(getDb(), actor, imageId));
}

/** "استخدم الأصلية" (StateBadImage, P6): the site keeps this photo's clean copy for good. */
export async function keepOriginalAction(imageId: string): Promise<EditResult> {
  return write('keepOriginalAction', (actor) => setUseOriginal(getDb(), actor, String(imageId), true));
}

/**
 * "جرّب المعالجة تاني" (StateBadImage), and "جرّب تاني" on a photo whose styling failed (P6): the
 * photo is cleaned again. With the worker down nothing is written and the answer is 'unavailable'
 * (decision 2026-12-07, 35110ee); so it is if the add fails after the heartbeat was seen (the photo
 * is then FAILED again, its styled copy kept).
 */
export async function restyleAction(imageId: string): Promise<EditResult> {
  let queued = true;
  const res = await write('restyleAction', async (actor) => {
    const r = await restyle(getDb(), actor, String(imageId));
    queued = r.queued;
    return { code: r.code };
  });
  return res.ok && !queued ? { ok: false, reason: 'unavailable' } : res;
}
