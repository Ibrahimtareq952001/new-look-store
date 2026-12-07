import { describe, expect, it } from 'vitest';
import { isCi, refuseMainDataForE2e, refuseUnlessDevDatabase, withDatabase } from './guard';

describe('refuseUnlessDevDatabase', () => {
  const local = 'postgresql://newlook:newlook@localhost:15432/newlook';
  it('allows a database on this machine', () => {
    expect(() => refuseUnlessDevDatabase(local, {})).not.toThrow();
    expect(() => refuseUnlessDevDatabase('postgresql://u:p@127.0.0.1:5432/x', {})).not.toThrow();
  });
  it('refuses any other host, such as the production compose network', () => {
    expect(() => refuseUnlessDevDatabase('postgresql://u:p@postgres:5432/newlook', {})).toThrow(
      /not on this machine/,
    );
    expect(() => refuseUnlessDevDatabase('postgresql://u:p@db.example.com/newlook', {})).toThrow();
  });
  it('refuses in production or once the site is public, even on localhost', () => {
    expect(() => refuseUnlessDevDatabase(local, { NODE_ENV: 'production' })).toThrow(/production/);
    expect(() => refuseUnlessDevDatabase(local, { SITE_PUBLIC: 'true' })).toThrow(/SITE_PUBLIC/);
  });
  it('refuses when there is no database URL', () => {
    expect(() => refuseUnlessDevDatabase(undefined, {})).toThrow();
  });
});

describe('refuseMainDataForE2e', () => {
  const e2e = {
    DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook_e2e',
    S3_BUCKET_ORIGINALS: 'newlook-e2e-originals',
    S3_BUCKET_PUBLIC: 'newlook-e2e-public',
    REDIS_URL: 'redis://localhost:16379/1',
  };
  it('allows the e2e database, buckets and Redis database', () => {
    expect(() => refuseMainDataForE2e(e2e)).not.toThrow();
  });
  it('refuses the shop database', () => {
    expect(() =>
      refuseMainDataForE2e({ ...e2e, DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook' }),
    ).toThrow(/"newlook".*newlook_e2e/);
  });
  it('refuses the shop buckets', () => {
    expect(() => refuseMainDataForE2e({ ...e2e, S3_BUCKET_ORIGINALS: 'originals' })).toThrow(
      /"originals".*newlook-e2e-originals/,
    );
    expect(() => refuseMainDataForE2e({ ...e2e, S3_BUCKET_PUBLIC: 'public' })).toThrow(
      /"public".*newlook-e2e-public/,
    );
  });
  it('refuses Redis database 0, named or not', () => {
    expect(() => refuseMainDataForE2e({ ...e2e, REDIS_URL: 'redis://localhost:16379' })).toThrow(/Redis/);
    expect(() => refuseMainDataForE2e({ ...e2e, REDIS_URL: 'redis://localhost:16379/0' })).toThrow(/Redis/);
  });
  it('refuses when DATABASE_URL is missing', () => {
    expect(() => refuseMainDataForE2e({ ...e2e, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });
  it('lets CI run on its own throwaway services', () => {
    const ci = { CI: 'true', DATABASE_URL: 'postgresql://newlook:newlook@localhost:5432/newlook' };
    expect(() => refuseMainDataForE2e(ci)).not.toThrow();
    expect(() => refuseMainDataForE2e({ ...ci, CI: 'false' })).toThrow();
  });
  it('refuses the local dev ports even with CI set', () => {
    const ci = { CI: 'true', DATABASE_URL: 'postgresql://newlook:newlook@localhost:5432/newlook' };
    expect(() =>
      refuseMainDataForE2e({ ...ci, DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook' }),
    ).toThrow(/CI.*15432/);
    expect(() => refuseMainDataForE2e({ ...ci, REDIS_URL: 'redis://localhost:16379' })).toThrow(/CI.*16379/);
  });
  it('lets CI run with the exact ci.yml values', () => {
    expect(() =>
      refuseMainDataForE2e({
        CI: 'true',
        DATABASE_URL: 'postgresql://newlook:newlook@localhost:5432/newlook',
        REDIS_URL: 'redis://localhost:6379',
      }),
    ).not.toThrow();
  });
  it('keeps the password out of the CI refusal', () => {
    expect(() =>
      refuseMainDataForE2e({ CI: '1', DATABASE_URL: 'postgresql://newlook:newlook@localhost:15432/newlook' }),
    ).toThrow(expect.objectContaining({ message: expect.not.stringContaining('newlook:newlook@') }));
  });
  it('never prints the connection string', () => {
    const url = 'postgresql://newlook:s3cret-pw@localhost:15432/newlook';
    expect(() => refuseMainDataForE2e({ ...e2e, DATABASE_URL: url })).toThrow(
      expect.objectContaining({ message: expect.not.stringMatching(/s3cret-pw|postgresql:/) }),
    );
  });
});

describe('refuseMainDataForE2e with a URL that does not parse', () => {
  it('names the variable and keeps the URL out of the error', () => {
    const err = (() => {
      try {
        refuseMainDataForE2e({ DATABASE_URL: 'postgresql://newlook:s3cret-pw@local host:15432/newlook' });
      } catch (e) {
        return e as Error & { input?: string };
      }
    })();
    expect(err?.message).toMatch(/DATABASE_URL is not a valid URL/);
    expect(JSON.stringify({ ...err, message: err?.message })).not.toMatch(/s3cret-pw/);
  });
});

describe('isCi', () => {
  it('is true when CI is set to anything but false or 0', () => {
    expect(isCi({ CI: 'true' })).toBe(true);
    expect(isCi({ CI: '1' })).toBe(true);
    expect(isCi({ CI: 'false' })).toBe(false);
    expect(isCi({ CI: '0' })).toBe(false);
    expect(isCi({ CI: '' })).toBe(false);
    expect(isCi({})).toBe(false);
  });
});

describe('withDatabase', () => {
  it('changes only the database: user, password, host, port and query stay', () => {
    expect(withDatabase('postgresql://u:p@localhost:15432/newlook?sslmode=disable', 'newlook_e2e')).toBe(
      'postgresql://u:p@localhost:15432/newlook_e2e?sslmode=disable',
    );
  });
  it('sets a Redis database, with or without one in the URL', () => {
    expect(withDatabase('redis://localhost:16379', '1')).toBe('redis://localhost:16379/1');
    expect(withDatabase('redis://:pw@localhost:16379/0', '1')).toBe('redis://:pw@localhost:16379/1');
  });
  it('keeps a URL that does not parse out of its error', () => {
    expect(() => withDatabase('postgresql://u:s3cret-pw@local host/x', 'y')).toThrow(
      expect.objectContaining({ message: expect.not.stringMatching(/s3cret-pw/) }),
    );
  });
});
