'use client';
/**
 * EN / عربي. The href is the same page in the other language (built on the server, so it works
 * before JavaScript loads). On click it also carries the current query, e.g. the catalog filters.
 */
import type { ReactNode } from 'react';
import { switchHref } from '@/lib/site/paths';
import type { AppLocale } from '@/i18n/routing';

export function LanguageSwitch({
  href,
  to,
  label,
  className,
  children,
}: {
  href: string;
  to: AppLocale;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      hrefLang={to}
      lang={to}
      aria-label={label}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        window.location.assign(switchHref(window.location.pathname, window.location.search, to));
      }}
    >
      {children}
    </a>
  );
}
