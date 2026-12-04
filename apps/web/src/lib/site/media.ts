/** Product photos live in the public bucket. P6 resizes them; until then they show as stored. */
export function mediaUrl(key: string): string {
  const base = (process.env.S3_PUBLIC_URL ?? 'http://localhost:8333/public').replace(/\/+$/, '');
  return `${base}/${key.replace(/^\/+/, '')}`;
}

/** The absolute site URL, for WhatsApp links, canonical URLs and Open Graph. */
export function siteUrl(): string {
  return (process.env.SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
}
