/**
 * Photo styling: cutout from the AI service, then a 4:5 card on the product background.
 * Colours are never touched: the garment's own pixels are resized and encoded, nothing else, and
 * the result is compared with the clean copy before it may be used. The garment's interior is made
 * fully opaque first, so the background shows only through its soft edge (final review 2).
 */
import sharp from 'sharp';
import { COLOR_CHANGE_LIMIT, SOFT_MASK_LIMIT, deltaE2000, rgbToLab, type Lab } from '@newlook/core/color';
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
/** The alpha above which a pixel is visible at all; faint haze from the model, at or under it, is not. */
const VISIBLE_ALPHA = 16;
/** A cutout that keeps under 5 % or over 95 % of the photo found nothing useful. */
const MIN_COVERAGE = 0.05;
const MAX_COVERAGE = 0.95;
const MARGIN = 0.08;
const MAX_SIDE = 2000;
const MIN_SIDE = 400;
const WEBP_QUALITY = 82;
/** The garment's soft edge, kept as the model gave it, in px of the card. Inside it the garment is opaque. */
const EDGE_PX = 3;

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

/** How far the trim box may grow into the soft fringe under MASK_ALPHA, in edge bands. */
const FRINGE_BANDS = 2;
const INNER = 1 - 2 * MARGIN;

/** The 4:5 card for a trimmed garment of gw × gh cutout px, and the garment's scale into it. */
function fit(gw: number, gh: number) {
  const wanted = Math.max(gh / INNER, (gw * 1.25) / INNER); // card height at scale 1
  const height = Math.min(MAX_SIDE, Math.max(MIN_SIDE, 5 * Math.round(wanted / 5)));
  const width = (height * 4) / 5;
  return { width, height, scale: Math.min((width * INNER) / gw, (height * INNER) / gh) };
}

/** The edge band in px of the cutout, for a cutout resized by `scale` into the card: rounded up, at least 1. */
export function bandPx(scale: number): number {
  return Math.max(1, Math.ceil(EDGE_PX / scale));
}

/**
 * The garment's interior: its mask (alpha > MASK_ALPHA) eroded by `edge` px (`eroded`). Sets alpha 255 there,
 * in place, and leaves every other pixel's alpha as the model gave it. Returns the interior, 1 or 0
 * per pixel; outside the photo counts as not garment.
 */
export function solidInterior(rgba: Buffer, width: number, height: number, edge: number): Uint8Array {
  const interior = eroded(rgba, width, height, MASK_ALPHA, edge);
  for (let p = 0; p < width * height; p++) if (interior[p]) rgba[p * 4 + 3] = 255;
  return interior;
}

/**
 * The pixels whose alpha is over `above`, eroded by `edge` px with a square window, as two
 * separable min filters (one pass per axis, each linear in the pixels). 1 or 0 per pixel; outside
 * the photo counts as not in.
 */
function eroded(rgba: Buffer, width: number, height: number, above: number, edge: number): Uint8Array {
  const rows = new Uint8Array(width * height);
  const zeros = new Int32Array(Math.max(width, height) + 1); // running count of pixels not in
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++)
      zeros[x + 1] = zeros[x]! + (rgba[(y * width + x) * 4 + 3]! > above ? 0 : 1);
    for (let x = edge; x < width - edge; x++)
      if (zeros[x + edge + 1] === zeros[x - edge]) rows[y * width + x] = 1;
  }
  const out = new Uint8Array(width * height);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) zeros[y + 1] = zeros[y]! + (rows[y * width + x] ? 0 : 1);
    for (let y = edge; y < height - edge; y++)
      if (zeros[y + edge + 1] === zeros[y - edge]) out[y * width + x] = 1;
  }
  return out;
}

/**
 * How much of the garment is partly transparent inside, where the colour check can't see it: of
 * the visible garment (alpha > VISIBLE_ALPHA) past the soft edge band at its outline (`edge` px,
 * the same band as solidInterior's), the share with alpha at or under MASK_ALPHA. A normal soft
 * edge lies in the band, so it never counts. 0 when nothing is left past the band.
 */
export function softMaskShare(rgba: Buffer, width: number, height: number, edge: number): number {
  const inside = eroded(rgba, width, height, VISIBLE_ALPHA, edge);
  let all = 0;
  let soft = 0;
  for (let p = 0; p < width * height; p++) {
    if (!inside[p]) continue;
    all++;
    if (rgba[p * 4 + 3]! <= MASK_ALPHA) soft++;
  }
  return all === 0 ? 0 : soft / all;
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

  // Trim to the garment, its soft fringe included, then fit it inside the 4:5 card with the
  // margin all round. The box of alpha > MASK_ALPHA would cut the fringe under it, and a straight
  // side (a hem, the shoulders) would lose all of it (final review 2, re-review). So the box grows
  // over the rows and columns next to it that still hold alpha > 0, at most FRINGE_BANDS edge
  // bands, so a faint speck farther off can't stretch it.
  const cap = FRINGE_BANDS * bandPx(fit(right - left + 1, bottom - top + 1).scale);
  const alphaIn = (x0: number, x1: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) if (cut.data[(y * cut.width + x) * 4 + 3]! > 0) return true;
    return false;
  };
  for (let n = 0; n < cap && left > 0 && alphaIn(left - 1, left - 1, top, bottom); n++) left--;
  for (let n = 0; n < cap && right < cut.width - 1 && alphaIn(right + 1, right + 1, top, bottom); n++)
    right++;
  for (let n = 0; n < cap && top > 0 && alphaIn(left, right, top - 1, top - 1); n++) top--;
  for (let n = 0; n < cap && bottom < cut.height - 1 && alphaIn(left, right, bottom + 1, bottom + 1); n++)
    bottom++;
  const gw = right - left + 1;
  const gh = bottom - top + 1;
  const { width, height, scale } = fit(gw, gh);
  const rw = Math.max(1, Math.round(gw * scale));
  const rh = Math.max(1, Math.round(gh * scale));
  const offset = { left: Math.round((width - rw) / 2), top: Math.round((height - rh) / 2) };

  // A garment that is largely partly transparent inside, past its soft edge, would be blended with
  // the background where the interior's check can't see it: FAILED, so the clean copy stays
  // (Ibrahim, 2026-12-06; the limit is provisional until Task 5).
  if (softMaskShare(cut.data, cut.width, cut.height, bandPx(scale)) > SOFT_MASK_LIMIT)
    return { status: 'FAILED' };

  // Inside the band the garment is opaque, so nothing there is blended with the background.
  const interior = solidInterior(cut.data, cut.width, cut.height, bandPx(scale));

  const garment = await sharp(cut.data, { raw: { width: cut.width, height: cut.height, channels: 4 } })
    .extract({ left, top, width: gw, height: gh })
    .resize(rw, rh, { kernel: 'lanczos3' })
    .png()
    .toBuffer();
  const card = sharp({ create: { width, height, channels: 3, background: BACKGROUND } }).composite([
    { input: garment, ...offset },
  ]);
  const data = await card.webp({ quality: WEBP_QUALITY }).toBuffer(); // no metadata is carried over

  // The interior, through the same trim, resize and placement: only pixels that stay fully
  // interior count, not the resampled pixels at its boundary. "before" and "after" are measured
  // over the same region, so any blending inside the garment counts.
  const mask = Buffer.alloc(cut.width * cut.height);
  for (let p = 0; p < mask.length; p++) mask[p] = interior[p]! * 255;
  const placed = await sharp(mask, { raw: { width: cut.width, height: cut.height, channels: 1 } })
    .extract({ left, top, width: gw, height: gh })
    .resize(rw, rh, { kernel: 'lanczos3' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = placed.info.channels;
  const out = await raw(data, 3);
  const before = meanLab(cleanPx, (p) => interior[p] === 1);
  const after = meanLab(out, (p) => {
    const x = (p % width) - offset.left;
    const y = Math.floor(p / width) - offset.top;
    return x >= 0 && x < rw && y >= 0 && y < rh && placed.data[(y * rw + x) * ch] === 255;
  });
  // No interior (a garment thinner than its band): FAILED, so the clean copy stays and the photo
  // gets "جرّب تاني", rather than a check over pixels that may be blended.
  if (!before || !after) return { status: 'FAILED' };

  const colorDelta = deltaE2000(before, after);
  return { status: colorDelta > COLOR_CHANGE_LIMIT ? 'COLOR_CHANGED' : 'READY', data, colorDelta };
}
