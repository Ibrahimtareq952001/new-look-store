import 'server-only';
import { createWarmer, siteWavesFor, warmInWaves } from './warm';

/**
 * Visit a site page on this server and read it to the end (the render, and the new prerender it
 * starts, finish only then). SITE_URL, not the request's Host header: a browser controls that.
 * The header marks these visits, so P8 can let them past the launch password and leave them out
 * of any visit counts.
 */
async function visit(path: string): Promise<void> {
  const base = process.env.SITE_URL;
  if (!base) return;
  const res = await fetch(new URL(path, base), {
    headers: { 'x-newlook-warm': '1' },
    cache: 'no-store',
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  await res.arrayBuffer();
}

export const warmSite = createWarmer(visit, (error, path) =>
  console.warn(`warming ${path} failed:`, (error as Error).message),
);

/** After a save: the product's page first, then the lists (see siteWavesFor). */
export const warmSiteFor = (code?: string) => warmInWaves(warmSite, siteWavesFor(code));
