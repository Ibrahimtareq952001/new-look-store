/**
 * Photo styling: cutout from the AI service, then a 4:5 card on the product background.
 * Colours are never touched: the garment's own pixels are resized and encoded, nothing else, and
 * the result is compared with the clean copy before it may be used.
 */
import sharp from 'sharp';
import { COLOR_CHANGE_LIMIT, deltaE2000, rgbToLab, type Lab } from '@newlook/core/color';
import tokens from '../../../brand/tokens.json' with { type: 'json' };
import type { AiClient } from './ai-client';

/**
 * `data` is the 4:5 card: on READY the photo the site may show; on COLOR_CHANGED the card the colour
 * check rejected, kept privately so the admin can show it beside the original (Task 9b).
 */
export type StyleResult = {
  status: 'READY' | 'FAILED' | 'COLOR_CHANGED';
  data?: Buffer;
  colorDelta?: number;
};

/** The alpha above which a pixel counts as garment. */
const MASK_ALPHA = 200;
/** A cutout that keeps under 5 % or over 95 % of the photo found nothing useful. */
const MIN_COVERAGE = 0.05;
const MAX_COVERAGE = 0.95;
const MARGIN = 0.08;
const MAX_SIDE = 2000;
const MIN_SIDE = 400;
const WEBP_QUALITY = 82;
/** Output pixels this opaque are the garment itself, not an edge blended with the background. */
const SOLID_ALPHA = 250;

const BACKGROUND = tokens.color['product-bg'].value;

type Raw = { data: Buffer; width: number; height: number; channels: number };

async function raw(input: Buffer, channels: 3 | 4): Promise<Raw> {
  const img = sharp(input);
  const { data, info } = await (channels === 4 ? img.ensureAlpha() : img.removeAlpha())
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

function meanLab(px: Raw, keep: (i: number) => boolean): Lab | null {
  let l = 0;
  let a = 0;
  let b = 0;
  let n = 0;
  for (let p = 0; p < px.width * px.height; p++) {
    if (!keep(p)) continue;
    const o = p * px.channels;
    const lab = rgbToLab(px.data[o]!, px.data[o + 1]!, px.data[o + 2]!);
    l += lab.l;
    a += lab.a;
    b += lab.b;
    n++;
  }
  return n === 0 ? null : { l: l / n, a: a / n, b: b / n };
}

export async function styleImage(
  deps: { ai: Pick<AiClient, 'cutout'> },
  clean: Buffer,
): Promise<StyleResult> {
  const cut = await raw(await deps.ai.cutout(clean), 4);
  const total = cut.width * cut.height;

  // The service answers 200 even for an empty mask; judging it is our job.
  let left = cut.width;
  let top = cut.height;
  let right = -1;
  let bottom = -1;
  let covered = 0;
  for (let y = 0; y < cut.height; y++) {
    for (let x = 0; x < cut.width; x++) {
      if (cut.data[(y * cut.width + x) * 4 + 3]! <= MASK_ALPHA) continue;
      covered++;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  const coverage = covered / total;
  if (coverage < MIN_COVERAGE || coverage > MAX_COVERAGE) return { status: 'FAILED' };

  const cleanPx = await raw(clean, 3);
  if (cleanPx.width !== cut.width || cleanPx.height !== cut.height) return { status: 'FAILED' };

  // Trim to the garment, then fit it inside the 4:5 card with the margin all round.
  const gw = right - left + 1;
  const gh = bottom - top + 1;
  const inner = 1 - 2 * MARGIN;
  const wanted = Math.max(gh / inner, (gw * 1.25) / inner); // card height at scale 1
  const height = Math.min(MAX_SIDE, Math.max(MIN_SIDE, 5 * Math.round(wanted / 5)));
  const width = (height * 4) / 5;
  const scale = Math.min((width * inner) / gw, (height * inner) / gh);
  const rw = Math.max(1, Math.round(gw * scale));
  const rh = Math.max(1, Math.round(gh * scale));
  const offset = { left: Math.round((width - rw) / 2), top: Math.round((height - rh) / 2) };

  const garment = await sharp(cut.data, { raw: { width: cut.width, height: cut.height, channels: 4 } })
    .extract({ left, top, width: gw, height: gh })
    .resize(rw, rh, { kernel: 'lanczos3' })
    .png()
    .toBuffer();
  const card = sharp({ create: { width, height, channels: 3, background: BACKGROUND } }).composite([
    { input: garment, ...offset },
  ]);
  const data = await card.webp({ quality: WEBP_QUALITY }).toBuffer(); // no metadata is carried over

  // Where the garment sits in the card, to compare its colour there with the clean copy.
  const placedPng = await sharp(garment)
    .extend({
      top: offset.top,
      left: offset.left,
      bottom: height - rh - offset.top,
      right: width - rw - offset.left,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
  const placed = await raw(placedPng, 4);
  const out = await raw(data, 3);
  const before = meanLab(cleanPx, (p) => cut.data[p * 4 + 3]! > MASK_ALPHA);
  const after = meanLab(out, (p) => placed.data[p * 4 + 3]! > SOLID_ALPHA);
  if (!before || !after) return { status: 'FAILED' };

  const colorDelta = deltaE2000(before, after);
  return { status: colorDelta > COLOR_CHANGE_LIMIT ? 'COLOR_CHANGED' : 'READY', data, colorDelta };
}
