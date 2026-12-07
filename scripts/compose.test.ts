import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Splits the `services:` section into its service blocks by indentation (text only, no YAML parser). */
export function serviceBlocks(yaml: string): Record<string, string> {
  const lines = yaml.split('\n');
  const start = lines.findIndex((l) => /^services:\s*$/.test(l));
  if (start < 0) return {};
  const blocks: Record<string, string[]> = {};
  let current: string | null = null;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line) && !line.startsWith('#')) break; // next top-level key
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (m) {
      current = m[1]!;
      blocks[current] = [];
    } else if (current) {
      blocks[current]!.push(line);
    }
  }
  return Object.fromEntries(Object.entries(blocks).map(([k, v]) => [k, v.join('\n')]));
}

const LOGGING = /^ {4}logging: \*logging\s*$/m;

describe('serviceBlocks', () => {
  it('finds the service that lacks the logging line', () => {
    const fixture = [
      'x-logging: &logging',
      '  driver: json-file',
      'services:',
      '  a:',
      '    image: a',
      '    logging: *logging',
      '  b:',
      '    image: b',
      'volumes:',
      '  v:',
    ].join('\n');
    const blocks = serviceBlocks(fixture);
    expect(Object.keys(blocks)).toEqual(['a', 'b']);
    expect(Object.entries(blocks).filter(([, b]) => !LOGGING.test(b)).map(([n]) => n)).toEqual(['b']);
  });
});

describe('docker-compose.yml', () => {
  const text = readFileSync(join(repoRoot, 'docker-compose.yml'), 'utf8');
  const blocks = serviceBlocks(text);

  it('defines the shared log limits once', () => {
    expect(text).toMatch(/^x-logging: &logging$/m);
    expect(text).toMatch(/max-size: '10m'/);
    expect(text).toMatch(/max-file: '5'/);
  });

  it('gives every service logging: *logging', () => {
    expect(Object.keys(blocks).sort()).toEqual(
      ['ai', 'caddy', 'ollama', 'postgres', 'redis', 'seaweedfs', 'worker'].sort(),
    );
    const missing = Object.entries(blocks)
      .filter(([, b]) => !LOGGING.test(b))
      .map(([n]) => n);
    expect(missing).toEqual([]);
  });

  it('has the worker healthcheck read /tmp/worker-alive', () => {
    expect(blocks.worker).toContain('healthcheck:');
    const hc = blocks.worker!.slice(blocks.worker!.indexOf('healthcheck:'));
    expect(hc).toMatch(/^\s+test:[\s\S]*?\/tmp\/worker-alive/m);
  });
});
