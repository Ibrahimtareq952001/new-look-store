import { COLOR_CHANGE_LIMIT, SOFT_MASK_LIMIT, deltaE2000, rgbToLab, type Lab } from '@newlook/core/color';
import sharp from 'sharp';
import type { AiClient } from './ai-client';
import { bandPx, softMaskShare, solidInterior, styleImage } from './style';
import { alphaCutout, ellipseCutout, photo, rectCutout, softCutout } from './test-support';

const aiReturning = (make: (clean: Buffer) => Promise<Buffer>): Pick<AiClient, 'cutout'> => ({
  cutout: make,
});

describe('styleImage', () => {
  it("keeps the garment's colour", async () => {
    const clean = await photo([58, 90, 140]);
    const r = await styleImage({ ai: aiReturning((c) => ellipseCutout(c)) }, clean);
    expect(r.status).toBe('READY');
    expect(r.colorDelta).toBeLessThan(1);
    expect(r.data).toBeInstanceOf(Buffer);
  });

  it('a cutout that greys a white shirt is COLOR_CHANGED', async () => {
    const clean = await photo([240, 238, 232]);
    const r = await styleImage({ ai: aiReturning((c) => ellipseCutout(c, { darken: 0.75 })) }, clean);
    expect(r.status).toBe('COLOR_CHANGED');
    expect(r.colorDelta).toBeGreaterThan(COLOR_CHANGE_LIMIT);
    // The rejected card is returned too, so the admin can show it beside the original (Task 9b).
    expect(r.data).toBeInstanceOf(Buffer);
    expect((await sharp(r.data!).metadata()).format).toBe('webp');
  });

  it('a near-empty mask fails', async () => {
    const clean = await photo();
    const r = await styleImage({ ai: aiReturning((c) => ellipseCutout(c, { fraction: 0.03 })) }, clean);
    expect(r).toEqual({ status: 'FAILED' });
  });

  it('an all-zero mask fails', async () => {
    const clean = await photo();
    const r = await styleImage({ ai: aiReturning((c) => ellipseCutout(c, { fraction: 0 })) }, clean);
    expect(r).toEqual({ status: 'FAILED' });
  });

  it('a full mask fails', async () => {
    const clean = await photo();
    const full = (c: Buffer) => sharp(c).ensureAlpha().png().toBuffer(); // every pixel opaque
    expect(await styleImage({ ai: aiReturning(full) }, clean)).toEqual({ status: 'FAILED' });
  });

  it('the output is 4:5 on #ECEBE8', async () => {
    const clean = await photo();
    const r = await styleImage({ ai: aiReturning((c) => ellipseCutout(c)) }, clean);
    const { data, info } = await sharp(r.data!).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(info.width * 5).toBe(info.height * 4);
    expect(Math.max(info.width, info.height)).toBeLessThanOrEqual(2000);
    const meta = await sharp(r.data!).metadata();
    expect(meta.format).toBe('webp');
    const corner = [data[0]!, data[1]!, data[2]!];
    // #ECEBE8 = 236, 235, 232 (lossy WebP flattens a flat colour's chroma by a few steps; that is under 2 Delta E)
    [236, 235, 232].forEach((v, i) => expect(Math.abs(corner[i]! - v)).toBeLessThanOrEqual(4));
  });

  it('keeps the garment inside an 8 % margin, centred', async () => {
    const clean = await photo([58, 90, 140], [1000, 1000]);
    const r = await styleImage({ ai: aiReturning((c) => ellipseCutout(c, { fraction: 0.6 })) }, clean);
    const { data, info } = await sharp(r.data!).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const isBg = (x: number, y: number) => {
      const o = (y * info.width + x) * 3;
      return (
        Math.abs(data[o]! - 236) < 6 && Math.abs(data[o + 1]! - 235) < 6 && Math.abs(data[o + 2]! - 232) < 6
      );
    };
    let minX = info.width;
    let maxX = 0;
    let minY = info.height;
    let maxY = 0;
    for (let y = 0; y < info.height; y++)
      for (let x = 0; x < info.width; x++)
        if (!isBg(x, y)) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
    expect(minX).toBeGreaterThanOrEqual(info.width * 0.08 - 6);
    expect(minY).toBeGreaterThanOrEqual(info.height * 0.08 - 6);
    expect(maxX).toBeLessThanOrEqual(info.width * 0.92 + 6);
    expect(maxY).toBeLessThanOrEqual(info.height * 0.92 + 6);
    expect(Math.abs(minX - (info.width - 1 - maxX))).toBeLessThanOrEqual(4);
    expect(Math.abs(minY - (info.height - 1 - maxY))).toBeLessThanOrEqual(4);
  });

  it('the output has no EXIF, even when the input has some', async () => {
    const clean = await photo([58, 90, 140], [800, 1000], true);
    expect((await sharp(clean).metadata()).exif).toBeDefined(); // the input really has EXIF
    const withExif = (c: Buffer) => ellipseCutout(c, { exif: true });
    const cut = await withExif(clean);
    expect((await sharp(cut).metadata()).exif).toBeDefined(); // and so does the cutout
    const r = await styleImage({ ai: aiReturning(async () => cut) }, clean);
    expect(r.status).toBe('READY');
    const meta = await sharp(r.data!).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
  });
});

const NAVY: [number, number, number] = [30, 41, 71];
const BG: [number, number, number] = [236, 235, 232];

/** A photo of one flat colour, so every garment pixel should come out the same. */
const flat = (rgb: [number, number, number], [width, height]: [number, number] = [800, 1000]) =>
  sharp({ create: { width, height, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } })
    .jpeg({ quality: 92 })
    .toBuffer();

type Px = { data: Buffer; width: number; height: number };
const pixels = async (img: Buffer): Promise<Px> => {
  const { data, info } = await sharp(img).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};
const labAt = (px: Px, x: number, y: number): Lab => {
  const o = (y * px.width + x) * 3;
  return rgbToLab(px.data[o]!, px.data[o + 1]!, px.data[o + 2]!);
};
const labOf = (rgb: [number, number, number]) => rgbToLab(...rgb);

/** The points inside an ellipse centred in a box, its radii `k` times the box's half-sides. */
function* ellipse(box: { left: number; top: number; right: number; bottom: number }, k: number) {
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const rx = ((box.right - box.left) / 2) * k;
  const ry = ((box.bottom - box.top) / 2) * k;
  for (let y = Math.ceil(cy - ry); y <= cy + ry; y++)
    for (let x = Math.ceil(cx - rx); x <= cx + rx; x++)
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) yield [x, y] as const;
}

/** The box of the card's pixels that are not the background: where the garment landed, read off the card itself. */
function garmentBox(px: Px) {
  const box = { left: px.width, top: px.height, right: -1, bottom: -1 };
  for (let y = 0; y < px.height; y++)
    for (let x = 0; x < px.width; x++) {
      const o = (y * px.width + x) * 3;
      const off =
        Math.abs(px.data[o]! - BG[0]) + Math.abs(px.data[o + 1]! - BG[1]) + Math.abs(px.data[o + 2]! - BG[2]);
      if (off < 30) continue;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
    }
  return box;
}

const meanOf = (labs: Lab[]): Lab => ({
  l: labs.reduce((s, c) => s + c.l, 0) / labs.length,
  a: labs.reduce((s, c) => s + c.a, 0) / labs.length,
  b: labs.reduce((s, c) => s + c.b, 0) / labs.length,
});

describe('a soft mask (final review 2, Critical 1)', () => {
  for (const interior of [225, 205]) {
    it(`a navy piece whose mask is ${interior} inside keeps its colour, and colorDelta says what the card shows`, async () => {
      const clean = await flat(NAVY);
      const r = await styleImage({ ai: aiReturning((c) => softCutout(c, { interior })) }, clean);
      expect(r.status).toBe('READY');

      // The clean copy's colour inside the garment (the cutout's ellipse is half the photo's area).
      const src = await pixels(clean);
      const rx = (src.width / 2) * Math.sqrt(0.5);
      const ry = (src.height / 2) * Math.sqrt(0.5);
      const srcBox = {
        left: src.width / 2 - rx,
        right: src.width / 2 + rx,
        top: src.height / 2 - ry,
        bottom: src.height / 2 + ry,
      };
      const before = meanOf([...ellipse(srcBox, 0.85)].map(([x, y]) => labAt(src, x, y)));

      // The card's colour inside the garment, away from its edge.
      const card = await pixels(r.data!);
      const inside = [...ellipse(garmentBox(card), 0.85)].map(([x, y]) => labAt(card, x, y));
      const worst = inside.reduce((m, c) => Math.max(m, deltaE2000(before, c)), 0);
      expect(worst).toBeLessThan(2);
      expect(Math.abs(r.colorDelta! - deltaE2000(before, meanOf(inside)))).toBeLessThan(0.5);
    });
  }

  it('a cutout that greys a white shirt under a soft mask is still COLOR_CHANGED', async () => {
    const clean = await photo([240, 238, 232]);
    const r = await styleImage(
      { ai: aiReturning((c) => softCutout(c, { interior: 225, ramp: 12, darken: 0.75 })) },
      clean,
    );
    expect(r.status).toBe('COLOR_CHANGED');
    expect(r.colorDelta).toBeGreaterThan(COLOR_CHANGE_LIMIT);
  });

  it('the edge stays soft, and inside it the garment is opaque', async () => {
    const clean = await flat(NAVY);
    const r = await styleImage({ ai: aiReturning((c) => softCutout(c, { interior: 230, ramp: 16 })) }, clean);
    expect(r.status).toBe('READY');
    const card = await pixels(r.data!);
    const box = garmentBox(card);
    const y = Math.round(box.top + (box.bottom - box.top) * 0.25); // off the box's own edge, where the trim is
    const cx = Math.round((box.left + box.right) / 2);
    const navy = labOf(NAVY);
    const bg = labOf(BG);
    const kinds: ('garment' | 'edge' | 'bg')[] = [];
    for (let x = cx; x < card.width; x++) {
      const c = labAt(card, x, y);
      kinds.push(deltaE2000(c, navy) < 2 ? 'garment' : deltaE2000(c, bg) < 2 ? 'bg' : 'edge');
    }
    // From the centre outwards: the garment itself, then a band that is neither, then the background.
    const firstEdge = kinds.indexOf('edge');
    const lastEdge = kinds.lastIndexOf('edge');
    // The garment runs out to its edge band, not only its solid core (a quarter of the radius).
    expect(firstEdge).toBeGreaterThan(0.8 * lastEdge);
    expect(kinds.slice(0, firstEdge).every((k) => k === 'garment')).toBe(true);
    expect(kinds.slice(firstEdge, lastEdge + 1).every((k) => k === 'edge')).toBe(true);
    expect(lastEdge - firstEdge + 1).toBeGreaterThanOrEqual(3);
    expect(kinds.slice(lastEdge + 1).every((k) => k === 'bg')).toBe(true);
  });
});

describe('a straight soft edge (final review 2, re-review)', () => {
  /** Pixels from the card's centre out to one side: garment, the soft band, then background. */
  const kindsTo = (card: Px, dx: number, dy: number) => {
    const box = garmentBox(card);
    let x = Math.round((box.left + box.right) / 2);
    let y = Math.round((box.top + box.bottom) / 2);
    const navy = labOf(NAVY);
    const bg = labOf(BG);
    const kinds: ('garment' | 'edge' | 'bg')[] = [];
    for (; x >= 0 && x < card.width && y >= 0 && y < card.height; x += dx, y += dy) {
      const c = labAt(card, x, y);
      kinds.push(deltaE2000(c, navy) < 2 ? 'garment' : deltaE2000(c, bg) < 2 ? 'bg' : 'edge');
    }
    return kinds;
  };

  it('a hem and straight sides keep their soft fringe, on every side', async () => {
    const clean = await flat(NAVY);
    const r = await styleImage({ ai: aiReturning((c) => rectCutout(c, { ramp: 8 })) }, clean);
    expect(r.status).toBe('READY');
    const card = await pixels(r.data!);
    for (const [dx, dy, side] of [
      [1, 0, 'one side'],
      [-1, 0, 'the other side'],
      [0, 1, 'the hem'],
      [0, -1, 'the shoulders'],
    ] as const) {
      const kinds = kindsTo(card, dx, dy);
      const firstBg = kinds.indexOf('bg');
      const lastGarment = kinds.slice(0, firstBg).lastIndexOf('garment');
      expect(kinds[0], side).toBe('garment');
      // Not from garment to background in one pixel: at least EDGE_PX (3) card px in between,
      // and no garment beyond them. (A pixel at either end of the band may read either way.)
      expect(firstBg - lastGarment - 1, side).toBeGreaterThanOrEqual(3);
      expect(kinds.slice(firstBg).includes('garment'), side).toBe(false);
    }
  });

  it('a stray faint speck away from the garment does not move or shrink it on the card', async () => {
    const clean = await flat(NAVY);
    const plain = await styleImage({ ai: aiReturning((c) => rectCutout(c, { ramp: 8 })) }, clean);
    const specked = await styleImage(
      {
        ai: aiReturning((c) =>
          rectCutout(c, {
            ramp: 8,
            specks: [
              [20, 20],
              [780, 980],
              [400, 60],
            ],
          }),
        ),
      },
      clean,
    );
    expect(specked.status).toBe('READY');
    const a = await pixels(plain.data!);
    const b = await pixels(specked.data!);
    expect([b.width, b.height]).toEqual([a.width, a.height]);
    expect(garmentBox(b)).toEqual(garmentBox(a));
  });
});

describe('a mostly soft mask inside the garment is FAILED (fix wave 3, item 1)', () => {
  /** An ellipse of the photo, `k` of its half-sides, as the re-review's probe draws it. */
  const inEllipse = (x: number, y: number, w: number, h: number, k: number) =>
    ((x - w / 2) / (w * k)) ** 2 + ((y - h / 2) / (h * k)) ** 2 <= 1;
  /** A hard-edged ellipse (half the photo) with square holes of alpha 150, `side` px every 36 px. */
  const holes = (side: number) => (x: number, y: number, w: number, h: number) =>
    !inEllipse(x, y, w, h, Math.sqrt(0.5) / 2) ? 0 : x % 36 < side && y % 36 < side ? 150 : 255;

  it("the re-review's probe: alpha 190 around an opaque core is FAILED, not READY", async () => {
    const clean = await flat(NAVY);
    const probe = (x: number, y: number, w: number, h: number) =>
      !inEllipse(x, y, w, h, 0.4) ? 0 : inEllipse(x, y, w, h, 0.25) ? 255 : 190;
    const r = await styleImage({ ai: aiReturning((c) => alphaCutout(c, probe)) }, clean);
    expect(r).toEqual({ status: 'FAILED' });
  });

  it('a garment at alpha 190 all through is FAILED', async () => {
    const clean = await flat(NAVY);
    const r = await styleImage({ ai: aiReturning((c) => softCutout(c, { interior: 190, core: 0 })) }, clean);
    expect(r).toEqual({ status: 'FAILED' });
  });

  it('a normal garment, opaque inside with a soft edge, stays READY: the edge band does not count', async () => {
    const clean = await flat(NAVY);
    for (const cut of [
      (c: Buffer) => rectCutout(c, { ramp: 8 }),
      (c: Buffer) => softCutout(c, { interior: 230, ramp: 16 }),
    ])
      expect((await styleImage({ ai: aiReturning(cut) }, clean)).status).toBe('READY');
  });

  it('a garment just under the limit, about 5 % partial pixels inside, stays READY', async () => {
    const clean = await flat(NAVY);
    const cut = await alphaCutout(clean, holes(8)); // 64 of every 1296 px: 4.9 %
    const { data, info } = await sharp(cut).raw().toBuffer({ resolveWithObject: true });
    const share = softMaskShare(data, info.width, info.height, 3);
    expect(share).toBeGreaterThan(0.04);
    expect(share).toBeLessThan(SOFT_MASK_LIMIT);
    const r = await styleImage({ ai: aiReturning(async () => cut) }, clean);
    expect(r.status).toBe('READY');
  });

  it('a garment over the limit, about 15 % partial pixels inside, is FAILED', async () => {
    const clean = await flat(NAVY);
    const r = await styleImage({ ai: aiReturning((c) => alphaCutout(c, holes(14))) }, clean); // 15.1 %
    expect(r).toEqual({ status: 'FAILED' });
  });
});

describe('softMaskShare', () => {
  // A 40 x 40 cutout: a 20 x 20 square, its outer 3 px ring at alpha 100, opaque inside it.
  const square = (haze = 0) => {
    const w = 40;
    const rgba = Buffer.alloc(w * w * 4);
    for (let y = 0; y < w; y++)
      for (let x = 0; x < w; x++) {
        const d = Math.min(x - 10, 29 - x, y - 10, 29 - y);
        rgba[(y * w + x) * 4 + 3] = d < 0 ? haze : d < 3 ? 100 : 255;
      }
    return rgba;
  };

  it('a soft ring no wider than the band does not count', () => {
    expect(softMaskShare(square(), 40, 40, 3)).toBe(0);
  });

  it('faint haze at or under alpha 16 is not the garment', () => {
    expect(softMaskShare(square(16), 40, 40, 3)).toBe(0);
  });

  it('partial pixels inside, past the band, count against the visible garment past the band', () => {
    const rgba = square();
    for (let y = 18; y < 22; y++) for (let x = 18; x < 22; x++) rgba[(y * 40 + x) * 4 + 3] = 150;
    expect(softMaskShare(rgba, 40, 40, 3)).toBeCloseTo(16 / 196, 6);
  });

  it('alpha 200 is partial; 201 is not', () => {
    const rgba = square();
    rgba[(20 * 40 + 20) * 4 + 3] = 200;
    rgba[(21 * 40 + 21) * 4 + 3] = 201;
    expect(softMaskShare(rgba, 40, 40, 3)).toBeCloseTo(1 / 196, 6);
  });
});

describe('solidInterior', () => {
  // A 40 x 40 cutout: a 20 x 20 square whose outer 4 px ring falls 240, 230, 220, 210 to the outside.
  const square = () => {
    const w = 40;
    const rgba = Buffer.alloc(w * w * 4);
    for (let y = 0; y < w; y++)
      for (let x = 0; x < w; x++) {
        const d = Math.min(x - 10, 29 - x, y - 10, 29 - y); // px inward from the square's edge
        rgba[(y * w + x) * 4 + 3] = d < 0 ? 0 : d >= 4 ? 205 : 210 + 10 * d;
      }
    return rgba;
  };

  it('makes the mask, eroded by the band, fully opaque, and leaves the band and outside as the model gave them', () => {
    const rgba = square();
    const before = Buffer.from(rgba);
    const interior = solidInterior(rgba, 40, 40, 3);
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 40; x++) {
        const p = y * 40 + x;
        const d = Math.min(x - 10, 29 - x, y - 10, 29 - y);
        expect(interior[p]).toBe(d >= 3 ? 1 : 0);
        expect(rgba[p * 4 + 3]).toBe(d >= 3 ? 255 : before[p * 4 + 3]);
      }
  });

  it('a garment thinner than the band has no interior', () => {
    const rgba = square();
    expect(solidInterior(rgba, 40, 40, 10).some((v) => v === 1)).toBe(false);
  });
});

describe('bandPx', () => {
  it('is 3 card px in cutout px, rounded up, at least 1', () => {
    expect(bandPx(1)).toBe(3);
    expect(bandPx(0.5)).toBe(6);
    expect(bandPx(0.4)).toBe(8);
    expect(bandPx(2)).toBe(2);
    expect(bandPx(10)).toBe(1);
  });
});
