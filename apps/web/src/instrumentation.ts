import { PHASE_PRODUCTION_BUILD } from 'next/constants';

/**
 * Runs once when the server starts. Production with a local or missing SITE_URL / S3_PUBLIC_URL
 * stops here with the reason, instead of serving links nobody can open (or a 500 on every page).
 * So does a bad IMAGE_CONCURRENCY, instead of failing on the first photo upload.
 *
 * Next also compiles this file for the Edge runtime. The check and its process.exit live in
 * instrumentation-node.ts, imported only in the `nodejs` branch, so they stay out of that bundle.
 */
export async function register() {
  if (process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return;
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { checkStartup } = await import('./instrumentation-node');
    checkStartup();
  }
}
