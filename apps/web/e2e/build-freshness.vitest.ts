import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { buildState, newestSourceMtimeMs } from './build-freshness';

describe('buildState', () => {
  it('is missing when there is no BUILD_ID', () => {
    expect(buildState({ buildIdMtimeMs: null, newestSourceMtimeMs: 1000, usedMarker: false })).toBe(
      'missing',
    );
    expect(buildState({ buildIdMtimeMs: null, newestSourceMtimeMs: 1000, usedMarker: true })).toBe('missing');
  });
  it('is stale when BUILD_ID is 1 ms older than the newest source', () => {
    expect(buildState({ buildIdMtimeMs: 999, newestSourceMtimeMs: 1000, usedMarker: false })).toBe('stale');
  });
  it('is used when an e2e run already started on this build', () => {
    expect(buildState({ buildIdMtimeMs: 1000, newestSourceMtimeMs: 1000, usedMarker: true })).toBe('used');
  });
  it('is fresh otherwise', () => {
    expect(buildState({ buildIdMtimeMs: 1000, newestSourceMtimeMs: 1000, usedMarker: false })).toBe('fresh');
    expect(buildState({ buildIdMtimeMs: 2000, newestSourceMtimeMs: 1000, usedMarker: false })).toBe('fresh');
  });
  it('stale wins over used', () => {
    expect(buildState({ buildIdMtimeMs: 999, newestSourceMtimeMs: 1000, usedMarker: true })).toBe('stale');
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
