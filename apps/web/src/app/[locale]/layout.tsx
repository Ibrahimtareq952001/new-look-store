import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, dirOf } from '@/i18n/routing';
import { alternates } from '@/lib/seo/alternates';
import { openGraph } from '@/lib/seo/meta';
import { siteUrl } from '@/lib/site/media';
import { localePath } from '@/lib/site/paths';
import '../globals.css';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'meta' });
  const isPublic = process.env.SITE_PUBLIC === 'true';
  return {
    metadataBase: new URL(siteUrl()),
    title: t('title'),
    description: t('description'),
    alternates: alternates('/', undefined, locale),
    openGraph: openGraph(locale, {
      title: t('title'),
      description: t('description'),
      url: localePath(locale, '/'),
    }),
    // Hidden launch (design §13.5): nothing is indexed until launch day.
    robots: isPublic ? undefined : { index: false, follow: false },
    icons: { icon: '/brand/newlook-icon.svg' },
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <body>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
