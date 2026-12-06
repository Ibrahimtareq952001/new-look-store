import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

// Built at runtime so this file never holds a literal key the scan would flag.
const PRIVATE_KEY = new RegExp('-----BEGIN [A-Z ]*PRIVATE KEY-----');
const AWS_KEY = new RegExp('AKIA' + '[0-9A-Z]{16}');
const SECRET_NAME = /PASSWORD|TOKEN|SECRET|API_KEY/;
const LOCAL_DEFAULTS: Record<string, string> = {
  POSTGRES_PASSWORD: 'newlook',
  S3_SECRET_KEY: 'newlook-secret',
};

export function secretHits(text: string): string[] {
  const hits: string[] = [];
  if (PRIVATE_KEY.test(text)) hits.push('private key');
  if (AWS_KEY.test(text)) hits.push('aws key');
  return hits;
}

export function badEnvExampleKeys(text: string): string[] {
  const bad: string[] = [];
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!m || !SECRET_NAME.test(m[1]!)) continue;
    const value = m[2]!.trim();
    if (value === '' || value.startsWith('change-me') || LOCAL_DEFAULTS[m[1]!] === value) continue;
    bad.push(m[1]!);
  }
  return bad;
}

export function envFilesTracked(files: string[]): string[] {
  return files.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.env.example'));
}

// Only tracked files are read; .env is never opened.
const tracked = execFileSync('git', ['-C', repoRoot, 'ls-files', '-z'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
  .split('\0')
  .filter(Boolean);

describe('the checkers themselves', () => {
  it('finds a private key and an AWS key in a fixture', () => {
    expect(secretHits('x\n' + '-----BEGIN RSA ' + 'PRIVATE KEY-----\nabc')).toEqual(['private key']);
    expect(secretHits('key=' + 'AKIA' + 'ABCDEFGHIJKLMNOP')).toEqual(['aws key']);
    expect(secretHits('nothing here')).toEqual([]);
  });

  it('flags a real-looking secret in an .env.example fixture', () => {
    expect(badEnvExampleKeys('AI_TOKEN=s3cr3t-value\nAPI_KEY=\nX_SECRET=change-me')).toEqual(['AI_TOKEN']);
  });

  it('flags a tracked .env', () => {
    expect(envFilesTracked(['.env', 'apps/web/.env.local', '.env.example'])).toEqual([
      '.env',
      'apps/web/.env.local',
    ]);
  });
});

describe('no secrets tracked', () => {
  it('lists tracked files (so the scan cannot be empty)', () => {
    expect(tracked).toContain('package.json');
    expect(tracked).toContain('.env.example');
  });

  it('no env file is tracked but .env.example', () => {
    expect(envFilesTracked(tracked)).toEqual([]);
  });

  it('no tracked text file holds a private key or an AWS key', () => {
    const found: string[] = [];
    for (const f of tracked) {
      const p = join(repoRoot, f);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue; // deleted in the working tree
      }
      if (!st.isFile() || st.size > 1024 * 1024) continue;
      const buf = readFileSync(p);
      if (buf.includes(0)) continue;
      const hits = secretHits(buf.toString('utf8'));
      if (hits.length) found.push(`${f}: ${hits.join(', ')}`);
    }
    expect(found).toEqual([]);
  });

  it(".env.example's secrets are placeholders or the documented local defaults", () => {
    const text = readFileSync(join(repoRoot, '.env.example'), 'utf8');
    expect(badEnvExampleKeys(text)).toEqual([]);
  });
});
