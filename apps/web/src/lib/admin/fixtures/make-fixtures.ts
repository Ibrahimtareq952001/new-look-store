/**
 * Makes the photo fixtures for photos.test.ts. Run once, on a Mac (the HEIC comes from macOS `sips`):
 * `pnpm exec tsx src/lib/admin/fixtures/make-fixtures.ts` (from apps/web). The outputs are committed.
 *
 * rotated-gps.jpg  400×300 as stored, EXIF orientation 6 (shows 300×400), GPS tags. Its stored
 *                  top-left quadrant is red, so after turning upright red is at the top right.
 *                  The GPS is 0°N 0°E, in the ocean: never a real place.
 * rotated-gps.heic the same picture as an iPhone-style HEIC (sips keeps the rotation and GPS).
 * broken.heic      a real HEIC's first 64 bytes (a valid ftyp box), then nothing usable.
 * transparent.png  64×64, left half fully transparent.
 * not-an-image.jpg a PDF header with a .jpg name.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const dir = path.dirname(fileURLToPath(import.meta.url));

const W = 400;
const H = 300;
const rgb = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    const top = y < H / 2;
    const left = x < W / 2;
    // red | green on top, blue | beige below
    const [r, g, b] = top ? (left ? [200, 30, 30] : [30, 160, 60]) : left ? [30, 60, 200] : [217, 201, 168];
    rgb[i] = r;
    rgb[i + 1] = g;
    rgb[i + 2] = b;
  }
}
await sharp(rgb, { raw: { width: W, height: H, channels: 3 } })
  .jpeg({ quality: 90 })
  .withExif({
    IFD0: { Make: 'NewLookTest', Model: 'Fixture' },
    IFD3: {
      GPSLatitudeRef: 'N',
      GPSLatitude: '0/1 0/1 0/1',
      GPSLongitudeRef: 'E',
      GPSLongitude: '0/1 0/1 0/1',
    },
  })
  .withMetadata({ orientation: 6 })
  .toFile(path.join(dir, 'rotated-gps.jpg'));

const rgba = Buffer.alloc(64 * 64 * 4);
for (let y = 0; y < 64; y++) {
  for (let x = 0; x < 64; x++) {
    const i = (y * 64 + x) * 4;
    rgba.set([31, 42, 68, x < 32 ? 0 : 255], i);
  }
}
await sharp(rgba, { raw: { width: 64, height: 64, channels: 4 } })
  .png()
  .toFile(path.join(dir, 'transparent.png'));

const jpg = path.join(dir, 'rotated-gps.jpg');
const heic = path.join(dir, 'rotated-gps.heic');
execFileSync('sips', ['-s', 'format', 'heic', jpg, '--out', heic], { stdio: 'ignore' });
writeFileSync(
  path.join(dir, 'broken.heic'),
  Buffer.concat([readFileSync(heic).subarray(0, 64), Buffer.alloc(512, 7)]),
);

writeFileSync(path.join(dir, 'not-an-image.jpg'), '%PDF-1.4\n%âãÏÓ\n1 0 obj\n<< /Type /Catalog >>\nendobj\n');
console.log('fixtures written');
