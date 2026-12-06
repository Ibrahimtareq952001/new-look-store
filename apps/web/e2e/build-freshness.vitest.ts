import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { buildState, newestSourceMtimeMs } from './build-freshness';

describe('buildState', () => {
  const base = { buildIdMtimeMs: 1000, newestSourceMtimeMs: 1000, preparedMtimeMs: 900, usedMarker: false };
  it('is missing when there is no BUILD_ID', () => {
    expect(buildState({ ...base, buildIdMtimeMs: null })).toBe('missing');
    expect(buildState({ ...base, buildIdMtimeMs: null, usedMarker: true })).toBe('missing');
  });
  it('is stale when BUILD_ID is 1 ms older than the newest source', () => {
    expect(buildState({ ...base, buildIdMtimeMs: 999 })).toBe('stale');
  });
  it('is used when an e2e run already started on this build', () => {
    expect(buildState({ ...base, usedMarker: true })).toBe('used');
  });
  it('is fresh when prepared, then built, and not used', () => {
    expect(buildState(base)).toBe('fresh');
    expect(buildState({ ...base, buildIdMtimeMs: 2000, preparedMtimeMs: 1000 })).toBe('fresh');
  });
  it('is unprepared when the build was made without e2e:prepare', () => {
    expect(buildState({ ...base, preparedMtimeMs: null })).toBe('unprepared');
  });
  it('is unprepared when e2e:prepare ran after the build (it changes data under prerendered pages)', () => {
    expect(buildState({ ...base, preparedMtimeMs: 1001 })).toBe('unprepared');
  });
  it('stale wins over used and unprepared', () => {
    expect(buildState({ ...base, buildIdMtimeMs: 999, usedMarker: true })).toBe('stale');
    expect(buildState({ ...base, buildIdMtimeMs: 999, preparedMtimeMs: null })).toBe('stale');
  });
  it('unprepared wins over used', () => {
    expect(buildState({ ...base, preparedMtimeMs: null, usedMarker: true })).toBe('unprepared');
  });
});

describe('newestSourceMtimeMs', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function repo() {
    const root = mkdtempSync(join(tmpdir(), 'fresh-'));
    dirs.push(root);
    execFileSync('git', ['init', '-q'], { cwd: root });
    const put = (rel: string, mtimeSec: number) => {
      mkdirSync(join(root, rel, '..'), { recursive: true });
      writeFileSync(join(root, rel), 'x');
      utimesSync(join(root, rel), mtimeSec, mtimeSec);
    };
    return { root, put };
  }

  it('picks the newest file under the given folders and ignores .next, reports and other folders', () => {
    const { root, put } = repo();
    writeFileSync(join(root, '.gitignore'), 'ignored.txt\n');
    put('apps/web/src/a.ts', 100);
    put('packages/db/b.ts', 300);
    put('brand/logo.svg', 200);
    put('apps/web/.next/BUILD_ID', 900); // build output: ignored
    put('apps/web/test-results/x.txt', 901);
    put('apps/web/playwright-report/index.html', 902);
    put('apps/web/e2e/some.spec.ts', 903); // specs are not in the build
    put('docs/readme.md', 904); // outside the folders
    put('packages/db/ignored.txt', 905); // git-ignored
    expect(newestSourceMtimeMs(root)).toBe(300_000);
  });

  it('skips a tracked file that was deleted from disk', () => {
    const { root, put } = repo();
    put('apps/web/src/a.ts', 100);
    put('apps/web/src/gone.ts', 500);
    execFileSync('git', ['add', '-A'], { cwd: root });
    rmSync(join(root, 'apps/web/src/gone.ts'));
    expect(newestSourceMtimeMs(root)).toBe(100_000);
  });
});
