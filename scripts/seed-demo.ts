/**
 * pnpm db:seed:demo: demo products for local development (packages/db/src/demo.ts),
 * plus a plain silhouette in each colour, uploaded to the public bucket under demo/.
 * Refuses to run when SITE_PUBLIC=true, so demo data never reaches a public site.
 */
import { pathToFileURL } from 'node:url';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { createDb } from '@newlook/db';
import { seedDemo } from '@newlook/db/demo';
import { refuseUnlessDevDatabase } from '@newlook/db/guard';
import { createS3Client, s3ConfigFromEnv } from '@newlook/db/s3';
import { ensureBuckets } from './ensure-buckets';

/** A jacket silhouette in the colour, on a transparent 4:5 canvas (the card shape). */
export function demoSilhouette(hex: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" width="800" height="1000">
  <path fill="${hex}" stroke="rgba(0,0,0,.18)" stroke-width="2" d="M150 70 L200 105 L250 70 L320 100 L360 230 L322 245 L305 190 L305 440 L95 440 L95 190 L78 245 L40 230 L80 100 Z"/>
  <path fill="none" stroke="rgba(0,0,0,.25)" stroke-width="2" d="M200 105 L200 440 M150 70 L185 200 L200 105 M250 70 L215 200 L200 105"/>
</svg>`;
}

export function refuseWhenPublic(env: NodeJS.ProcessEnv): void {
  if (env.SITE_PUBLIC === 'true')
    throw new Error('SITE_PUBLIC=true: demo data is for local development only');
}

async function main() {
  refuseWhenPublic(process.env);
  refuseUnlessDevDatabase(process.env.DATABASE_URL, process.env);
  const extra = Number(process.argv[2] ?? 0) || 0;
  const { db, pool } = createDb();
  const cfg = s3ConfigFromEnv();
  try {
    const { images } = await seedDemo(db, extra);
    await ensureBuckets(cfg);
    const s3 = createS3Client(cfg);
    for (const { key, hex } of images) {
      await s3.send(
        new PutObjectCommand({
          Bucket: cfg.publicBucket,
          Key: key,
          Body: demoSilhouette(hex),
          ContentType: 'image/svg+xml',
          CacheControl: 'public, max-age=3600',
        }),
      );
    }
    s3.destroy();
    console.log(`Demo data ready: ${images.length} photos in ${cfg.publicBucket}/demo/`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
