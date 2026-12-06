import { COLOR_CHANGE_LIMIT } from '@newlook/core/color';
import sharp from 'sharp';
import type { AiClient } from './ai-client';
import { styleImage } from './style';
import { ellipseCutout, photo } from './test-support';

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
