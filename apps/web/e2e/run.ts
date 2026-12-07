/**
 * pnpm --filter @newlook/web e2e [playwright args]: a local e2e run on a build that is newer than
 * the code and not yet used (NLK-97). Otherwise it prepares the e2e data and builds first
 * (ensure-build.ts).
 */
import { spawnSync } from 'node:child_process';
import { refuseMainDataForE2e } from '@newlook/db/guard';
import { applyE2eEnv } from './e2e-env';
import { ensureE2eBuild } from './ensure-build';

// e2e:prepare, the build and Playwright, spawned below, inherit the e2e stores (NLK-96): the build
// prerenders from newlook_e2e.
applyE2eEnv(process.env);
refuseMainDataForE2e(process.env);

ensureE2eBuild();

const r = spawnSync('pnpm', ['exec', 'playwright', 'test', ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
