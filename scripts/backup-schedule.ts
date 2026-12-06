/**
 * Fills in the launchd template and prints the commands that install it. It does NOT run them.
 * Run with `pnpm backup:schedule`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT, backupRoot } from './backup';

const LABEL = 'com.newlook.backup';

export function renderPlist(
  template: string,
  vars: { repo: string; home: string; backupDir: string },
): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return template
    .replaceAll('__REPO__', esc(vars.repo))
    .replaceAll('__HOME__', esc(vars.home))
    .replaceAll('__BACKUP_DIR__', esc(vars.backupDir));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const home = homedir();
  const backupDir = backupRoot();
  const template = readFileSync(path.join(REPO_ROOT, 'scripts', 'backup', `${LABEL}.plist`), 'utf8');
  const filled = renderPlist(template, { repo: REPO_ROOT, home, backupDir });
  // The log folder must exist before launchd starts the job, and the dump folder is private.
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const out = path.join(backupDir, `${LABEL}.plist`);
  writeFileSync(out, filled);
  console.log(`Wrote ${out}. To install the daily 03:00 backup, run:\n`);
  console.log(`  cp "${out}" ~/Library/LaunchAgents/${LABEL}.plist`);
  console.log(`  launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/${LABEL}.plist\n`);
  console.log(`To remove it later: launchctl bootout gui/$(id -u)/${LABEL}`);
}
