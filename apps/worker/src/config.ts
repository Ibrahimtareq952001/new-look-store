/** The worker's settings. Env only, so it starts the same on the server or the Mac. */
import { AI_RUNNING_LIMIT_MS } from '@newlook/core/ai';
import { s3ConfigFromEnv, type S3Config } from '@newlook/db/s3';

/**
 * The longest /cutout timeout (AI_TIMEOUT_MS) the worker accepts: the photo's running limit (3 min,
 * decision 2026-12-07) less 30 s for reading the clean copy, the colour check and storing the result.
 * A longer one would let a healthy worker's photo be failed while it still runs, and its result would
 * never land. Suggest and translate need no such check: their calls get what is left of their own
 * limit (handlers.ts, runAiJob).
 */
export const MAX_AI_TIMEOUT_MS = AI_RUNNING_LIMIT_MS.STYLE - 30_000;

export type WorkerConfig = {
  redisUrl: string;
  databaseUrl: string;
  s3: S3Config;
  /** The Python AI service, e.g. http://localhost:18080. */
  aiServiceUrl: string;
  aiToken: string;
  internalToken: string;
  siteUrl: string;
  concurrency: number;
  /** Timeout of one /cutout call, at most MAX_AI_TIMEOUT_MS. Suggest and translate use the job's own budget instead. */
  aiTimeoutMs: number;
  /** BullMQ key prefix (AI_QUEUE_PREFIX); unset is BullMQ's `bull`. The web app reads the same variable. */
  queuePrefix?: string;
};

function required(env: NodeJS.ProcessEnv, name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a whole number of at least 1`);
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const cfg: WorkerConfig = {
    redisUrl: required(env, 'REDIS_URL'),
    databaseUrl: required(env, 'DATABASE_URL'),
    s3: s3ConfigFromEnv(env),
    aiServiceUrl: (env.AI_SERVICE_URL?.trim() || 'http://localhost:18080').replace(/\/+$/, ''),
    aiToken: required(env, 'AI_TOKEN'),
    internalToken: required(env, 'INTERNAL_TOKEN'),
    siteUrl: required(env, 'SITE_URL').replace(/\/+$/, ''),
    concurrency: positiveInt(env, 'AI_CONCURRENCY', 1),
    aiTimeoutMs: positiveInt(env, 'AI_TIMEOUT_MS', 120_000),
    ...(env.AI_QUEUE_PREFIX?.trim() ? { queuePrefix: env.AI_QUEUE_PREFIX.trim() } : {}),
  };
  if (cfg.aiTimeoutMs > MAX_AI_TIMEOUT_MS)
    throw new Error(
      `AI_TIMEOUT_MS must be at most ${MAX_AI_TIMEOUT_MS} (ms): a photo has a 3-minute running limit, and the cutout must end with time left to store its result`,
    );
  if (env.NODE_ENV === 'production') {
    for (const name of ['AI_TOKEN', 'INTERNAL_TOKEN'] as const) {
      if (env[name]!.trim().startsWith('change-me')) {
        throw new Error(`${name} is still the placeholder value; set a real secret`);
      }
    }
  }
  return cfg;
}
