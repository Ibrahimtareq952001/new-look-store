import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { OCCASIONS } from '@newlook/core';
import { alternates } from '@/lib/seo/alternates';
import { codes } from '@/lib/site/data';
import { siteUrl } from '@/lib/site/media';

/** Every public page, Arabic first with its English twin. Empty until launch day (SITE_PUBLIC). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Read SITE_PUBLIC per request, so the same build can be switched on without a rebuild.
  await connection();
  if (process.env.SITE_PUBLIC !== 'true') return [];
  const base = siteUrl();
  const entry = (path: string, lastModified?: Date): MetadataRoute.Sitemap[number] => {
    const { languages } = alternates(path, base);
    return {
      url: languages.ar,
      lastModified,
      alternates: { languages: { ar: languages.ar, en: languages.en } },
    };
  };
  const products = await codes();
  return [
    entry('/'),
    entry('/collection'),
    ...OCCASIONS.map((o) => entry(`/collection/${o.slug}`)),
    ...products.map((p) => entry(`/p/${p.code}`, p.updatedAt)),
  ];
}
