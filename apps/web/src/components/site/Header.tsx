/**
 * The site header, as in the frozen screens.
 * Mobile: menu (or back on the product page), the logo, EN/عربي, then the page's icon:
 * WhatsApp on home, search on the catalog, share on the product page.
 * Desktop (≥ 1024px): logo, the five links, search, the language link and "واتساب".
 */
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { OCCASIONS, whatsappLink } from '@newlook/core';
import type { AppLocale } from '@/i18n/routing';
import { shopInfo } from '@/lib/site/data';
import { localePath } from '@/lib/site/paths';
import { Icon } from './Icon';
import { LanguageSwitch } from './LanguageSwitch';
import { SideMenu } from './SideMenu';
import s from './site.module.css';

export type HeaderVariant = 'home' | 'catalog' | 'product' | 'plain';

/** "/collection/work" → hrefs for both languages (Arabic carries lang=ar for the proxy). */
export function languageHrefs(path: string) {
  const en = localePath('en', path);
  const ar = `${path}${path.includes('?') ? '&' : '?'}lang=ar`;
  return { ar, en };
}

export function Logo({ locale, size = 'mobile' }: { locale: AppLocale; size?: 'mobile' | 'desktop' }) {
  return (
    <a
      href={localePath(locale, '/')}
      className={s.logoLink}
      aria-label={locale === 'ar' ? 'الرئيسية' : 'Home'}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- static SVG logo */}
      <img
        src="/brand/newlook-logo-light.svg"
        alt=""
        width={size === 'desktop' ? 186 : 140}
        height={size === 'desktop' ? 48 : 36}
        className={size === 'desktop' ? s.logoDesktop : s.logoMobile}
      />
    </a>
  );
}

export async function Header({
  locale,
  variant,
  path,
  current,
  action,
}: {
  locale: AppLocale;
  variant: HeaderVariant;
  /** This page without the locale prefix, for the language switch: "/", "/collection/work", … */
  path: string;
  /** The desktop link to underline. */
  current?: 'home' | 'collection';
  /** The mobile end icon for catalog (search) and product (share) pages. */
  action?: ReactNode;
}) {
  const t = await getTranslations({ locale, namespace: 'nav' });
  const to = await getTranslations({ locale, namespace: 'occasions' });
  const shop = await shopInfo();
  const wa = whatsappLink(shop.whatsappNumber);
  const lang = languageHrefs(path);
  const other: AppLocale = locale === 'ar' ? 'en' : 'ar';
  const home = localePath(locale, '/');
  const links = [
    { key: 'home', href: home, label: t('home'), icon: 'home' as const },
    {
      key: 'collection',
      href: localePath(locale, '/collection'),
      label: t('collection'),
      icon: 'collection' as const,
    },
    { key: 'story', href: localePath(locale, '/#story'), label: t('story'), icon: 'story' as const },
    {
      key: 'service',
      href: localePath(locale, '/#service'),
      label: t('service'),
      icon: 'alterations' as const,
    },
    { key: 'visit', href: localePath(locale, '/#visit'), label: t('visit'), icon: 'map' as const },
  ];

  const switchLink = (
    <LanguageSwitch href={lang[other]} to={other} label={t('switchLabel')} className={s.langPill}>
      {t('switchShort')}
    </LanguageSwitch>
  );

  return (
    <header className={s.header}>
      {/* Mobile */}
      <div className={s.headerMobile}>
        {variant === 'product' ? (
          <a href={localePath(locale, '/collection')} className={s.iconButton} aria-label={t('back')}>
            <Icon name={locale === 'ar' ? 'back' : 'backLtr'} />
          </a>
        ) : variant === 'plain' ? (
          <span className={s.iconSpacer} aria-hidden="true" />
        ) : (
          <SideMenu
            locale={locale}
            logo={<Logo locale={locale} />}
            links={links.map(({ href, label, icon }) => ({ href, label, icon }))}
            occasions={OCCASIONS.map((o) => ({
              href: localePath(locale, `/collection/${o.slug}`),
              label: to(o.key),
            }))}
            whatsappHref={wa}
            hours={shop.openingHours}
            timezone={shop.timezone}
            arabicHref={lang.ar}
            englishHref={lang.en}
          />
        )}
        <Logo locale={locale} />
        <div className={s.headerEnd}>
          {switchLink}
          {variant === 'home' ? (
            <a
              href={wa}
              className={s.iconButtonAccent}
              aria-label={t('whatsapp')}
              target="_blank"
              rel="noopener"
            >
              <Icon name="whatsapp" />
            </a>
          ) : variant === 'plain' ? null : (
            action
          )}
        </div>
      </div>

      {/* Desktop */}
      <div className={s.headerDesktop}>
        <Logo locale={locale} size="desktop" />
        <nav className={s.deskNav} aria-label={t('menu')}>
          {links.map((l) => (
            <a
              key={l.key}
              href={l.href}
              className={s.deskLink}
              aria-current={current === l.key ? 'page' : undefined}
            >
              {l.label}
            </a>
          ))}
        </nav>
        <div className={s.headerEnd}>
          <a
            href={`${localePath(locale, '/collection')}#search`}
            className={s.iconButton}
            aria-label={t('search')}
          >
            <Icon name="search" />
          </a>
          {switchLink}
          <a href={wa} className={s.deskWhatsapp} target="_blank" rel="noopener">
            <Icon name="whatsapp" size={20} />
            {t('whatsapp')}
          </a>
        </div>
      </div>
    </header>
  );
}
