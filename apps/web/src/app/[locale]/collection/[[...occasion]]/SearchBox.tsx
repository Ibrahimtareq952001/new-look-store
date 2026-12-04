'use client';
/**
 * The catalog search (Choice 1). It takes the page title's place when the header's search
 * button opens it (#search, so it works without JavaScript) or when there is a search.
 * A product code goes straight to the product (proxy.ts).
 */
import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/site/Icon';
import c from './catalog.module.css';

export function SearchBox({ action, q, closeHref }: { action: string; q: string | null; closeHref: string }) {
  const t = useTranslations('catalog');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = () => {
      if (window.location.hash === '#search') input.current?.focus();
    };
    focus();
    window.addEventListener('hashchange', focus);
    return () => window.removeEventListener('hashchange', focus);
  }, []);
  return (
    <form
      id="search"
      role="search"
      method="get"
      action={action}
      className={q ? `${c.search} ${c.searchOpen}` : c.search}
    >
      <input
        ref={input}
        type="search"
        name="q"
        defaultValue={q ?? ''}
        placeholder={t('searchPlaceholder')}
        aria-label={t('searchPlaceholder')}
        maxLength={60}
        enterKeyHint="search"
        className={c.searchInput}
      />
      <button type="submit" className={c.searchButton} aria-label={t('searchSubmit')}>
        <Icon name="search" />
      </button>
      <a href={closeHref} className={c.searchButton} aria-label={t('searchClose')}>
        <Icon name="close" />
      </a>
    </form>
  );
}
