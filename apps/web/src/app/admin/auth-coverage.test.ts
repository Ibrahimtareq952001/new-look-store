import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..', '..');
const adminDir = __dirname;

function walk(dir: string, name: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p, name));
    else if (entry === name) out.push(p);
  }
  return out.sort();
}

const read = (p: string) => readFileSync(p, 'utf8');
const rel = (p: string) => relative(root, p);

// A page / route "checks the session itself" when it calls one of these.
export function hasCheck(src: string, calls: string[]): boolean {
  return calls.some((c) => src.includes(c));
}

// Actions go through asActor() / write() (which wrap getCurrentUser) so a
// logged-out call returns { ok:false, reason:'login' } instead of redirecting.
const ACTION_CHECKS = ['requireUser(', 'requireRole(', 'asActor(', 'write(', 'getCurrentUser('];

// The text of each `export async function`, up to the next `export`.
export function exportedActions(src: string): { name: string; text: string }[] {
  const parts = src.split(/^(?=export )/m);
  const out: { name: string; text: string }[] = [];
  for (const part of parts) {
    const m = /^export async function (\w+)/.exec(part);
    if (m) out.push({ name: m[1]!, text: part });
  }
  return out;
}

export function actionsWithoutCheck(src: string): string[] {
  return exportedActions(src)
    .filter((a) => !hasCheck(a.text, ACTION_CHECKS))
    .map((a) => a.name);
}

// The helper behind asActor()/write() must itself read the session.
export function helpersReadSession(src: string): boolean {
  return src.includes('getCurrentUser(') || src.includes('requireUser(') || src.includes('requireRole(');
}

describe('the checkers themselves', () => {
  it('flags an exported action with no session check', () => {
    const fixture = [
      'async function asActor() { return await getCurrentUser(); }',
      'export async function okAction() { const a = await asActor(); return a; }',
      'export async function openAction(id: string) { return db.delete(id); }',
    ].join('\n');
    expect(actionsWithoutCheck(fixture)).toEqual(['openAction']);
  });

  it('flags helpers that never call getCurrentUser', () => {
    expect(helpersReadSession('async function asActor() { return null; }')).toBe(false);
    expect(helpersReadSession('async function asActor() { return getCurrentUser(); }')).toBe(true);
  });

  it('flags a page without requireUser or requireRole', () => {
    expect(hasCheck('export default function P() { return null }', ['requireUser(', 'requireRole('])).toBe(
      false,
    );
  });
});

describe('admin auth coverage', () => {
  it('every admin page checks the session itself', () => {
    const pages = walk(join(adminDir, '(app)'), 'page.tsx');
    expect(pages.length).toBeGreaterThan(0);
    const bad = pages.filter((p) => !hasCheck(read(p), ['requireUser(', 'requireRole(']));
    expect(bad.map(rel)).toEqual([]);
  });

  it('every admin action checks the session itself', () => {
    const files = walk(adminDir, 'actions.ts').filter(
      (p) => rel(p) !== join('src', 'app', 'admin', 'login', 'actions.ts'),
    );
    expect(files.length).toBeGreaterThan(0);
    const bad: string[] = [];
    for (const f of files) {
      const src = read(f);
      expect(exportedActions(src).length, rel(f)).toBeGreaterThan(0);
      if (!helpersReadSession(src)) bad.push(`${rel(f)} (helpers never call getCurrentUser)`);
      for (const name of actionsWithoutCheck(src)) bad.push(`${rel(f)}: ${name}`);
    }
    expect(bad).toEqual([]);
  });

  it('every admin API route checks the session itself', () => {
    const routes = walk(join(adminDir, 'api'), 'route.ts');
    expect(routes.length).toBeGreaterThan(0);
    const bad = routes.filter((p) => !hasCheck(read(p), ['getCurrentUser(', 'requireUser(', 'requireRole(']));
    expect(bad.map(rel)).toEqual([]);
  });

  it("the worker's route checks its token", () => {
    const src = read(join(root, 'src', 'app', 'api', 'internal', 'site-changed', 'route.ts'));
    expect(src).toContain('INTERNAL_TOKEN');
  });
});
