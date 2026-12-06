/**
 * pnpm --filter @newlook/web e2e:prepare: the e2e data (owner, settings, demo products) before
 * `pnpm build`, so the prerendered home and catalog are built from the same rows the specs expect.
 * Playwright's globalSetup runs the same function again before the specs; it is idempotent.
 */
import { writeFileSync } from 'node:fs';
import { refuseMainDataForE2e } from '@newlook/db/guard';
import { PREPARED_MARKER_PATH } from './build-freshness';
import { applyE2eEnv } from './e2e-env';
import { prepareData } from './global-setup';

applyE2eEnv(process.env);
refuseMainDataForE2e(process.env);

await prepareData();
// A build counts for e2e only if it was made after this (NLK-97).
writeFileSync(PREPARED_MARKER_PATH, new Date().toISOString());
console.log('e2e data ready');
