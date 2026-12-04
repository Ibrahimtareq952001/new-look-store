/**
 * Invisible marks that copying from Arabic chats slips in: LRM, RLM, ALM, the bidi embeddings and
 * isolates, zero-width spaces and joiners, and the BOM. They change nothing a person can see.
 */
const INVISIBLE = /[\u200B-\u200F\u061C\u202A-\u202E\u2066-\u2069\uFEFF]/g;

export function stripInvisible(s: string): string {
  return s.replace(INVISIBLE, '');
}
