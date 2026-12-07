import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import sharp from 'sharp';
import { e2eOrigin } from './e2e-env';
import { loginAs } from './helpers';

// The server's own origin, which api/uploads accepts; not .env's SITE_URL, a dev server's.
const SITE = e2eOrigin();
const photo = () => readFile(new URL('../src/lib/admin/fixtures/rotated-gps.jpg', import.meta.url));
const multipart = (buffer: Buffer, name = 'shirt.jpg', mimeType = 'image/jpeg') => ({
  photo: { name, mimeType, buffer },
});

test('an editor uploads a photo and the public copy is served', async ({ page }) => {
  await loginAs(page, 'editor');
  const res = await page.request.post('/admin/api/uploads', {
    headers: { Origin: SITE },
    multipart: multipart(await photo()),
  });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { id: string; previewUrl: string; width: number; height: number };
  expect(body).toMatchObject({ width: 300, height: 400 });
  expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
  const img = await page.request.get(body.previewUrl);
  expect(img.status()).toBe(200);
  expect(img.headers()['content-type']).toBe('image/webp');
});

const fixtureFile = (name: string) => readFile(new URL(`../src/lib/admin/fixtures/${name}`, import.meta.url));

test('an iPhone HEIC uploads and the site gets an upright WebP, even with an empty type', async ({
  page,
}) => {
  await loginAs(page, 'editor');
  // Android sometimes sends no type, or application/octet-stream: the first bytes decide.
  const res = await page.request.post('/admin/api/uploads', {
    headers: { Origin: SITE },
    multipart: multipart(await fixtureFile('rotated-gps.heic'), 'IMG_0001.HEIC', 'application/octet-stream'),
  });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { previewUrl: string; width: number; height: number };
  expect([body.width, body.height]).toEqual([300, 400]);
  const img = await page.request.get(body.previewUrl);
  expect(img.headers()['content-type']).toBe('image/webp');
});

test('8 iPhone photos sent at once all arrive: the ones waiting for a conversion slot wait, not fail', async ({
  page,
}) => {
  await loginAs(page, 'editor');
  const heic = await fixtureFile('rotated-gps.heic');
  const responses = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      page.request.post('/admin/api/uploads', {
        headers: { Origin: SITE },
        multipart: multipart(heic, `IMG_000${i}.HEIC`, 'image/heic'),
      }),
    ),
  );
  expect(responses.map((r) => r.status())).toEqual(Array(8).fill(200));
  const ids = await Promise.all(responses.map(async (r) => ((await r.json()) as { id: string }).id));
  expect(new Set(ids).size).toBe(8);
});

test('a broken HEIC gets a clear "not a photo" answer (415), not a server error', async ({ page }) => {
  await loginAs(page, 'editor');
  const res = await page.request.post('/admin/api/uploads', {
    headers: { Origin: SITE },
    multipart: multipart(await fixtureFile('broken.heic'), 'IMG_0002.HEIC', 'image/heic'),
  });
  expect(res.status()).toBe(415);
  expect(await res.json()).toEqual({ error: 'type' });
});

test('a 12 MB photo arrives whole (nothing in front of the route cuts the body short)', async ({ page }) => {
  // Random pixels don't compress: a 2000×2000 PNG of noise is about 12 MB.
  const noise = Buffer.alloc(2000 * 2000 * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
  const big = await sharp(noise, { raw: { width: 2000, height: 2000, channels: 3 } })
    .png({ compressionLevel: 0 })
    .toBuffer();
  expect(big.length).toBeGreaterThan(11 * 1024 * 1024);
  await loginAs(page, 'editor');
  const res = await page.request.post('/admin/api/uploads', {
    headers: { Origin: SITE },
    multipart: multipart(big, 'big.png', 'image/png'),
  });
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ width: 2000, height: 2000 });
});

test('no session is 401; a PDF is 415; 16 MB is 413; another origin is 403', async ({ page }) => {
  const anon = await page.request.post('/admin/api/uploads', {
    headers: { Origin: SITE },
    multipart: multipart(await photo()),
  });
  expect(anon.status()).toBe(401);

  await loginAs(page, 'editor');
  const pdf = await page.request.post('/admin/api/uploads', {
    headers: { Origin: SITE },
    multipart: multipart(Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'), 'shirt.jpg', 'image/jpeg'),
  });
  expect(pdf.status()).toBe(415);

  const huge = Buffer.alloc(16 * 1024 * 1024);
  huge.set([0xff, 0xd8, 0xff, 0xe0]);
  const big = await page.request.post('/admin/api/uploads', {
    headers: { Origin: SITE },
    multipart: multipart(huge),
  });
  expect(big.status()).toBe(413);

  const elsewhere = await page.request.post('/admin/api/uploads', {
    headers: { Origin: 'https://evil.example' },
    multipart: multipart(await photo()),
  });
  expect(elsewhere.status()).toBe(403);
});
