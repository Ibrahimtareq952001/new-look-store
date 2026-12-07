import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const scriptsOf = (pkg: string): Record<string, string> =>
  (
    JSON.parse(readFileSync(join(repoRoot, pkg, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    }
  ).scripts;

describe('the dev server listens on localhost only', () => {
  it('`pnpm dev` binds the web app to localhost', () => {
    expect(scriptsOf('apps/web').dev).toMatch(/^next dev\b.*--hostname localhost\b/);
  });

  it('only `dev:lan` opens it to the Wi-Fi, and the root has the same command', () => {
    expect(scriptsOf('apps/web')['dev:lan']).toMatch(/^next dev\b.*--hostname 0\.0\.0\.0\b/);
    expect(scriptsOf('.')['dev:lan']).toBe('pnpm --filter @newlook/web dev:lan');
    const others = Object.entries(scriptsOf('apps/web')).filter(([name]) => name !== 'dev:lan');
    for (const [, cmd] of others) expect(cmd).not.toMatch(/0\.0\.0\.0/);
  });

  it('the README warns before `pnpm dev:lan`', () => {
    const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');
    const at = readme.indexOf('pnpm dev:lan');
    expect(at).toBeGreaterThan(-1);
    expect(readme.slice(Math.max(0, at - 600), at + 600)).toMatch(/\*\*Warning/);
    expect(readme).not.toMatch(/dev --hostname 0\.0\.0\.0/);
  });
});
