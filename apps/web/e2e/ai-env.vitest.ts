import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { E2E_AI_WAIT_MS } from './ai-env';

const dir = new URL('./', import.meta.url);
const adminSpecs = readdirSync(dir).filter((f) => /^admin-.*\.spec\.ts$/.test(f));

test('E2E_AI_WAIT_MS is 60 s', () => {
  expect(E2E_AI_WAIT_MS).toBe(60_000);
});

test('every AI spec waits through E2E_AI_WAIT_MS', () => {
  expect(adminSpecs.length).toBeGreaterThan(0);
  const short = adminSpecs.filter((f) => /timeout:\s*30_000/.test(readFileSync(new URL(f, dir), 'utf8')));
  expect(short).toEqual([]);
});
