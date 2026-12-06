import { expect, test } from 'vitest';
import { PREPARED_MARKER_PATH } from './build-freshness';
import { e2eBuildPlan } from './ensure-build';

const prepare = { args: ['run', 'e2e:prepare'] };
const build = { args: ['run', 'build'] };
const launchDay = { siteUrl: 'http://localhost:3100' };

test('a fresh build is used as it is', () => {
  expect(e2eBuildPlan('fresh')).toEqual({ steps: [], usedMarker: 'keep' });
});

test('any other build: prepare, build, and the new build is not used yet', () => {
  for (const state of ['missing', 'stale', 'unprepared', 'used'] as const)
    expect(e2eBuildPlan(state)).toEqual({ steps: [prepare, build], usedMarker: 'remove' });
});

test('a launch-day build (Lighthouse) is always made, public and on its server origin, for the build only', () => {
  // The robots meta and the canonical URL are baked into the prerendered pages; the prepare guard
  // refuses SITE_PUBLIC.
  for (const state of ['fresh', 'missing', 'used'] as const)
    expect(e2eBuildPlan(state, { launchDay }).steps).toEqual([
      prepare,
      { removeFile: PREPARED_MARKER_PATH },
      { args: ['run', 'build'], env: { SITE_PUBLIC: 'true', SITE_URL: 'http://localhost:3100' } },
    ]);
});

test('a launch-day build is never fit for an e2e run: it is marked used at once', () => {
  expect(e2eBuildPlan('fresh', { launchDay }).usedMarker).toBe('write');
});

test('a launch-day build that fails or is cut off is never fresh: the prepared marker goes before it builds', () => {
  // next build deletes .next/e2e-used when it starts and writes BUILD_ID before prerendering, so a
  // build stopped after that would look fresh; with no prepared marker it is `unprepared` instead.
  const steps = e2eBuildPlan('fresh', { launchDay }).steps;
  const forget = steps.findIndex((s) => 'removeFile' in s && s.removeFile === PREPARED_MARKER_PATH);
  const build = steps.findIndex((s) => 'args' in s && s.args[1] === 'build');
  expect(forget).toBeGreaterThan(0);
  expect(forget).toBeLessThan(build);
});

test('an e2e build keeps the prepared marker its prepare wrote', () => {
  expect(e2eBuildPlan('stale').steps.some((s) => 'removeFile' in s)).toBe(false);
});
