/**
 * The new-product form in sessionStorage, so a phone that drops the tab (a call, the camera,
 * low memory) brings the family back to what they typed. One draft per tab; cleared on save.
 */
import type { FormField } from '@newlook/core/ai';
import type { Photo } from './usePhotoUploads';
import type { ProductFields } from './ProductForm';
import type { SuggestJob } from './useSuggestions';

const KEY = 'nl-admin-new-product';

/** The form's suggestion job and which fields it filled or the person changed (P6). */
export type DraftAi = { job: SuggestJob | null; suggested: FormField[]; touched: FormField[] };

/** key: the save key once a save was tried, so a retry after a reload is the same save. */
export type Draft = { fields: ProductFields; photos: Photo[]; key?: string; ai?: DraftAi };

const isAi = (a: unknown): a is DraftAi => {
  const x = a as DraftAi | null;
  return !!x && typeof x === 'object' && Array.isArray(x.suggested) && Array.isArray(x.touched);
};

export function saveDraft(draft: Draft): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Private mode or a full storage: the form still works, it just can't come back.
  }
}

export function loadDraft(): Draft | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    if (!d || typeof d !== 'object' || !d.fields || !Array.isArray(d.photos)) return null;
    return { ...d, ai: isAi(d.ai) ? d.ai : undefined }; // a P5 draft has none
  } catch {
    return null;
  }
}

export function clearDraft(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
