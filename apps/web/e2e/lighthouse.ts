/**
 * pnpm --filter @newlook/web lighthouse [--runs 3] [--pages /,/collection,/p/NL-0001,/en]
 *   [--label baseline] [--out docs/quality/lighthouse-<date>.md]
 *
 * Lighthouse on mobile, measured on this machine, against the e2e build on the e2e stores
 * (newlook_e2e, never the shop's data). Lighthouse's default config: mobile form factor, simulated
 * slow 4G. Each page runs `--runs` times; the report keeps the median of each number. The raw JSON
 * goes to apps/web/lighthouse/ (git-ignored). No score fails anything: it measures, it does not gate.
 *
 * The real phone on the real server is NLK-48 (P8).
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { refuseMainDataForE2e } from '@newlook/db/guard';
import { USED_MARKER_PATH } from './build-freshness';
import { E2E_PORT, applyE2eEnv, e2eOrigin } from './e2e-env';
import { ensureE2eBuild } from './ensure-build';
import { type Lhr, type PageRun, markdownTable, medianRun, pageRunFromLhr, stopper } from './lighthouse-lib';
import { serveSpec } from './serve';

// Prepare, the build and the server, spawned below, inherit the e2e stores (NLK-96).
applyE2eEnv(process.env);
refuseMainDataForE2e(process.env);

const WEB_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(WEB_DIR, '../..');
const RAW_DIR = join(WEB_DIR, 'lighthouse');
const LIGHTHOUSE_BIN = join(WEB_DIR, 'node_modules/.bin/lighthouse');
const ORIGIN = e2eOrigin(E2E_PORT);

const today = (() => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
})();

const { values: args } = parseArgs({
  options: {
    runs: { type: 'string', default: '3' },
    pages: { type: 'string', default: '/,/collection,/p/NL-0001,/en' },
    label: { type: 'string', default: 'baseline' },
    out: { type: 'string', default: `docs/quality/lighthouse-${today}.md` },
  },
});
const runs = Number(args.runs);
if (!Number.isInteger(runs) || runs < 1)
  throw new Error(`--runs must be a whole number from 1: "${args.runs}"`);
const pages = args.pages
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);
if (pages.some((p) => !p.startsWith('/')))
  throw new Error(`--pages are paths that start with "/": "${args.pages}"`);
const outPath = isAbsolute(args.out) ? args.out : join(REPO_ROOT, args.out);

const chromePath = process.env.PW_CHROME_PATH ?? chromium.executablePath();
if (!existsSync(chromePath))
  throw new Error(
    `lighthouse: no Chrome at ${chromePath}: install Playwright's chromium, or set PW_CHROME_PATH`,
  );

const lighthouseVersion = (createRequire(import.meta.url)('lighthouse/package.json') as { version: string })
  .version;

/** Does anything answer on the origin? A refused connection is a free port; anything else is not. */
async function somethingAnswers(url: string): Promise<boolean> {
  try {
    await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
    return true;
  } catch (e) {
    // A timeout means something holds the port without answering: not free either.
    return (e as Error).name === 'TimeoutError';
  }
}

/** `uptime`'s load averages (1, 5 and 15 minutes). */
function loadAverage(): string {
  const out = execFileSync('uptime').toString().trim();
  return out.match(/load averages?: (.*)$/)?.[1]?.replace(/,? +/g, ', ') ?? out;
}

let server: ChildProcess | null = null;
/** The server's stop, once it is started; until then there is nothing to stop. */
let stop: () => Promise<void> = async () => {};
const stopServer = () => stop();
/** The exit code of the signal that stopped this run, if one did. */
let signalExit: number | null = null;
/** The Lighthouse CLI run in progress, if any. */
let lighthouseChild: ChildProcess | null = null;

const groupAlive = (pgid: number) => {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Signals the whole group; one that is already gone (ESRCH) is not an error to report. */
function killGroup(pgid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pgid, signal);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e;
  }
}

/**
 * Stops the server's whole process group: pnpm does not pass SIGTERM on to `next start`, so
 * killing pnpm alone would leave next listening. SIGKILL after a 5 s grace period. Memoised
 * (stopper): a SIGINT and the run it makes fail both wait for the same SIGKILL.
 */
function serverStopper(pgid: number): () => Promise<void> {
  return stopper(
    (signal) => {
      if (signal === 'SIGKILL') console.log('lighthouse: the server did not stop on SIGTERM: SIGKILL');
      killGroup(pgid, signal);
    },
    async () => {
      const deadline = Date.now() + 5000;
      while (groupAlive(pgid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
      return !groupAlive(pgid);
    },
  );
}

const SIGNAL_EXIT = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;
for (const signal of Object.keys(SIGNAL_EXIT) as (keyof typeof SIGNAL_EXIT)[])
  process.on(signal, () => {
    signalExit = SIGNAL_EXIT[signal];
    // The Lighthouse run in progress closes its Chrome on SIGINT; a signal sent to this process
    // alone (not the terminal's whole group) would otherwise leave both running.
    lighthouseChild?.kill('SIGINT');
    void stopServer().finally(() => process.exit(SIGNAL_EXIT[signal]));
  });

async function waitForServer(url: string, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!server || server.exitCode !== null || server.signalCode !== null)
      throw new Error('lighthouse: the server stopped before it answered');
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (res.status === 200) return;
    } catch {
      // Not up yet.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`lighthouse: ${url} did not answer 200 within ${timeoutMs / 1000} s`);
}

/** One Lighthouse run of `url` in a fresh headless Chrome, its JSON written to `jsonPath`. */
function lighthouseRun(url: string, jsonPath: string): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(
      LIGHTHOUSE_BIN,
      [url, '--output=json', `--output-path=${jsonPath}`, '--chrome-flags=--headless=new', '--quiet'],
      { stdio: 'inherit', env: { ...process.env, CHROME_PATH: chromePath } },
    );
    lighthouseChild = child;
    child.on('error', fail);
    child.on('exit', (code) => {
      lighthouseChild = null;
      if (code === 0) done();
      else fail(new Error(`lighthouse exited with ${code} on ${url}`));
    });
  });
}

const slug = (path: string) => path.replace(/^\/+|\/+$/g, '').replace(/[^A-Za-z0-9]+/g, '-') || 'home';

async function main(): Promise<void> {
  if (await somethingAnswers(ORIGIN))
    throw new Error(`port ${E2E_PORT} is in use (${ORIGIN} answers): stop it first`);

  // Launch-day pages: without SITE_PUBLIC every page is noindex and the SEO score is not the real one
  // (pre-flight ruling F4). The robots meta and the canonical URL are baked in at build time, so the
  // build gets SITE_PUBLIC and this server's SITE_URL too.
  ensureE2eBuild({ launchDay: { siteUrl: ORIGIN } });
  // The server writes pages to disk (ADR 0005): the next e2e run must not reuse this build (NLK-97).
  writeFileSync(USED_MARKER_PATH, new Date().toISOString());

  const spec = serveSpec({ ...process.env, SITE_PUBLIC: 'true', SITE_URL: ORIGIN });
  console.log(`lighthouse: serving the e2e build on ${ORIGIN} (SITE_PUBLIC=true)`);
  server = spawn(spec.command, spec.args, {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: spec.env as NodeJS.ProcessEnv,
    // Its own process group, so stopServer reaches next start too.
    detached: true,
  });
  if (server.pid) stop = serverStopper(server.pid);
  await waitForServer(`${ORIGIN}/admin/login`);

  for (const path of pages) {
    const res = await fetch(ORIGIN + path, { signal: AbortSignal.timeout(30_000) });
    const html = await res.text();
    if (res.status !== 200) throw new Error(`lighthouse: warm-up of ${path} answered ${res.status}`);
    if (/<meta name="robots" content="[^"]*noindex/.test(html))
      throw new Error(`lighthouse: ${path} is still noindex: the SEO score would not be the launch-day one`);
  }

  mkdirSync(RAW_DIR, { recursive: true });
  const loadBefore = loadAverage();
  const t0 = Date.now();
  const results: PageRun[] = [];
  let sample: Lhr & { configSettings?: Record<string, unknown>; environment?: { hostUserAgent?: string } } = {
    categories: {},
    audits: {},
  };
  for (const path of pages) {
    const pageRuns: PageRun[] = [];
    for (let i = 1; i <= runs; i++) {
      const jsonPath = join(RAW_DIR, `${today}-${slug(args.label)}-${slug(path)}-${i}.json`);
      console.log(`lighthouse: ${path} run ${i} of ${runs}`);
      await lighthouseRun(ORIGIN + path, jsonPath);
      sample = JSON.parse(readFileSync(jsonPath, 'utf8')) as typeof sample;
      pageRuns.push(pageRunFromLhr(path, sample));
    }
    results.push(medianRun(pageRuns));
  }
  const minutes = ((Date.now() - t0) / 60_000).toFixed(1);
  const loadAfter = loadAverage();

  await stopServer();

  const table = markdownTable(results, args.label);
  const throttling = sample.configSettings?.throttling as
    { rttMs?: number; throughputKbps?: number; cpuSlowdownMultiplier?: number } | undefined;
  const chrome =
    sample.environment?.hostUserAgent?.match(/(?:HeadlessChrome|Chrome)\/[\d.]+/)?.[0] ?? 'Chrome';
  const report = [
    `# Lighthouse, mobile, local: ${args.label}`,
    '',
    `- Label: ${args.label}`,
    `- Date: ${today}`,
    `- Machine: the local Mac, not a phone and not the server. Lighthouse ${lighthouseVersion}, default config: mobile form factor, simulated slow 4G` +
      (throttling
        ? ` (${throttling.rttMs} ms RTT, ${Math.round((throttling.throughputKbps ?? 0) / 102.4) / 10} Mbps, ${throttling.cpuSlowdownMultiplier}× CPU slowdown)`
        : '') +
      `, in ${chrome} (Playwright's Chrome for Testing).`,
    `- Load average (\`uptime\`, 1/5/15 min): ${loadBefore} when the runs started, ${loadAfter} when they ended. The runs took ${minutes} min.`,
    `- Runs: ${runs} per page, after one warm-up visit per page; each number is the median of its own runs.`,
    `- Server: the e2e build (\`next start\`, data from newlook_e2e) on ${ORIGIN}, built and served with \`SITE_PUBLIC=true\` and \`SITE_URL=${ORIGIN}\`: without SITE_PUBLIC every page is noindex and the SEO score is not the launch-day one.`,
    '- Photos: the demo products have no photos, so the product-page numbers have no product images in them; `/` carries the brand photos.',
    `- Raw JSON: \`${relative(REPO_ROOT, RAW_DIR)}/\` (not committed).`,
    '',
    table,
    '',
  ].join('\n');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, report);
  console.log(`\n${table}\n\nlighthouse: written to ${relative(REPO_ROOT, outPath)}`);
}

main().then(
  () => process.exit(0),
  async (e: unknown) => {
    await stopServer();
    console.error(e instanceof Error ? e.message : e);
    process.exit(signalExit ?? 1);
  },
);
