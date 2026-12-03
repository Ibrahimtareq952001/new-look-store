/**
 * RTL and LTR share every component (design §12), so CSS must use logical properties
 * (margin-inline-start, not margin-left). Fails CI on physical left/right in apps/web/src.
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const PROPERTY =
  /(?:^|[;{\s])((?:margin|padding|border)-(?:left|right)(?:-[a-z]+)?|border-(?:top|bottom)-(?:left|right)-radius|left|right)\s*:/g;
const VALUE = /(?:^|[;{\s])(text-align|float|clear)\s*:\s*(left|right)\b/g;

export type Finding = { property: string; line: number };

export function findPhysicalProperties(css: string): Finding[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const found: Array<Finding & { at: number }> = [];
  for (const m of src.matchAll(PROPERTY)) found.push({ property: m[1]!, at: m.index!, line: 0 });
  for (const m of src.matchAll(VALUE)) found.push({ property: `${m[1]}: ${m[2]}`, at: m.index!, line: 0 });
  return found
    .sort((a, b) => a.at - b.at)
    .map(({ property, at }) => ({ property, line: src.slice(0, at).split('\n').length }));
}

function* cssFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* cssFiles(p);
    else if (p.endsWith('.css') && !p.endsWith('tokens.css') && !p.endsWith('fonts.css')) yield p;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/web/src');
  let bad = 0;
  for (const file of cssFiles(root)) {
    for (const f of findPhysicalProperties(readFileSync(file, 'utf8'))) {
      console.error(
        `${path.relative(process.cwd(), file)}:${f.line}  ${f.property}  → use the logical property`,
      );
      bad++;
    }
  }
  if (bad) process.exit(1);
  console.log('logical CSS: ok');
}
