/**
 * The numbers a local Lighthouse run keeps (lighthouse.ts), their median over the runs, and the
 * Markdown table of the report. Pure: no server, no browser.
 */

/** Lighthouse's four category scores, 0–100. */
export type CategoryScores = {
  performance: number;
  accessibility: number;
  bestPractices: number;
  seo: number;
};

export type PageRun = {
  path: string;
  scores: CategoryScores;
  /** Largest Contentful Paint, simulated. */
  lcpMs: number;
  /** Total Blocking Time, simulated. */
  tbtMs: number;
  /** Cumulative Layout Shift. */
  cls: number;
  /** Everything the page transferred, in KB (1024 bytes). */
  transferKb: number;
};

/** The median of `values`: the middle one, or the lower middle one for an even count. */
function median(values: number[]): number {
  if (values.length === 0) throw new Error('median of no values');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
}

/** The median of each number on its own, over runs of one page. */
export function medianRun(runs: PageRun[]): PageRun {
  if (runs.length === 0) throw new Error('medianRun: no runs');
  const of = (pick: (r: PageRun) => number) => median(runs.map(pick));
  return {
    path: runs[0]!.path,
    scores: {
      performance: of((r) => r.scores.performance),
      accessibility: of((r) => r.scores.accessibility),
      bestPractices: of((r) => r.scores.bestPractices),
      seo: of((r) => r.scores.seo),
    },
    lcpMs: of((r) => r.lcpMs),
    tbtMs: of((r) => r.tbtMs),
    cls: of((r) => r.cls),
    transferKb: of((r) => r.transferKb),
  };
}

const HEADER =
  '| Page | Performance | Accessibility | Best practices | SEO | LCP (s) | TBT (ms) | CLS | KB |';
const RULE = '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |';

/** Drops trailing zeros: 2.50 → 2.5, 0.000 → 0. */
const trim = (n: number, digits: number) => String(Number(n.toFixed(digits)));

function row(r: PageRun): string {
  const cells = [
    r.path,
    Math.round(r.scores.performance),
    Math.round(r.scores.accessibility),
    Math.round(r.scores.bestPractices),
    Math.round(r.scores.seo),
    (r.lcpMs / 1000).toFixed(1),
    Math.round(r.tbtMs),
    trim(r.cls, 3),
    Math.round(r.transferKb),
  ];
  return `| ${cells.join(' | ')} |`;
}

/** One row per page, under a fixed header, headed by the run's label. */
export function markdownTable(results: PageRun[], label: string): string {
  return [`**${label}**`, '', HEADER, RULE, ...results.map(row)].join('\n');
}

/** The parts of a Lighthouse result (LHR) read here. */
export type Lhr = {
  runtimeError?: { code: string; message: string };
  categories: Record<string, { score: number | null } | undefined>;
  audits: Record<string, { numericValue?: number } | undefined>;
};

/** One run's numbers out of a Lighthouse result; throws when Lighthouse could not score the page. */
export function pageRunFromLhr(path: string, lhr: Lhr): PageRun {
  if (lhr.runtimeError)
    throw new Error(`Lighthouse on ${path}: ${lhr.runtimeError.code} ${lhr.runtimeError.message}`);
  const score = (id: string) => {
    const s = lhr.categories[id]?.score;
    if (typeof s !== 'number') throw new Error(`Lighthouse on ${path}: no ${id} score`);
    return Math.round(s * 100);
  };
  const value = (id: string) => {
    const v = lhr.audits[id]?.numericValue;
    if (typeof v !== 'number') throw new Error(`Lighthouse on ${path}: no ${id} value`);
    return v;
  };
  return {
    path,
    scores: {
      performance: score('performance'),
      accessibility: score('accessibility'),
      bestPractices: score('best-practices'),
      seo: score('seo'),
    },
    lcpMs: value('largest-contentful-paint'),
    tbtMs: value('total-blocking-time'),
    cls: value('cumulative-layout-shift'),
    transferKb: value('total-byte-weight') / 1024,
  };
}

/**
 * One stop for the server, however many paths ask for it (SIGINT, then the run that fails because
 * of it): SIGTERM, wait for the exit, SIGKILL if it did not come. Every caller gets the same
 * promise, so none goes on (and exits) before the wait and the SIGKILL are over.
 */
export function stopper(
  kill: (signal: 'SIGTERM' | 'SIGKILL') => void,
  /** Resolves true when the server exited within the grace period. */
  waitForExit: () => Promise<boolean>,
): () => Promise<void> {
  let stopping: Promise<void> | null = null;
  return () =>
    (stopping ??= (async () => {
      kill('SIGTERM');
      if (!(await waitForExit())) kill('SIGKILL');
    })());
}

/**
 * The Lighthouse CLI's arguments. `--no-enable-error-reporting` is always there: in a TTY the CLI
 * asks whether it may report crashes to Google's Sentry and remembers the answer machine-wide, and
 * this project's Lighthouse runs locally and sends nothing.
 */
export function lighthouseArgs(url: string, jsonPath: string): string[] {
  return [
    url,
    '--output=json',
    `--output-path=${jsonPath}`,
    '--chrome-flags=--headless=new',
    '--quiet',
    '--no-enable-error-reporting',
  ];
}
