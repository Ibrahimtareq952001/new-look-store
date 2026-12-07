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

// Comments are removed and string contents blanked, so a mention is not a call.
function strip(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === "'" || c === '"' || c === '`') {
      out += c;
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\') i++;
        if (src[i] === '\n') out += '\n';
        i++;
      }
      out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const callRe = (names: string[]) => new RegExp(`(?<![.\\w$])(?:${names.join('|')})\\(`);

// A page / route "checks the session itself" when it calls one of these.
function hasCheck(src: string, names: string[]): boolean {
  return callRe(names).test(strip(src));
}

// Actions go through asActor() / write() (which wrap getCurrentUser) so a
// logged-out call returns { ok:false, reason:'login' } instead of redirecting.
const ACTION_CHECKS = ['requireUser', 'requireRole', 'asActor', 'write', 'getCurrentUser'];

// Top-level statements of the stripped source: a new one starts at an
// unindented line while no bracket is open, so a helper after the last action
// is its own statement.
function topLevel(stripped: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const line of stripped.split('\n')) {
    if (depth === 0 && /^[^\s|&)\]}]/.test(line) && cur) {
      out.push(cur);
      cur = '';
    }
    cur += line + '\n';
    for (const ch of line) {
      if (ch === '(' || ch === '{' || ch === '[') depth++;
      else if (ch === ')' || ch === '}' || ch === ']') depth = Math.max(0, depth - 1);
    }
  }
  if (cur) out.push(cur);
  return out;
}

const ACTION_RE = /^export\s+(?:async\s+function\s*\*?\s*(\w+)|(?:const|let|var)\s+(\w+)\s*=\s*async\b)/;

function exportedActions(src: string): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  for (const st of topLevel(strip(src))) {
    const m = ACTION_RE.exec(st);
    if (m) out.push({ name: (m[1] ?? m[2])!, text: st });
  }
  return out;
}

function actionsWithoutCheck(src: string): string[] {
  return exportedActions(src)
    .filter((a) => !callRe(ACTION_CHECKS).test(a.text))
    .map((a) => a.name);
}

// Exports this checker cannot see into: lists, defaults, star, plain values.
function unsupportedExports(src: string): string[] {
  return topLevel(strip(src))
    .filter((st) => /^export\b/.test(st) && !ACTION_RE.test(st) && !/^export\s+(?:type|interface)\b/.test(st))
    .map((st) => st.split('\n')[0]!.trim());
}

// The helper behind asActor()/write() must itself read the session.
function helpersReadSession(src: string): boolean {
  return callRe(['getCurrentUser', 'requireUser', 'requireRole']).test(strip(src));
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
    expect(hasCheck('export default function P() { return null }', ['requireUser', 'requireRole'])).toBe(
      false,
    );
  });
});

describe('the checkers cannot be fooled', () => {
  const wrap = (body: string) => `async function asActor() { return getCurrentUser(); }\n${body}`;
  it('a mention in a comment or a string is not a check', () => {
    expect(
      actionsWithoutCheck(wrap('export async function a() { // TODO requireUser()\n return 1; }')),
    ).toEqual(['a']);
    expect(actionsWithoutCheck(wrap('export async function a() { return "write("; }'))).toEqual(['a']);
    expect(actionsWithoutCheck(wrap('export async function a() { /* asActor( */ return 1; }'))).toEqual([
      'a',
    ]);
  });
  it('fs.write, overwrite and rewrite are not write()', () => {
    for (const call of ['fs.write(1)', 'overwrite(1)', 'rewrite(1)']) {
      expect(actionsWithoutCheck(wrap(`export async function a() { return ${call}; }`))).toEqual(['a']);
    }
  });
  it('a helper after the last action does not credit it', () => {
    const src = wrap('export async function a() { return 1; }\nasync function later() { return asActor(); }');
    expect(actionsWithoutCheck(src)).toEqual(['a']);
  });
  it('arrow actions are checked too', () => {
    expect(actionsWithoutCheck(wrap('export const x = async () => { return 1; };'))).toEqual(['x']);
    expect(actionsWithoutCheck(wrap('export const x = async () => { return asActor(); };'))).toEqual([]);
    expect(actionsWithoutCheck(wrap('export async function* g() { yield 1; }'))).toEqual(['g']);
  });
  it('export lists and default exports are refused', () => {
    expect(unsupportedExports('export { a as b };')).toHaveLength(1);
    expect(unsupportedExports('export default async function () {}')).toHaveLength(1);
    expect(unsupportedExports('export * from "./x";')).toHaveLength(1);
    expect(unsupportedExports('export const k = 1;')).toHaveLength(1);
    expect(unsupportedExports('export type T = { a: 1 };\nexport async function f() {}')).toEqual([]);
  });
});

describe('admin auth coverage', () => {
  it('every admin page checks the session itself', () => {
    const pages = walk(join(adminDir, '(app)'), 'page.tsx');
    expect(pages.length).toBeGreaterThan(0);
    const bad = pages.filter((p) => !hasCheck(read(p), ['requireUser', 'requireRole']));
    expect(bad.map(rel)).toEqual([]);
  });

  // A page that checks the session can't show anything before the check, so a navigation to it
  // blocks. `instant = false` says so; on the root admin layout it covers only that layout, and
  // `next dev` flagged each page ("uncached data during prerendering", NLK-117). It changes
  // nothing else: the page still prerenders what it can (Next 16.5's instant docs).
  it('every admin page is allowed to block on its session check', () => {
    const pages = walk(join(adminDir, '(app)'), 'page.tsx');
    const bad = pages.filter((p) => !/^export const instant = false;$/m.test(strip(read(p))));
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
      for (const line of unsupportedExports(src)) bad.push(`${rel(f)}: unsupported export: ${line}`);
      for (const name of actionsWithoutCheck(src)) bad.push(`${rel(f)}: ${name}`);
    }
    expect(bad).toEqual([]);
  });

  it('every admin API route checks the session itself', () => {
    const routes = walk(join(adminDir, 'api'), 'route.ts');
    expect(routes.length).toBeGreaterThan(0);
    const bad = routes.filter((p) => !hasCheck(read(p), ['getCurrentUser', 'requireUser', 'requireRole']));
    expect(bad.map(rel)).toEqual([]);
  });

  it("the worker's route checks its token", () => {
    const src = read(join(root, 'src', 'app', 'api', 'internal', 'site-changed', 'route.ts'));
    expect(strip(src)).toMatch(/process\.env\.INTERNAL_TOKEN/);
  });
});
