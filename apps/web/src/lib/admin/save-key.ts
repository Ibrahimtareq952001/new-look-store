/**
 * A key for one admin save (final review, Important #2): sent again with a retry, so the server
 * answers a save it already did instead of failing or doing it twice. A UUID v4 from
 * getRandomValues: crypto.randomUUID() needs https, and the family may try the admin over the
 * shop's Wi-Fi first.
 */
export function newSaveKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
