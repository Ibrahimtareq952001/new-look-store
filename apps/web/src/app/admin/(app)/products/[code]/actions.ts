'use server';

import { updateTag } from 'next/cache';
import { after } from 'next/server';
import { validateProductEdits, type ProductEditInput } from '@newlook/core/admin';
import {
  addImages,
  addVariant,
  deleteImage,
  deleteVariant,
  LastColourError,
  PhotoLimitError,
  reorderImages,
  saveTranslation,
  updateProduct,
  type Actor,
  type Translation,
} from '@newlook/db/admin';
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
export type EditResult = { ok: true } | { ok: false; reason: 'login' | 'error' | 'limit' | 'last' };

async function asActor() {
  const user = await getCurrentUser();
  return user ? { id: user.id, role: user.role } : null;
}

function siteChanged(code: string) {
  updateTag(TAGS.products);
  after(() => warmSiteFor(code));
}

/** Run one write; map the errors a person can act on, log the rest. */
async function write(name: string, run: (actor: Actor) => Promise<{ code: string }>): Promise<EditResult> {
  const actor = await asActor();
  if (!actor) return { ok: false, reason: 'login' };
  let code: string;
  try {
    ({ code } = await run(actor));
  } catch (error) {
    if (error instanceof PhotoLimitError) return { ok: false, reason: 'limit' };
    if (error instanceof LastColourError) return { ok: false, reason: 'last' };
    console.error(name, error);
    return { ok: false, reason: 'error' };
  }
  siteChanged(code);
  return { ok: true };
}

/** "احفظ التعديلات". */
export async function updateProductAction(
  code: string,
  input: ProductEditInput,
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
    await updateProduct(getDb(), actor, code, value);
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

export type NewColour = {
  colour: { nameAr: string; nameEn: string; hex: string };
  uploadIds: string[];
  available: string[];
};

/** "ضيف اللون": a name and its circle are needed; photos and sizes may come later. */
export async function addVariantAction(
  code: string,
  input: NewColour,
): Promise<EditResult | { ok: false; errors: FormErrors }> {
  const nameAr = String(input?.colour?.nameAr ?? '').trim();
  const hex = String(input?.colour?.hex ?? '')
    .trim()
    .toUpperCase();
  if (nameAr === '' || !/^#[0-9A-F]{6}$/.test(hex)) return { ok: false, errors: { colour: 'colour' } };
  const nameEn = String(input.colour.nameEn ?? '').trim() || null;
  return write('addVariantAction', async (actor) => {
    await addVariant(getDb(), actor, code, { nameAr, nameEn, hex }, input.uploadIds, input.available);
    return { code };
  });
}

/** "امسح اللون ده" (a soft delete; the stored originals stay). */
export async function deleteVariantAction(variantId: string): Promise<EditResult> {
  return write('deleteVariantAction', (actor) => deleteVariant(getDb(), actor, variantId));
}

export async function addImagesAction(variantId: string, uploadIds: string[]): Promise<EditResult> {
  return write('addImagesAction', (actor) => addImages(getDb(), actor, variantId, uploadIds));
}

export async function reorderImagesAction(variantId: string, imageIds: string[]): Promise<EditResult> {
  return write('reorderImagesAction', (actor) => reorderImages(getDb(), actor, variantId, imageIds));
}

export async function deleteImageAction(imageId: string): Promise<EditResult> {
  return write('deleteImageAction', (actor) => deleteImage(getDb(), actor, imageId));
}
