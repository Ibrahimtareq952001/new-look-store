import { PHASE_PRODUCTION_BUILD } from 'next/constants';
import { checkPublicUrls } from './lib/server/public-urls';
import { imageConcurrency } from './lib/admin/limit';

/**
 * Runs once when the server starts. Production with a local or missing SITE_URL / S3_PUBLIC_URL
 * stops here with the reason, instead of serving links nobody can open (or a 500 on every page).
 * So does a bad IMAGE_CONCURRENCY, instead of failing on the first photo upload.
 */
export function register() {
  if (process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD || process.env.NEXT_RUNTIME !== 'nodejs') return;
  try {
    checkPublicUrls(process.env);
    imageConcurrency(process.env);
  } catch (error) {
    console.error(`\n${(error as Error).message}\n`);
    process.exit(1);
  }
}
