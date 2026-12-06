/**
 * Warming the site after an admin save (decision 2026-12-04, Ibrahim).
 *
 * Next 16.5 serves the first visit to a prerendered page after updateTag() from the data saved
 * with the old prerender, and only the visit after that gets the new data (a new prerender is
 * made in the background). So right after a save the server visits the pages itself: it uses
 * up the stale render, and the next customer gets the new one. Pages not on this list (a filter
 * such as /collection?size=42) can still show the old state to their first visitor.
 * Product pages no longer depend on this: they resume a fallback shell whose saved data the
 * patched Next now drops once a tag expires (ADR 0005, NLK-66).
 */
import { OCCASIONS } from '@newlook/core';
import { localePath } from './paths';
import { routing } from '@/i18n/routing';

/** The prerendered pages a product change can show on, in both languages. */
export function sitePagesFor(code?: string): string[] {
  const bare = [
    '/',
    '/collection',
    ...OCCASIONS.map((o) => `/collection/${o.slug}`),
    ...(code ? [`/p/${code}`] : []),
  ];
  return routing.locales.flatMap((locale) => bare.map((path) => localePath(locale, path)));
}

/**
 * The same pages in waves: the product's own page first and alone, then the lists. The customer
 * who checks a size opens the product page, and fourteen renders at once made that one take 2 s
 * instead of 0.3 s (measured in the e2e, 2026-12-05). Without a code there are only the lists.
 */
export function siteWavesFor(code?: string): string[][] {
  const lists = sitePagesFor();
  return code ? [sitePagesFor(code).filter((p) => !lists.includes(p)), lists] : [lists];
}

/** Warm each wave after the one before it is done. Never rejects (the warmer doesn't). */
export async function warmInWaves(
  warm: (paths: string[]) => Promise<void>,
  waves: string[][],
): Promise<void> {
  for (const wave of waves) await warm(wave);
}

/**
 * At most one run at a time. Saves that come while a run is going on are merged into one more
 * run, which starts when it ends: ten quick taps cost two runs, not ten. The promise resolves
 * when a run that started after this call is done. It never rejects: warming is a nicety, and
 * a failed visit must not fail the save.
 */
export function createWarmer(
  visit: (path: string) => Promise<void>,
  onError: (error: unknown, path: string) => void = () => {},
): (paths: string[]) => Promise<void> {
  let running: Promise<void> | null = null;
  let next: { paths: Set<string>; done: Promise<void> } | null = null;

  const run = (paths: Set<string>) =>
    Promise.all([...paths].map((path) => visit(path).catch((error: unknown) => onError(error, path)))).then(
      () => undefined,
    );

  const warm = (paths: string[]): Promise<void> => {
    if (!running) {
      running = run(new Set(paths)).finally(() => {
        running = null;
      });
      return running;
    }
    if (!next) {
      const batch = { paths: new Set<string>(), done: Promise.resolve() };
      batch.done = running.then(() => {
        next = null;
        return warm([...batch.paths]);
      });
      next = batch;
    }
    for (const p of paths) next.paths.add(p);
    return next.done;
  };
  return warm;
}
