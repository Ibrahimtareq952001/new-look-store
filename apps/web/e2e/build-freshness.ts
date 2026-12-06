/**
 * Is the `.next` build fit for a local e2e run? (NLK-97)
 *
 * A run is only trustworthy on a build that is newer than the code and that no e2e run has used:
 * the server writes pages to disk (ADR 0005) and the specs change the data, so a second run on the
 * same build fails with no real bug.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type BuildState = 'missing' | 'stale' | 'unprepared' | 'used' | 'fresh';

export function buildState(input: {
  buildIdMtimeMs: number | null;
  newestSourceMtimeMs: number;
  /** When `e2e:prepare` last finished; null if it never did. */
  preparedMtimeMs: number | null;
  usedMarker: boolean;
}): BuildState {
  if (input.buildIdMtimeMs === null) return 'missing';
  if (input.buildIdMtimeMs < input.newestSourceMtimeMs) return 'stale';
  // The prerendered pages hold the rows of the moment they were built: the build must come after a
  // prepare (a plain `pnpm build` would hold dev data), and a later prepare changes the data again.
  if (input.preparedMtimeMs === null || input.preparedMtimeMs > input.buildIdMtimeMs) return 'unprepared';
  if (input.usedMarker) return 'used';
  return 'fresh';
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const WEB_DIR = join(REPO_ROOT, 'apps/web');

/** Folders whose files end up in the build. */
const SOURCE_DIRS = ['apps/web', 'packages', 'brand'];
/** Inside them: build output, reports, and the specs (they are not part of the build). */
const IGNORED_PREFIXES = [
  'apps/web/.next/',
  'apps/web/test-results/',
  'apps/web/playwright-report/',
  'apps/web/e2e/',
];

/** The newest mtime over the tracked and untracked (not git-ignored) source files. */
export function newestSourceMtimeMs(repoRoot: string = REPO_ROOT): number {
  const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', ...SOURCE_DIRS], {
    cwd: repoRoot,
    maxBuffer: 64 * 1024 * 1024,
  }).toString();
  let newest = 0;
  for (const file of out.split('\0')) {
    if (!file || IGNORED_PREFIXES.some((p) => file.startsWith(p))) continue;
    try {
      newest = Math.max(newest, statSync(join(repoRoot, file)).mtimeMs);
    } catch {
      // Tracked but deleted from disk: nothing to compare.
    }
  }
  return newest;
}

export const BUILD_ID_PATH = join(WEB_DIR, '.next/BUILD_ID');
/** Written by global-setup when a run starts; the next run must not reuse this build. */
export const USED_MARKER_PATH = join(WEB_DIR, '.next/e2e-used');

/** Written when `e2e:prepare` finishes (not by global-setup); under e2e/, which the source scan skips. */
export const PREPARED_MARKER_PATH = join(WEB_DIR, 'e2e/.prepared');

export function currentBuildState(): BuildState {
  return buildState({
    buildIdMtimeMs: existsSync(BUILD_ID_PATH) ? statSync(BUILD_ID_PATH).mtimeMs : null,
    newestSourceMtimeMs: newestSourceMtimeMs(),
    preparedMtimeMs: existsSync(PREPARED_MARKER_PATH) ? statSync(PREPARED_MARKER_PATH).mtimeMs : null,
    usedMarker: existsSync(USED_MARKER_PATH),
  });
}
