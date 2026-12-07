/**
 * Cleaned photos (P6, Task 9): which words a photo carries, and which uploads the add form still
 * asks about. Pure, so the screens and the tests share it.
 */
import { siteShowsStyled, type StyleStatus } from '@newlook/core/ai';
import { copy } from './copy';

/** "بتتنضّف…" / "اتنضّفت" / "صورة أصلية" (AdminAddPhotos, p2-admin-copy.md:36). */
export type PhotoTag = 'cleaning' | 'cleaned' | 'original';

/**
 * The tag for a photo: it says what the site shows (siteShowsStyled). "اتنضّفت" when the site shows
 * the cleaned photo, even if the status says otherwise (a styled copy outlives a failed or running
 * restyle, NLK-114); otherwise "بتتنضّف…" while PENDING, else the clean copy, "صورة أصلية".
 * `styledKey` is optional: the screens pass a status that already follows the site (the admin's
 * views read it as READY), the field is for a caller holding the stored status. No tag while the
 * status is not known yet (an upload the form has not asked about).
 */
export function photoTag(p: {
  styleStatus?: StyleStatus;
  useOriginal?: boolean;
  styledKey?: string | null;
}): PhotoTag | null {
  if (!p.styleStatus) return null;
  if (siteShowsStyled({ styledKey: p.styledKey ?? null, useOriginal: !!p.useOriginal })) return 'cleaned';
  if (p.styleStatus === 'PENDING') return 'cleaning';
  return p.styleStatus === 'READY' && !p.useOriginal ? 'cleaned' : 'original';
}

/**
 * The uploads to ask about again: those not heard of yet and those still PENDING. `null` is an
 * upload the server no longer answers for (a save consumed it): nothing more to ask.
 */
export function toPoll(
  ids: readonly string[],
  known: Readonly<Record<string, StyleStatus | null>>,
): string[] {
  return ids.filter((id) => known[id] === undefined || known[id] === 'PENDING');
}

/**
 * What a photo button says when it did not go through: `network` is a press that never got its
 * answer; the rest are the action's own reasons (EditResult). With the worker down the cleaning is
 * "not available now" (decision 2026-12-07, 35110ee); too many photos is the limit; anything else is
 * "try again", as before.
 */
export function photoFailureLine(reason: string): string {
  if (reason === 'unavailable') return copy.styled.unavailable;
  if (reason === 'limit') return copy.photo.limit;
  return copy.toast.offline;
}
