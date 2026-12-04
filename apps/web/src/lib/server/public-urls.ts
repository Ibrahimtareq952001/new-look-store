/**
 * SITE_URL and S3_PUBLIC_URL go into every WhatsApp link, canonical URL, sitemap and photo. In
 * production a missing or local value would ship links nobody can open, so the server refuses
 * to start. Development keeps the localhost defaults (lib/site/media.ts). A production build run
 * locally (the e2e servers) opts out with ALLOW_LOCAL_URLS=true.
 */
const NAMES = ['SITE_URL', 'S3_PUBLIC_URL'] as const;

type Env = Partial<Record<string, string | undefined>>;

function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h === '0.0.0.0' ||
    h === '::' ||
    h === '::1' ||
    /^127\./.test(h)
  );
}

function problem(name: string, value: string | undefined): string | null {
  const v = value?.trim();
  if (!v) return `${name} is not set`;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return `${name} is not a valid http(s) URL: ${v}`;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return `${name} is not a valid http(s) URL: ${v}`;
  if (isLocalHost(url.hostname)) return `${name} points to a local address: ${v}`;
  return null;
}

/** Throws one error naming every bad value, in production only. */
export function checkPublicUrls(env: Env): void {
  if (env.NODE_ENV !== 'production' || env.ALLOW_LOCAL_URLS === 'true') return;
  const problems = NAMES.map((n) => problem(n, env[n])).filter((p): p is string => p !== null);
  if (problems.length) {
    throw new Error(
      `New Look will not start in production with these public URLs:\n- ${problems.join('\n- ')}\n` +
        'Set them to the real addresses (see .env.example).',
    );
  }
}
