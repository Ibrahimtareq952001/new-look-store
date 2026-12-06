/**
 * Before the photo specs (playwright.config.ts, project upload-window): a fresh upload window.
 * The publish specs upload as the owner too, and the photo specs need the owner's 60 uploads per
 * 10 minutes (api/uploads). Only the e2e Redis's upload-rate:* keys go, the e2e's own throwaway
 * state: withE2eRedis refuses the shop's Redis first.
 */
import { test, expect } from '@playwright/test';
import { E2E_USER } from './global-setup';
import { deleteMatching, uploadsInWindow, withE2eRedis } from './redis';

test('a fresh upload window for the photo specs', async () => {
  await withE2eRedis((r) => deleteMatching(r, 'upload-rate:*'));
  expect(await uploadsInWindow(E2E_USER.username)).toBe(0);
});
