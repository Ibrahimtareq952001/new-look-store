import { describe, expect, it } from 'vitest';
import { refuseUnlessDevDatabase } from './guard';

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
