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
