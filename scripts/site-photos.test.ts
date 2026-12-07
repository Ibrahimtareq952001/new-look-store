import { readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { SITE_PHOTOS, maxChroma } from './gen-site-photos';

const dir = resolve(import.meta.dirname, '../apps/web/public/photos');

test.each(Object.keys(SITE_PHOTOS))('%s.jpg exists and is true greyscale', async (slot) => {
  const file = join(dir, `${slot}.jpg`);
  expect(existsSync(file)).toBe(true);
  expect(await maxChroma(file)).toBe(0);
});

test('no other jpg sits in the photos folder', () => {
  const jpgs = readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort();
  expect(jpgs).toEqual(Object.keys(SITE_PHOTOS).map((s) => `${s}.jpg`).sort());
});

test('og.jpg is 1200×630', async () => {
  const m = await sharp(join(dir, 'og.jpg')).metadata();
  expect([m.width, m.height]).toEqual([1200, 630]);
});
