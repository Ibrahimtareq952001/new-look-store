/**
 * The new-product form in sessionStorage, so a phone that drops the tab (a call, the camera,
 * low memory) brings the family back to what they typed. One draft per tab; cleared on save.
 */
import type { Photo } from './usePhotoUploads';
import type { ProductFields } from './ProductForm';

const KEY = 'nl-admin-new-product';

/** key: the save key once a save was tried, so a retry after a reload is the same save. */
export type Draft = { fields: ProductFields; photos: Photo[]; key?: string };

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
    return d && typeof d === 'object' && d.fields && Array.isArray(d.photos) ? d : null;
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
