import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { siteUrl } from '@/lib/site/media';

/** Hidden launch (design §13.5): disallow everything until SITE_PUBLIC is true. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  if (process.env.SITE_PUBLIC !== 'true') return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/admin' },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
