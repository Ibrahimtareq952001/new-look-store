import { runChecks } from './health';

describe('runChecks', () => {
  it('all ok is ok', async () => {
    const r = await runChecks({ db: async () => 1, redis: async () => 'PONG' });
    expect(r).toEqual({ ok: true, checks: { db: 'ok', redis: 'ok' } });
  });

  it('one rejecting check is down and the rest ok', async () => {
    const r = await runChecks({
      db: async () => 1,
      redis: async () => {
        throw new Error('boom');
      },
    });
    expect(r).toEqual({ ok: false, checks: { db: 'ok', redis: 'down' } });
  });

  it('a hanging check is down after the timeout', async () => {
    const t0 = Date.now();
    const r = await runChecks({ db: () => new Promise(() => {}) }, 50);
    expect(Date.now() - t0).toBeLessThan(200);
    expect(r).toEqual({ ok: false, checks: { db: 'down' } });
  });
});
