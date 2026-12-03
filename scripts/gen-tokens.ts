/**
 * brand/tokens.json → apps/web/src/styles/tokens.css
 * The JSON is the frozen brand (P1); the CSS is generated, never edited by hand.
 */
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';

type TokensFile = {
  color: Record<string, { value: string }>;
  font: Record<string, { family: string }>;
  space: Record<string, number>;
  radius: Record<string, number | string>;
  touch: Record<string, number>;
  layout: { maxWidth: number };
};

const FALLBACK: Record<string, string> = {
  'ar-display': 'serif',
  'ar-body': 'system-ui, sans-serif',
  'en-display': 'Georgia, serif',
  'en-body': 'system-ui, sans-serif',
};

export function genTokens(t: TokensFile): string {
  const lines: string[] = [];
  for (const [name, { value }] of Object.entries(t.color)) lines.push(`  --color-${name}: ${value};`);
  for (const [name, { family }] of Object.entries(t.font))
    lines.push(`  --font-${name}: '${family}', ${FALLBACK[name] ?? 'sans-serif'};`);
  for (const [name, px] of Object.entries(t.space)) lines.push(`  --space-${name}: ${px}px;`);
  for (const [name, v] of Object.entries(t.radius))
    if (typeof v === 'number') lines.push(`  --radius-${name}: ${v}px;`);
  for (const [name, px] of Object.entries(t.touch)) lines.push(`  --touch-${name}: ${px}px;`);
  lines.push(`  --layout-max: ${t.layout.maxWidth}px;`);
  return `/* Generated from brand/tokens.json by scripts/gen-tokens.ts. Do not edit. */\n:root {\n${lines.join('\n')}\n}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL('..', import.meta.url);
  const tokens = JSON.parse(readFileSync(new URL('brand/tokens.json', root), 'utf8')) as TokensFile;
  writeFileSync(new URL('apps/web/src/styles/tokens.css', root), genTokens(tokens));
  console.log('tokens.css written');
}
