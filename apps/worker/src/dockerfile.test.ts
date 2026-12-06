/**
 * The worker image copies only some folders of the repo. Every relative import that leaves
 * apps/worker (style.ts reads brand/tokens.json) must land in one of them, or the container
 * can't start. The imported workspace packages' own sources are scanned too.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCANNED = ['apps/worker/src', 'packages/core/src', 'packages/db/src'];

/** The source paths of the Dockerfile's COPY lines (no --from: those copy from another stage). */
function copiedPaths(dockerfile: string): string[] {
  return dockerfile
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^COPY\s/i.test(l) && !/--from=/i.test(l))
    .flatMap((l) => {
      const args = l
        .split(/\s+/)
        .slice(1)
        .filter((a) => !a.startsWith('--'));
      return args.slice(0, -1).map((a) => path.posix.normalize(a).replace(/\/$/, ''));
    });
}

function tsFiles(dir: string): string[] {
  return readdirSync(path.join(repo, dir), { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts'))
    .map((e) => path.relative(repo, path.join(e.parentPath, e.name)));
}

/** Every `../` import specifier in the file, resolved to a repo-relative path. */
function relativeImports(file: string): string[] {
  const src = readFileSync(path.join(repo, file), 'utf8');
  const specs = [...src.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.\.\/[^'"]+)['"]/g)];
  return specs.map((m) => path.relative(repo, path.resolve(repo, path.dirname(file), m[1]!)));
}

const covered = (target: string, copied: string[]) =>
  copied.some((c) => target === c || target.startsWith(`${c}/`));

describe('the worker Dockerfile', () => {
  const copied = copiedPaths(readFileSync(path.join(repo, 'apps/worker/Dockerfile'), 'utf8'));

  it('copies the worker and the packages it runs from source', () => {
    for (const dir of ['apps/worker', 'packages/core', 'packages/db']) expect(copied, dir).toContain(dir);
  });

  it('copies every folder a relative import leaves its package for', () => {
    const outside = SCANNED.flatMap((dir) => {
      const pkg = dir.replace(/\/src$/, '');
      return tsFiles(dir).flatMap((file) =>
        relativeImports(file)
          .filter((target) => !target.startsWith(`${pkg}/`))
          .map((target) => ({ file, target })),
      );
    });
    // style.ts → brand/tokens.json is the known one; the scan must at least see it.
    expect(outside.map((o) => o.target)).toContain('brand/tokens.json');
    expect(outside.filter((o) => !covered(o.target, copied))).toEqual([]);
  });

  it('the image runs as node, not root', () => {
    const lines = readFileSync(path.join(repo, 'apps/worker/Dockerfile'), 'utf8')
      .split('\n')
      .map((l) => l.trim());
    const users = lines.flatMap((l, i) => (/^USER\s/i.test(l) ? [i] : []));
    expect(users.length).toBeGreaterThan(0);
    const last = users[users.length - 1]!;
    expect(lines[last]).toBe('USER node');
    const lastRun = lines.map((l, i) => (/^RUN\s/i.test(l) ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
    expect(last).toBeGreaterThan(lastRun);
    const cmd = lines.find((l) => /^CMD\s/i.test(l));
    expect(cmd).toBeDefined();
    expect(cmd).not.toMatch(/^CMD\s*\[\s*"pnpm"/i);
  });
});
