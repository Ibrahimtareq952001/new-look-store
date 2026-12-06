/**
 * pnpm --filter @newlook/web e2e:serve: the current build, served like the e2e's main web server
 * (localhost:3100, or E2E_PORT), on the e2e stores, for tools that need a server outside
 * Playwright (Lighthouse, a quick curl). A plain `pnpm start` would load `.env` (the shop's
 * `newlook`) through next.config.ts and listen on every interface; this never does either.
 * It does not build: the build is whatever `.next` holds (`pnpm --filter @newlook/web e2e` makes one).
 */
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { refuseMainDataForE2e } from '@newlook/db/guard';
import { E2E_INTERNAL_TOKEN, E2E_QUEUE_PREFIX } from './ai-env';
import { e2eEnv } from './e2e-env';

type Env = Record<string, string | undefined>;

export function serveSpec(env: Env): { command: string; args: string[]; env: Env } {
  const serverEnv: Env = {
    ...env,
    ...e2eEnv(env),
    // As the Playwright web servers: a production build on localhost, and the e2e AI queue.
    ALLOW_LOCAL_URLS: 'true',
    INTERNAL_TOKEN: E2E_INTERNAL_TOKEN,
    AI_QUEUE_PREFIX: E2E_QUEUE_PREFIX,
  };
  refuseMainDataForE2e(serverEnv);
  const port = String(Number(env.E2E_PORT ?? 3100));
  return { command: 'pnpm', args: ['start', '--hostname', 'localhost', '--port', port], env: serverEnv };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const spec = serveSpec(process.env);
  console.log(`e2e:serve: http://localhost:${spec.args.at(-1)} on the e2e stores`);
  const child = spawn(spec.command, spec.args, { stdio: 'inherit', env: spec.env as NodeJS.ProcessEnv });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
}
