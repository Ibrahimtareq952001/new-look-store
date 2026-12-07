import { expect, test, vi } from 'vitest';
import { type PageRun, lighthouseArgs, markdownTable, medianRun, stopper } from './lighthouse-lib';

const run = (performance: number, lcpMs: number): PageRun => ({
  path: '/',
  scores: { performance, accessibility: 100, bestPractices: 96, seo: 100 },
  lcpMs,
  tbtMs: 10,
  cls: 0,
  transferKb: 300,
});

test('takes the median of each number on its own', () => {
  const m = medianRun([run(90, 2500), run(70, 1800), run(80, 3000)]);
  expect(m.scores.performance).toBe(80);
  expect(m.lcpMs).toBe(2500);
});

test('the table has one row per page, under a fixed header', () => {
  const t = markdownTable([run(80, 2500)], 'baseline');
  expect(t).toContain(
    '| Page | Performance | Accessibility | Best practices | SEO | LCP (s) | TBT (ms) | CLS | KB |',
  );
  expect(t).toContain('| / | 80 | 100 | 96 | 100 | 2.5 | 10 | 0 | 300 |');
});

/** An exit wait the test settles by hand: `settle(true)` means the server stopped in time. */
function manualWait() {
  let settle!: (exited: boolean) => void;
  const wait = vi.fn(() => new Promise<boolean>((r) => (settle = r)));
  return { wait, settle: (exited: boolean) => settle(exited) };
}

test('stopping twice (SIGINT, then the failing run) shares one wait and one SIGKILL', async () => {
  const kill = vi.fn();
  const { wait, settle } = manualWait();
  const stop = stopper(kill, wait);
  const first = stop();
  const second = stop();
  expect(second).toBe(first);
  let secondDone = false;
  void second.then(() => (secondDone = true));
  await Promise.resolve();
  // The second caller must not go on (and exit) before the grace period ends.
  expect(secondDone).toBe(false);
  settle(false);
  await Promise.all([first, second]);
  expect(kill.mock.calls).toEqual([['SIGTERM'], ['SIGKILL']]);
  expect(wait).toHaveBeenCalledOnce();
});

test('no SIGKILL when the server stops within the grace period', async () => {
  const kill = vi.fn();
  const stop = stopper(kill, async () => true);
  await stop();
  await stop();
  expect(kill.mock.calls).toEqual([['SIGTERM']]);
});

test('lighthouse never reports errors to Sentry, and keeps its other flags', () => {
  const args = lighthouseArgs('http://localhost:1/', '/tmp/x.json');
  expect(args).toContain('--no-enable-error-reporting');
  expect(args).toEqual(
    expect.arrayContaining([
      'http://localhost:1/',
      '--output=json',
      '--output-path=/tmp/x.json',
      '--chrome-flags=--headless=new',
      '--quiet',
    ]),
  );
});
