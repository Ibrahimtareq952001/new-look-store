import { checkPublicUrls } from './lib/server/public-urls';
import { imageConcurrency } from './lib/admin/limit';

/**
 * The start-up checks, on the Node.js server only. instrumentation.ts imports this module inside
 * its NEXT_RUNTIME === 'nodejs' branch, so the Edge bundle never holds process.exit (NLK-117).
 */
export function checkStartup(): void {
  try {
    checkPublicUrls(process.env);
    imageConcurrency(process.env);
  } catch (error) {
    console.error(`\n${(error as Error).message}\n`);
    process.exit(1);
  }
}
