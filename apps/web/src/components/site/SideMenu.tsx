'use client';
/**
 * The side menu (StateMenu): pages, occasions, open status, WhatsApp and language.
 * A modal <dialog>: Escape and a tap outside close it, any link inside closes it,
 * and focus goes back to the menu button.
 */
import { useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { OpeningHours } from '@newlook/core/shop';
import type { AppLocale } from '@/i18n/routing';
import { Icon, type IconName } from './Icon';
import { LanguageSwitch } from './LanguageSwitch';
import { OpenStatus } from './OpenStatus';
import s from './site.module.css';

export type MenuLink = { href: string; label: string; icon: IconName };

export function SideMenu({
  locale,
  logo,
  links,
  occasions,
  whatsappHref,
  hours,
  timezone,
  arabicHref,
  englishHref,
}: {
  locale: AppLocale;
  logo: ReactNode;
  links: MenuLink[];
  occasions: { href: string; label: string }[];
  whatsappHref: string;
  hours: OpeningHours;
  timezone: string;
  arabicHref: string;
  englishHref: string;
}) {
  const t = useTranslations('nav');
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const open = () => dialog.current?.showModal();
  const close = () => dialog.current?.close();

  return (
    <>
      <button
        ref={button}
        type="button"
        className={s.iconButton}
        aria-label={t('menu')}
        aria-haspopup="dialog"
        onClick={open}
      >
        <Icon name="menu" />
      </button>
      <dialog
        ref={dialog}
        className={s.menu}
        aria-label={t('menu')}
        onClose={() => button.current?.focus()}
        onClick={(e) => {
          // A tap on the backdrop lands on the dialog itself; a tap on a link closes after it.
          if (e.target === e.currentTarget) close();
          else if ((e.target as HTMLElement).closest('a')) close();
        }}
      >
        <div className={s.menuInner}>
          <div className={s.menuTop}>
            <button
              type="button"
              className={s.iconButton}
              aria-label={t('menu')}
              aria-expanded="true"
              onClick={close}
            >
              <Icon name="close" size={26} />
            </button>
            {logo}
            <LanguageSwitch
              href={locale === 'ar' ? englishHref : arabicHref}
              to={locale === 'ar' ? 'en' : 'ar'}
              className={s.langPill}
            >
              {t('switchShort')}
            </LanguageSwitch>
          </div>
          <nav className={s.menuNav} aria-label={t('menu')}>
            <ul className={s.menuLinks}>
              {links.map((l) => (
                <li key={l.href}>
                  <a href={l.href} className={s.menuLink}>
                    <Icon name={l.icon} className={s.menuIcon} />
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
            <div className={s.menuGroup}>
              <span className={s.menuEyebrow}>{t('occasionsTitle')}</span>
              <div className={s.chips}>
                {occasions.map((o) => (
                  <a key={o.href} href={o.href} className={s.menuChip}>
                    {o.label}
                  </a>
                ))}
              </div>
            </div>
            <div className={s.menuBottom}>
              <OpenStatus hours={hours} timezone={timezone} locale={locale} variant="line" />
              <a href={whatsappHref} className={s.buttonPrimary} target="_blank" rel="noopener">
                <Icon name="whatsapp" />
                {t('whatsappLong')}
              </a>
              <div className={s.menuLanguage}>
                <span>{t('language')}</span>
                <LanguageSwitch href={arabicHref} to="ar" className={s.menuLanguageLink}>
                  {t('arabic')}
                </LanguageSwitch>
                <span aria-hidden="true">·</span>
                <LanguageSwitch href={englishHref} to="en" className={s.menuLanguageLink}>
                  {t('english')}
                </LanguageSwitch>
              </div>
            </div>
          </nav>
        </div>
      </dialog>
    </>
  );
}
