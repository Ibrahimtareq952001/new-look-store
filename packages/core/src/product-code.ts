/** Product codes look like NL-0142: four digits, growing past 9999. The number comes from a DB sequence. */
import { stripInvisible } from './text';

export function formatProductCode(n: number): string {
  return `NL-${String(n).padStart(4, '0')}`;
}

/** Reads a code typed by a customer or the family (any case, Arabic digits). Null if it isn't one. */
export function parseProductCode(input: string): number | null {
  const ascii = stripInvisible(input)
    .trim()
    .replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0xf));
  const m = /^NL-(\d+)$/i.exec(ascii);
  return m ? Number(m[1]) : null;
}
