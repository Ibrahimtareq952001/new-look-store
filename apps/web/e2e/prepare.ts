/**
 * pnpm --filter @newlook/web e2e:prepare: the e2e data (owner, settings, demo products) before
 * `pnpm build`, so the prerendered home and catalog are built from the same rows the specs expect.
 * Playwright's globalSetup runs the same function again before the specs; it is idempotent.
 */
import { prepareData } from './global-setup';

await prepareData();
console.log('e2e data ready');
