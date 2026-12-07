/**
 * Site (brand and mood) photos → apps/web/public/photos/{slot}.jpg, in true greyscale.
 * The generated sources came out sepia, so they are converted here (spec §5, photo rules).
 * Product photos never pass through this script: they keep their true colours.
 *
 *   pnpm --filter @newlook/scripts gen:photos -- --src ~/Downloads/NewLook
 *   pnpm --filter @newlook/scripts gen:photos -- --file <path> --slot <slot>   (one photo)
 *
 * The sources stay outside Git. Only the outputs are committed.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

export type SitePhoto =
  | 'hero-desktop'
  | 'hero-mobile'
  | 'occasion-weddings'
  | 'occasion-work'
  | 'occasion-casual'
  | 'occasion-winter'
  | 'numbers'
  | 'service'
  | 'story'
  | 'not-found'
  | 'og';

/** Spec §5, "الاختيارات الحالية". */
export const SITE_PHOTOS: Record<SitePhoto, string> = {
  'hero-desktop': 'Monochrome Tailor’s Workspace.png',
  'hero-mobile': 'Vintage Tailor’s Atelier Still Life.png',
  'occasion-weddings': 'Monochrome luxury menswear flat lay.png',
  'occasion-work': 'Elegant Formalwear Flat Lay.png',
  'occasion-casual': 'Moody Charcoal and Olive Menswear Flat Lay.png',
  'occasion-winter': 'Charcoal Winter Layers in Dramatic Light.png',
  numbers: 'Cinematic Tailor’s Fabric Shelves.png',
  service: 'Tailor’s Craft_ Pinning the Perfect Hem.png',
  story: 'Vintage Tailor’s Workbench-2.png',
  'not-found': 'Moody Wooden Hanger in Dramatic Light-2.png',
  og: 'Vintage Tailoring Tools on Dark Fabric.png',
};

const JPEG = { quality: 82, progressive: true, mozjpeg: true } as const;

/** Greyscale, longest side at most `maxSide` (never enlarged), no metadata, progressive JPEG. */
export async function makeSitePhoto(
  input: string,
  output: string,
  maxSide = 2400,
): Promise<{ width: number; height: number }> {
  const info = await sharp(input)
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
    .greyscale()
    .jpeg(JPEG)
    .toFile(output);
  return { width: info.width, height: info.height };
}

/** The share image: greyscale, 1200×630, cover crop. */
export async function makeOgImage(input: string, output: string): Promise<void> {
  await sharp(input)
    .rotate()
    .resize({ width: 1200, height: 630, fit: 'cover', position: 'attention' })
    .greyscale()
    .jpeg(JPEG)
    .toFile(output);
}

/** The largest max(R,G,B) − min(R,G,B) over all pixels; 0 for a 1-channel image. */
export async function maxChroma(path: string): Promise<number> {
  const { data, info } = await sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.channels < 3) return 0;
  let max = 0;
  for (let i = 0; i + 2 < data.length; i += info.channels) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const c = Math.max(r, g, b) - Math.min(r, g, b);
    if (c > max) max = c;
  }
  return max;
}

const DEFAULT_OUT = resolve(import.meta.dirname, '../apps/web/public/photos');

/** One photo into one slot: `<outDir>/<slot>.jpg` (og goes through makeOgImage). */
export async function convertOne(file: string, slot: SitePhoto, outDir = DEFAULT_OUT): Promise<string> {
  if (!Object.hasOwn(SITE_PHOTOS, slot)) {
    throw new Error(`Unknown slot "${slot}". Slots: ${Object.keys(SITE_PHOTOS).join(', ')}`);
  }
  if (!existsSync(file)) throw new Error(`Missing source for ${slot}: ${file}`);
  mkdirSync(outDir, { recursive: true });
  const output = join(outDir, `${slot}.jpg`);
  if (slot === 'og') await makeOgImage(file, output);
  else await makeSitePhoto(file, output);
  return output;
}

/** The value after `name`; undefined when the flag is absent; throws when it has no value or the next token is a flag. */
export function flag(argv: string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  if (at < 0) return undefined;
  const value = argv[at + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
  return value;
}

async function main(argv: string[]) {
  const file = flag(argv, '--file');
  const slotArg = flag(argv, '--slot');
  const out = flag(argv, '--out-dir') ?? DEFAULT_OUT;
  if (file || slotArg) {
    if (!file || !slotArg) throw new Error('Usage: gen:photos -- --file <path> --slot <slot> [--out-dir <folder>]');
    const written = await convertOne(file, slotArg as SitePhoto, out);
    console.log(`${slotArg}.jpg  → ${written}`);
    return;
  }
  const src = flag(argv, '--src');
  if (!src) {
    throw new Error(
      'Usage: gen:photos -- --src <folder with the approved photos>\n   or: gen:photos -- --file <path> --slot <slot>',
    );
  }
  mkdirSync(out, { recursive: true });

  for (const [slot, file] of Object.entries(SITE_PHOTOS) as [SitePhoto, string][]) {
    const input = join(src, file);
    if (!existsSync(input)) throw new Error(`Missing source for ${slot}: ${input}`);
    if (slot === 'og') {
      // Only used as the share image, so it is cropped to 1200×630 and nothing else.
      await makeOgImage(input, join(out, 'og.jpg'));
      console.log('og.jpg  1200×630');
      continue;
    }
    const size = await makeSitePhoto(input, join(out, `${slot}.jpg`));
    console.log(`${slot}.jpg  ${size.width}×${size.height}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
