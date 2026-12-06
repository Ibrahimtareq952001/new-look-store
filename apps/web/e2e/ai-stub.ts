/**
 * A deterministic stand-in for services/ai in the e2e run (no model, no Python). Same paths, same
 * bearer token, same answers' shapes. Listens on 127.0.0.1 only.
 *
 *   GET  /health     200, open
 *   POST /cutout     the photo as a PNG with an ellipse mask. A photo whose top-left pixel is white
 *                    (ai-white-shirt.jpg) also comes back 25 % darker, so the worker's colour check
 *                    fails. The worker sends the clean copy (WebP), so "white" is ≥ 250 per channel.
 *   POST /suggest    1.5 s, then a fixed suggestion; 502 bad_output when the first photo is mostly
 *                    black (ai-dark.jpg)
 *   POST /translate  fixed English, one colour per Arabic colour; 502 bad_output when the Arabic
 *                    name has "بتفشل" in it (admin-translate's failed translation)
 *
 * For a spec that needs a result to land later than a step of its own:
 *   POST /__e2e/hold     every /cutout waits from now on...
 *   POST /__e2e/release  ...until this.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import sharp from 'sharp';
import type { AiTranslation, Suggestion } from '@newlook/core/ai';
import { E2E_AI_PORT } from './ai-env';

const TOKEN = process.env.AI_TOKEN ?? '';
if (!TOKEN) throw new Error('AI_TOKEN is not set');

const SUGGEST_DELAY_MS = 1_500;
/** "تجربة" in the name: the e2e teardown deletes any product published with it (global-setup.ts). */
/** It still suggests a material, as an old service would: the app must never put it in the form. */
const SUGGESTION: Omit<Suggestion, 'typeKey' | 'occasions'> & { materialAr: string; materialEn: string } = {
  nameAr: 'قميص تجربة مقترح',
  descriptionAr: 'قميص بياقة كلاسيك وكم طويل.',
  colorNameAr: 'سماوي',
  materialAr: 'قطن',
  nameEn: 'Suggested test shirt',
  descriptionEn: 'A shirt with a classic collar and long sleeves.',
  materialEn: 'Cotton',
  colorNameEn: 'Sky blue',
};

/** An Arabic name with this in it can't be translated (the model's bad answer). */
const TRANSLATE_FAILS = 'بتفشل';

/** While held, every /cutout waits on this. A second hold keeps the first, so no one is left waiting. */
let held: { until: Promise<void>; open: () => void } | null = null;

async function body(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

function send(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function topLeftIsWhite(img: Buffer): Promise<boolean> {
  const px = await sharp(img).removeAlpha().extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
  return px[0]! >= 250 && px[1]! >= 250 && px[2]! >= 250;
}

async function mostlyBlack(img: Buffer): Promise<boolean> {
  const { data, info } = await sharp(img)
    .removeAlpha()
    .resize(32, 32, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let dark = 0;
  for (let p = 0; p < info.width * info.height; p++) {
    const o = p * info.channels;
    if (Math.max(data[o]!, data[o + 1]!, data[o + 2]!) < 50) dark++;
  }
  return dark / (info.width * info.height) >= 0.9;
}

async function cutout(img: Buffer): Promise<Buffer> {
  const darken = await topLeftIsWhite(img);
  const { data, info } = await sharp(img).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const dx = (x + 0.5 - w / 2) / (w / 2);
      const dy = (y + 0.5 - h / 2) / (h / 2);
      data[o + 3] = dx * dx + dy * dy <= 1 ? 255 : 0;
      if (darken) for (let c = 0; c < 3; c++) data[o + c] = Math.round(data[o + c]! * 0.75);
    }
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

const server = createServer((req, res) => {
  void (async () => {
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true });
    if (req.method === 'POST' && req.url === '/__e2e/hold') {
      if (!held) {
        let open = () => undefined as void;
        const until = new Promise<void>((r) => (open = r));
        held = { until, open };
      }
      return send(res, 200, { held: true });
    }
    if (req.method === 'POST' && req.url === '/__e2e/release') {
      held?.open();
      held = null;
      return send(res, 200, { held: false });
    }
    if (req.method !== 'POST') return send(res, 404, { error: 'not_found' });
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { detail: 'unauthorized' });

    const input = await body(req);
    switch (req.url) {
      case '/cutout': {
        await held?.until;
        const png = await cutout(input);
        res.writeHead(200, { 'Content-Type': 'image/png' });
        return res.end(png);
      }
      case '/suggest': {
        const q = JSON.parse(input.toString('utf8')) as {
          images: string[];
          types: { key: string }[];
          occasions: string[];
        };
        await new Promise((r) => setTimeout(r, SUGGEST_DELAY_MS));
        if (await mostlyBlack(Buffer.from(q.images[0] ?? '', 'base64'))) {
          return send(res, 502, { error: 'bad_output' });
        }
        const suggestion: Suggestion = {
          ...SUGGESTION,
          typeKey: q.types.some((t) => t.key === 'shirt') ? 'shirt' : null,
          occasions: q.occasions.filter((o) => o === 'WORK'),
        };
        return send(res, 200, { suggestion });
      }
      case '/translate': {
        const q = JSON.parse(input.toString('utf8')) as {
          nameAr: string;
          descriptionAr: string | null;
          materialAr: string | null;
          colorNamesAr: string[];
        };
        if (q.nameAr.includes(TRANSLATE_FAILS)) return send(res, 502, { error: 'bad_output' });
        const t: AiTranslation = {
          nameEn: 'Translated test shirt',
          descriptionEn: q.descriptionAr ? 'A translated description.' : null,
          materialEn: q.materialAr ? 'Cotton' : null,
          colorNamesEn: q.colorNamesAr.map(() => 'Translated colour'),
        };
        return send(res, 200, t);
      }
      default:
        return send(res, 404, { error: 'not_found' });
    }
  })().catch((e: unknown) => {
    console.error('ai-stub:', e);
    if (!res.headersSent) send(res, 500, { error: 'stub' });
  });
});

server.listen(E2E_AI_PORT, '127.0.0.1', () => console.log(`ai-stub on 127.0.0.1:${E2E_AI_PORT}`));
