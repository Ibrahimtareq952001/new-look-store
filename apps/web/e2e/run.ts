/**
 * pnpm --filter @newlook/web e2e [playwright args]: a local e2e run on a build that is newer than
 * the code and not yet used (NLK-97). Otherwise it prepares the e2e data and builds first.
 *
 * `fresh` means built after an e2e:prepare (the prerendered pages hold the demo rows) and not used
 * since, so it skips both. Any other state runs prepare, then build.
 */
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { refuseMainDataForE2e } from '@newlook/db/guard';
import { USED_MARKER_PATH, currentBuildState } from './build-freshness';
import { applyE2eEnv } from './e2e-env';

// e2e:prepare, the build and Playwright, spawned below, inherit the e2e stores (NLK-96): the build
// prerenders from newlook_e2e.
applyE2eEnv(process.env);
refuseMainDataForE2e(process.env);

const WHY = {
  missing: 'there is no build: building',
  stale: 'build is older than the code: rebuilding',
  unprepared: 'build was not made right after e2e:prepare: rebuilding',
  used: 'build was already used by an e2e run: rebuilding',
} as const;

function run(args: string[]) {
  const r = spawnSync('pnpm', args, { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const state = currentBuildState();
if (state !== 'fresh') {
  console.log(`e2e: ${WHY[state]}`);
  const t0 = Date.now();
  run(['run', 'e2e:prepare']);
  run(['run', 'build']);
  rmSync(USED_MARKER_PATH, { force: true });
  console.log(`e2e: prepare + build took ${Math.round((Date.now() - t0) / 1000)} s`);
}

const r = spawnSync('pnpm', ['exec', 'playwright', 'test', ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
