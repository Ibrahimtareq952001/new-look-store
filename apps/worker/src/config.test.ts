import { loadConfig } from './config';

const env = {
  REDIS_URL: 'redis://localhost:16379',
  DATABASE_URL: 'postgresql://x@localhost/x',
  AI_TOKEN: 'a-real-token',
  INTERNAL_TOKEN: 'another-real-token',
  SITE_URL: 'http://localhost:3000/',
};

describe('loadConfig', () => {
  it('reads env only and applies the defaults', () => {
    const c = loadConfig(env);
    expect(c).toMatchObject({
      aiServiceUrl: 'http://localhost:18080',
      siteUrl: 'http://localhost:3000',
      concurrency: 1,
      aiTimeoutMs: 120_000,
    });
    expect(loadConfig({ ...env, AI_CONCURRENCY: '2', AI_TIMEOUT_MS: '5000' })).toMatchObject({
      concurrency: 2,
      aiTimeoutMs: 5000,
    });
  });

  it('takes a queue prefix, so the e2e worker never shares jobs with a dev worker', () => {
    expect(loadConfig(env).queuePrefix).toBeUndefined();
    expect(loadConfig({ ...env, AI_QUEUE_PREFIX: ' e2e ' }).queuePrefix).toBe('e2e');
  });

  it('refuses a missing setting and a bad concurrency', () => {
    expect(() => loadConfig({ ...env, AI_TOKEN: '' })).toThrow(/AI_TOKEN/);
    expect(() => loadConfig({ ...env, AI_CONCURRENCY: '0' })).toThrow(/AI_CONCURRENCY/);
  });

  it('in production refuses a change-me token', () => {
    const prod = { ...env, NODE_ENV: 'production' };
    expect(() => loadConfig({ ...prod, AI_TOKEN: 'change-me-ai' })).toThrow(/AI_TOKEN/);
    expect(() => loadConfig({ ...prod, INTERNAL_TOKEN: 'change-me' })).toThrow(/INTERNAL_TOKEN/);
    expect(() => loadConfig(prod)).not.toThrow();
    // Outside production the placeholder is fine (local dev).
    expect(() => loadConfig({ ...env, AI_TOKEN: 'change-me-ai' })).not.toThrow();
  });
});
