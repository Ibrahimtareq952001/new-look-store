'use client';
/**
 * A GET form that works without JavaScript (its submit button sends the raw fields) and, with
 * JavaScript, submits on every change to the canonical catalog URL and hides the button.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { catalogHref, parseCatalogQuery, type Occasion } from '@newlook/core/catalog';
import type { AppLocale } from '@/i18n/routing';

export function AutoSubmitForm({
  locale,
  occasion,
  action,
  className,
  children,
}: {
  locale: AppLocale;
  occasion: Occasion | null;
  action: string;
  className?: string;
  children: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  // Marks the form once hydrated, so CSS can hide the no-JavaScript submit button.
  useEffect(() => form.current?.setAttribute('data-js', ''), []);
  return (
    <form
      ref={form}
      method="get"
      action={action}
      className={className}
      onChange={() => form.current?.requestSubmit()}
      onSubmit={(e) => {
        e.preventDefault();
        const params: Record<string, string[]> = {};
        for (const [key, value] of new FormData(e.currentTarget)) (params[key] ??= []).push(String(value));
        window.location.assign(catalogHref(locale, parseCatalogQuery(params, occasion), {}));
      }}
    >
      {children}
    </form>
  );
}
