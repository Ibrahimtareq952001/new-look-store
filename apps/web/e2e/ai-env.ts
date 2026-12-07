/**
 * The e2e AI setup (P6), shared by playwright.config.ts, the stub and the specs. Test-only values:
 * never real secrets, and none starts with "change-me", which a production server refuses.
 */
export const E2E_AI_PORT = Number(process.env.E2E_AI_PORT ?? 3199);
export const E2E_AI_URL = `http://127.0.0.1:${E2E_AI_PORT}`;
/** Worker → stub. */
export const E2E_AI_TOKEN = 'e2e-ai-token';
/** Worker → the e2e web server's /api/internal/site-changed. */
export const E2E_INTERNAL_TOKEN = 'e2e-internal-token';
/**
 * The e2e web servers and the e2e worker queue under this BullMQ prefix (AI_QUEUE_PREFIX), so a
 * dev worker (default prefix `bull`) never takes an e2e job, and the e2e worker never takes a dev one.
 */
export const E2E_QUEUE_PREFIX = 'e2e';
/**
 * The second e2e web server (the SITE_PUBLIC one) queues under this prefix, which no worker serves:
 * its `<prefix>:worker-alive` heartbeat is never there, so on it every AI button meets a worker
 * that is down (admin-ai-down.spec.ts, decision 2026-12-07), while the e2e worker keeps running for
 * the first server's specs. Its own specs (sitemap, robots) queue nothing.
 */
export const E2E_NO_WORKER_PREFIX = 'e2e-no-worker';
/**
 * How long a spec waits on an AI job (a poll, or a toHaveValue/toBeVisible that ends with one): the
 * worker runs one job at a time, after the photos the specs beside it uploaded. A longer wait
 * that is already in a spec (a photo through the whole pipeline) stays as it is.
 */
export const E2E_AI_WAIT_MS = 60_000;
