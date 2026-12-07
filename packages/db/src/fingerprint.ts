import { createHash } from 'node:crypto';

/**
 * What an English text was translated from: the SHA-256 of the Arabic, with Unicode form and
 * spacing folded out so a re-save of the same words never changes it. Blank Arabic has none.
 */
export function arabicFingerprint(text: string | null | undefined): string | null {
  if (text == null) return null;
  const clean = text.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (clean === '') return null;
  return createHash('sha256').update(clean, 'utf8').digest('hex');
}
