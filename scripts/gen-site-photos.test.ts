import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { SITE_PHOTOS, convertOne, flag, makeOgImage, makeSitePhoto, maxChroma } from './gen-site-photos';

let dir: string;

/** A red top half and a blue bottom half, so any colour left over shows up. */
async function twoColour(path: string, width: number, height: number) {
  const half = Math.floor(height / 2);
  await sharp({ create: { width, height, channels: 3, background: { r: 200, g: 16, b: 46 } } })
    .composite([
      {
        input: await sharp({
          create: { width, height: height - half, channels: 3, background: { r: 20, g: 40, b: 220 } },
        })
          .png()
          .toBuffer(),
        top: half,
        left: 0,
      },
    ])
    .png()
    .toFile(path);
}

async function expectGreyscale(path: string) {
  const { data, info } = await sharp(path).raw().toBuffer({ resolveWithObject: true });
  expect(info.channels).toBeGreaterThanOrEqual(1);
  if (info.channels >= 3) {
    for (let i = 0; i < data.length; i += info.channels * 997) {
      expect(data[i]).toBe(data[i + 1]);
      expect(data[i + 1]).toBe(data[i + 2]);
    }
  }
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'nl-photos-'));
  await twoColour(join(dir, 'big.png'), 3000, 2000);
  await twoColour(join(dir, 'small.png'), 800, 600);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('a big photo is limited to 2400px on its longest side, in true greyscale', async () => {
  const out = join(dir, 'big.jpg');
  expect(await makeSitePhoto(join(dir, 'big.png'), out)).toEqual({ width: 2400, height: 1600 });
  const meta = await sharp(out).metadata();
  expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 2400, 1600]);
  expect(meta.exif).toBeUndefined();
  await expectGreyscale(out);
});

test('a small photo is never enlarged', async () => {
  const out = join(dir, 'small.jpg');
  expect(await makeSitePhoto(join(dir, 'small.png'), out)).toEqual({ width: 800, height: 600 });
  await expectGreyscale(out);
});

test('the Open Graph image is exactly 1200×630 and greyscale', async () => {
  const out = join(dir, 'og.jpg');
  await makeOgImage(join(dir, 'big.png'), out);
  const meta = await sharp(out).metadata();
  expect([meta.width, meta.height]).toEqual([1200, 630]);
  await expectGreyscale(out);
});

test('every photo slot from spec §5 has a source', () => {
  expect(Object.keys(SITE_PHOTOS).sort()).toEqual(
    [
      'hero-desktop',
      'hero-mobile',
      'occasion-weddings',
      'occasion-work',
      'occasion-casual',
      'occasion-winter',
      'numbers',
      'service',
      'story',
      'not-found',
      'og',
    ].sort(),
  );
});

test('maxChroma sees colour in the red/blue fixture and none after the greyscale conversion', async () => {
  expect(await maxChroma(join(dir, 'small.png'))).toBeGreaterThan(100);
  const out = join(dir, 'small-grey.jpg');
  await makeSitePhoto(join(dir, 'small.png'), out);
  expect(await maxChroma(out)).toBe(0);
});

test('one-photo mode writes <slot>.jpg into the given folder only, og as 1200×630', async () => {
  const out = join(dir, 'one');
  await convertOne(join(dir, 'big.png'), 'story', out);
  await convertOne(join(dir, 'big.png'), 'og', out);
  expect(await maxChroma(join(out, 'story.jpg'))).toBe(0);
  const og = await sharp(join(out, 'og.jpg')).metadata();
  expect([og.width, og.height]).toEqual([1200, 630]);
  expect(existsSync(join(out, 'hero-desktop.jpg'))).toBe(false);
  await expect(convertOne(join(dir, 'big.png'), 'nope' as never, out)).rejects.toThrow(/slot/i);
});

test('flag returns the value, undefined when absent, and throws when the value is missing or another flag', () => {
  expect(flag(['--out-dir', '/x'], '--out-dir')).toBe('/x');
  expect(flag(['--file', 'a'], '--out-dir')).toBeUndefined();
  expect(() => flag(['--file', 'a', '--out-dir'], '--out-dir')).toThrow(/--out-dir/);
  expect(() => flag(['--out-dir', '--slot', 'story'], '--out-dir')).toThrow(/--out-dir/);
});
