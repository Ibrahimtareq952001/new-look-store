import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderPlist } from './backup-schedule';

const template = readFileSync(path.join(__dirname, 'backup', 'com.newlook.backup.plist'), 'utf8');
const filled = renderPlist(template, { repo: '/r', home: '/h', backupDir: '/b' });

describe('launchd plist', () => {
  test('runs at 03:00 (launchd runs a missed time on wake)', () => {
    expect(filled).toMatch(
      /<key>StartCalendarInterval<\/key>\s*<dict>\s*<key>Hour<\/key>\s*<integer>3<\/integer>/,
    );
  });
  test('also runs at login, for a Mac that was off at 03:00', () => {
    expect(filled).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/);
  });
  test('skips when today is already backed up', () => {
    expect(filled).toContain('pnpm backup --if-missing');
  });
  test('has no "--" inside an XML comment (it would not parse)', () => {
    for (const c of filled.match(/<!--([\s\S]*?)-->/g) ?? []) expect(c.slice(4, -3)).not.toContain('--');
  });
});
