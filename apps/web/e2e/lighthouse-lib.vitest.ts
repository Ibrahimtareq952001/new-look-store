import { expect, test } from 'vitest';
import { type PageRun, markdownTable, medianRun } from './lighthouse-lib';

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
