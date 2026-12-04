'use client';
/**
 * "مفتوح دلوقتي" / "مقفول دلوقتي · بيفتح الساعة ١٢ الظهر". The server works it out in Cairo time
 * (/api/open-status), so the visitor's clock and its summer-time rules don't matter. The page
 * renders an empty slot of the same size, so the cached page never shows a stale status, and the
 * line asks again every minute. Only when the server can't be reached does the browser work it
 * out from its own clock.
 */
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatClock, openStatus, type OpeningHours, type OpenStatus as Status } from '@newlook/core/shop';
import type { AppLocale } from '@/i18n/routing';
import s from './site.module.css';

export function useOpenStatus(hours: OpeningHours, timezone: string): Status | null {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    let live = true;
    const tick = async () => {
      let next: Status;
      try {
        const res = await fetch('/api/open-status', { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        next = (await res.json()) as Status;
      } catch {
        next = openStatus(hours, timezone, new Date());
      }
      if (live) setStatus(next);
    };
    void tick();
    const id = setInterval(tick, 60_000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [hours, timezone]);
  return status;
}

export function OpenStatus({
  hours,
  timezone,
  locale,
  variant,
}: {
  hours: OpeningHours;
  timezone: string;
  locale: AppLocale;
  /** badge: the visit section; line: the side menu, which adds "· لحد {time}". */
  variant: 'badge' | 'line';
}) {
  const t = useTranslations('status');
  const status = useOpenStatus(hours, timezone);
  const text = !status
    ? ' '
    : status.open
      ? variant === 'line'
        ? t('openUntil', { time: formatClock(status.closesAt, locale) })
        : t('open')
      : t('closed', { time: formatClock(status.opensAt, locale) });
  return (
    <span
      className={variant === 'badge' ? s.statusBadge : s.statusLine}
      data-open={status ? String(status.open) : undefined}
      aria-live="polite"
    >
      <span className={s.statusDot} aria-hidden="true" />
      {text}
    </span>
  );
}
