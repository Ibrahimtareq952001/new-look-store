import { readFileSync } from 'node:fs';
import { genTokens } from './gen-tokens';

const tokens = JSON.parse(readFileSync(new URL('../brand/tokens.json', import.meta.url), 'utf8'));

test('every colour becomes a CSS variable, with the brand values', () => {
  const css = genTokens(tokens);
  expect(css).toContain('--color-crimson: #C8102E;');
  expect(css).toContain('--color-crimson-light: #F05A70;');
  expect(css).toContain('--color-charcoal: #1C1C1C;');
  for (const name of Object.keys(tokens.color)) expect(css).toContain(`--color-${name}:`);
});

test('spacing, radius and the four font stacks', () => {
  const css = genTokens(tokens);
  expect(css).toContain('--space-5: 24px;');
  expect(css).toContain('--radius-md: 6px;');
  expect(css).toMatch(/--font-ar-display: 'Amiri'/);
  expect(css).toMatch(/--font-ar-body: 'IBM Plex Sans Arabic'/);
  expect(css).toMatch(/--font-en-display: 'Playfair Display'/);
  expect(css).toMatch(/--font-en-body: 'IBM Plex Sans'/);
});
