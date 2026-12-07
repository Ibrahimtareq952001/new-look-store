/** Fakes for the worker tests: an AI service and a site on random 127.0.0.1 ports, and test photos. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';

export type Seen = { method: string; url: string; auth: string | undefined; body: Buffer };
export type FakeHandler = (req: Seen, res: ServerResponse) => void | Promise<void>;
export type Fake = { url: string; seen: Seen[]; close: () => Promise<void>; handler: FakeHandler };

/** Records every request, then answers with `handler` (swap it between tests). */
export async function startFake(handler: FakeHandler): Promise<Fake> {
  const seen: Seen[] = [];
  const fake = { seen, handler } as Fake;
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const s: Seen = {
        method: req.method ?? '',
        url: req.url ?? '',
        auth: req.headers.authorization,
        body: Buffer.concat(chunks),
      };
      seen.push(s);
      void Promise.resolve(fake.handler(s, res)).catch(() => {
        res.statusCode = 500;
        res.end();
      });
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake.close = () =>
    new Promise<void>((ok) => {
      server.closeAllConnections();
      server.close(() => ok());
    });
  return fake;
}

export const json = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
};

/** A shirt-coloured photo with a little texture, so means and resizes have something to chew on. */
export async function photo(
  rgb: [number, number, number] = [58, 90, 140],
  size: [number, number] = [800, 1000],
  exif = false,
): Promise<Buffer> {
  const [width, height] = size;
  const noise = Buffer.alloc(width * height * 3);
  for (let p = 0; p < width * height; p++) {
    const wobble = ((p * 7919) % 9) - 4;
    for (let c = 0; c < 3; c++) noise[p * 3 + c] = Math.max(0, Math.min(255, rgb[c]! + wobble));
  }
  const img = sharp(noise, { raw: { width, height, channels: 3 } });
  return (exif ? img.withExif({ IFD0: { Copyright: 'someone, 2026' } }) : img)
    .jpeg({ quality: 92 })
    .toBuffer();
}

/** What a good cutout does: the input's own pixels, plus an alpha ellipse of `fraction` of the area. */
export async function ellipseCutout(
  input: Buffer,
  opts: { fraction?: number; darken?: number; exif?: boolean } = {},
): Promise<Buffer> {
  const { fraction = 0.5, darken = 1, exif = false } = opts;
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const rx = (width / 2) * Math.sqrt(fraction);
  const ry = (height / 2) * Math.sqrt(fraction);
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(data[i * 3 + c]! * darken);
      const inside = ((x - width / 2) / rx) ** 2 + ((y - height / 2) / ry) ** 2 <= 1;
      out[i * 4 + 3] = inside ? 255 : 0;
    }
  }
  const img = sharp(out, { raw: { width, height, channels: 4 } });
  return (exif ? img.withExif({ IFD0: { Copyright: 'someone, 2026' } }) : img).png().toBuffer();
}

/**
 * A cutout whose mask is soft, as BiRefNet's can be on a dark piece: the input's own pixels, an
 * ellipse of `fraction` of the area at alpha `interior`, and, over the last `ramp` px inside the
 * ellipse's edge (measured along the x axis), alpha falling linearly from `interior` to 0. A small
 * core, `core` of the radius, is solid (255), as in the review's probe.
 */
export async function softCutout(
  input: Buffer,
  opts: { fraction?: number; interior?: number; ramp?: number; darken?: number; core?: number } = {},
): Promise<Buffer> {
  const { fraction = 0.5, interior = 205, ramp = 0, darken = 1, core = 0.25 } = opts;
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const rx = (width / 2) * Math.sqrt(fraction);
  const ry = (height / 2) * Math.sqrt(fraction);
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(data[i * 3 + c]! * darken);
      const e = Math.sqrt(((x - width / 2) / rx) ** 2 + ((y - height / 2) / ry) ** 2);
      const inward = (1 - e) * rx; // px to the edge
      out[i * 4 + 3] =
        e > 1
          ? 0
          : e <= core
            ? 255
            : ramp > 0 && inward < ramp
              ? Math.round((interior * inward) / ramp)
              : interior;
    }
  }
  return sharp(out, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

/**
 * A garment with straight sides lined up with the axes, as a hem or folded shirt: the input's own
 * pixels, a rectangle `inset` of the photo in from each side, whose alpha rises linearly from 0 at
 * its outline to 255 at `ramp` px in. `specks` are single pixels of alpha 50, to stand for noise.
 */
export async function rectCutout(
  input: Buffer,
  opts: { inset?: number; ramp?: number; specks?: [number, number][] } = {},
): Promise<Buffer> {
  const { inset = 0.2, ramp = 8, specks = [] } = opts;
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const [x0, x1] = [Math.round(width * inset), Math.round(width * (1 - inset))];
  const [y0, y1] = [Math.round(height * inset), Math.round(height * (1 - inset))];
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = data[i * 3 + c]!;
      const d = Math.min(x - x0, x1 - x, y - y0, y1 - y); // px in from the outline
      out[i * 4 + 3] = d < 0 ? 0 : Math.round(255 * Math.min(1, d / ramp));
    }
  }
  for (const [x, y] of specks) out[(y * width + x) * 4 + 3] = 50;
  return sharp(out, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

/**
 * A cutout with any mask: the input's own pixels, and alpha `alphaAt(x, y)` at each one, for the
 * shapes the other cutouts don't make (a soft mask through the garment, holes of partial alpha).
 */
export async function alphaCutout(
  input: Buffer,
  alphaAt: (x: number, y: number, width: number, height: number) => number,
): Promise<Buffer> {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = data[i * 3 + c]!;
      out[i * 4 + 3] = alphaAt(x, y, width, height);
    }
  }
  return sharp(out, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

/**
 * The Redis the tests that write their own keys use: REDIS_URL's server, database 1 (the e2e's,
 * never the shop's database 0). Every key goes under a test prefix of its own and is deleted after.
 */
export function testRedisUrl(): string {
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:16379');
  url.pathname = '/1';
  return url.toString();
}
