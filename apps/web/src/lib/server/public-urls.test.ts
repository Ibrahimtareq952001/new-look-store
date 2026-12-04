import { checkPublicUrls } from './public-urls';

const good = { SITE_URL: 'https://newlook.example', S3_PUBLIC_URL: 'https://newlook.example/media' };

describe('checkPublicUrls', () => {
  test('production with real URLs starts', () => {
    expect(() => checkPublicUrls({ NODE_ENV: 'production', ...good })).not.toThrow();
  });

  test('production refuses a missing SITE_URL or S3_PUBLIC_URL, naming it', () => {
    expect(() => checkPublicUrls({ NODE_ENV: 'production', S3_PUBLIC_URL: good.S3_PUBLIC_URL })).toThrow(
      /SITE_URL is not set/,
    );
    expect(() =>
      checkPublicUrls({ NODE_ENV: 'production', SITE_URL: good.SITE_URL, S3_PUBLIC_URL: ' ' }),
    ).toThrow(/S3_PUBLIC_URL is not set/);
  });

  test('production refuses a local address', () => {
    for (const local of [
      'http://localhost:3000',
      'http://127.0.0.1',
      'http://[::1]:3000',
      'http://0.0.0.0:3000',
      'http://shop.localhost',
      'HTTP://LOCALHOST',
    ]) {
      expect(() => checkPublicUrls({ NODE_ENV: 'production', ...good, SITE_URL: local }), local).toThrow(
        /SITE_URL points to a local address/,
      );
    }
    expect(() =>
      checkPublicUrls({ NODE_ENV: 'production', ...good, S3_PUBLIC_URL: 'http://localhost:8333/public' }),
    ).toThrow(/S3_PUBLIC_URL points to a local address/);
  });

  test('production refuses something that is not a URL', () => {
    expect(() => checkPublicUrls({ NODE_ENV: 'production', ...good, SITE_URL: 'newlook.example' })).toThrow(
      /SITE_URL is not a valid http\(s\) URL/,
    );
  });

  test('one error lists every problem', () => {
    expect(() => checkPublicUrls({ NODE_ENV: 'production' })).toThrow(/SITE_URL[\s\S]*S3_PUBLIC_URL/);
  });

  test('development keeps the localhost defaults', () => {
    expect(() => checkPublicUrls({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => checkPublicUrls({})).not.toThrow();
  });

  test('a local production run (e2e) can opt out with ALLOW_LOCAL_URLS=true', () => {
    expect(() =>
      checkPublicUrls({
        NODE_ENV: 'production',
        ALLOW_LOCAL_URLS: 'true',
        SITE_URL: 'http://localhost:3100',
      }),
    ).not.toThrow();
  });
});
