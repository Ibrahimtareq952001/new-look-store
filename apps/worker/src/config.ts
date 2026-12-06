/** The worker's settings. Env only, so it starts the same on the server or the Mac. */
import { s3ConfigFromEnv, type S3Config } from '@newlook/db/s3';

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
  /** Timeout of one /cutout call. Suggest and translate use the job's own budget instead. */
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
  if (env.NODE_ENV === 'production') {
    for (const name of ['AI_TOKEN', 'INTERNAL_TOKEN'] as const) {
      if (env[name]!.trim().startsWith('change-me')) {
        throw new Error(`${name} is still the placeholder value; set a real secret`);
      }
    }
  }
  return cfg;
}
