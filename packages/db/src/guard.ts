/**
 * The e2e setup and the demo seed write fixed data: a known e2e owner and password, the test
 * WhatsApp number, demo products. They must only ever touch a database on this machine.
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function refuseUnlessDevDatabase(
  url: string | undefined,
  env: Record<string, string | undefined>,
): void {
  if (env.NODE_ENV === 'production')
    throw new Error('NODE_ENV=production: test and demo data are for development only');
  if (env.SITE_PUBLIC === 'true')
    throw new Error('SITE_PUBLIC=true: test and demo data are for development only');
  if (!url) throw new Error('DATABASE_URL is not set');
  const host = new URL(url).hostname;
  if (!LOCAL_HOSTS.has(host))
    throw new Error(`The database at "${host}" is not on this machine: refusing to write test data`);
}
