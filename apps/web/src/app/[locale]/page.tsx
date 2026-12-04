import { setRequestLocale } from 'next-intl/server';
import { Footer } from '@/components/site/Footer';
import { Header } from '@/components/site/Header';
import type { AppLocale } from '@/i18n/routing';
import { jsonLdScript, localBusinessJsonLd } from '@/lib/seo/jsonld';
import { expertiseYears, shopInfo } from '@/lib/site/data';
import { siteUrl } from '@/lib/site/media';
import { Hero } from './home/Hero';
import h from './home/home.module.css';
import { NewArrivals } from './home/NewArrivals';
import { Numbers } from './home/Numbers';
import { Occasions } from './home/Occasions';
import { Service } from './home/Service';
import { Story } from './home/Story';
import { Visit } from './home/Visit';

// The home page, in the frozen order (Main / DeskMain boards).
export default async function Home({ params }: PageProps<'/[locale]'>) {
  const locale = (await params).locale as AppLocale;
  setRequestLocale(locale);
  const [years, shop] = await Promise.all([expertiseYears(), shopInfo()]);
  return (
    <>
      <Header locale={locale} variant="home" path="/" current="home" />
      <main className={h.home}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdScript(localBusinessJsonLd(shop, locale, siteUrl())) }}
        />
        <Hero locale={locale} years={years} />
        <Occasions locale={locale} />
        <NewArrivals locale={locale} />
        <Numbers locale={locale} years={years} />
        <Story locale={locale} />
        <Service locale={locale} />
        <Visit locale={locale} />
      </main>
      <Footer locale={locale} />
    </>
  );
}
