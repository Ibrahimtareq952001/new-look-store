/**
 * A build fit for a local e2e run (NLK-97): newer than the code, made right after e2e:prepare and
 * not yet used. Otherwise it prepares the e2e data and builds first.
 *
 * `fresh` means built after an e2e:prepare (the prerendered pages hold the demo rows) and not used
 * since, so it skips both. Any other state runs prepare, then build.
 *
 * The caller applies the e2e env first (applyE2eEnv, refuseMainDataForE2e): prepare and the build,
 * spawned here, inherit it, so the build prerenders from newlook_e2e (NLK-96).
 */
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import {
  type BuildState,
  PREPARED_MARKER_PATH,
  USED_MARKER_PATH,
  currentBuildState,
} from './build-freshness';

const WHY = {
  missing: 'there is no build: building',
  stale: 'build is older than the code: rebuilding',
  unprepared: 'build was not made right after e2e:prepare: rebuilding',
  used: 'build was already used by an e2e or Lighthouse run: rebuilding',
} as const;

/** A pnpm command, or a file to delete. */
export type BuildStep = { args: string[]; env?: Record<string, string> } | { removeFile: string };

export type BuildOptions = {
  /**
   * A launch-day build, for Lighthouse: SITE_PUBLIC=true, so no page is noindex, and SITE_URL is the
   * server it is measured on, so the canonical links point at the page. Both are baked into the
   * prerendered pages, so a server started with them is not enough.
   */
  launchDay?: { siteUrl: string };
};

/** What to run for a build in `state`, and what to do with the used marker afterwards. */
export function e2eBuildPlan(
  state: BuildState,
  opts: BuildOptions = {},
): { steps: BuildStep[]; usedMarker: 'keep' | 'remove' | 'write' } {
  const prepare = { args: ['run', 'e2e:prepare'] };
  // Always built: no e2e build is a launch-day one. The prepare guard refuses SITE_PUBLIC=true, so
  // only the build gets it; and the build is never fit for an e2e run (site-seo expects noindex).
  // next build deletes .next/e2e-used when it starts and writes BUILD_ID before it prerenders: a
  // launch-day build that fails or is cut off there would look fresh. Without the prepared marker
  // it is `unprepared`, complete or not.
  if (opts.launchDay)
    return {
      steps: [
        prepare,
        { removeFile: PREPARED_MARKER_PATH },
        { args: ['run', 'build'], env: { SITE_PUBLIC: 'true', SITE_URL: opts.launchDay.siteUrl } },
      ],
      usedMarker: 'write',
    };
  if (state === 'fresh') return { steps: [], usedMarker: 'keep' };
  return { steps: [prepare, { args: ['run', 'build'] }], usedMarker: 'remove' };
}

function run(step: BuildStep) {
  if ('removeFile' in step) return rmSync(step.removeFile, { force: true });
  const r = spawnSync('pnpm', step.args, { stdio: 'inherit', env: { ...process.env, ...step.env } });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

export function ensureE2eBuild(opts: BuildOptions = {}): void {
  const state = currentBuildState();
  const plan = e2eBuildPlan(state, opts);
  if (plan.steps.length === 0) return;
  console.log(
    opts.launchDay
      ? `e2e: a launch-day build (SITE_PUBLIC=true, SITE_URL=${opts.launchDay.siteUrl}): preparing and building`
      : `e2e: ${WHY[state as keyof typeof WHY]}`,
  );
  const t0 = Date.now();
  for (const step of plan.steps) run(step);
  if (plan.usedMarker === 'remove') rmSync(USED_MARKER_PATH, { force: true });
  if (plan.usedMarker === 'write') writeFileSync(USED_MARKER_PATH, new Date().toISOString());
  console.log(`e2e: prepare + build took ${Math.round((Date.now() - t0) / 1000)} s`);
}
