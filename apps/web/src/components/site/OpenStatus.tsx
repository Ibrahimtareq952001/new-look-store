'use client';
/**
 * "مفتوح دلوقتي" / "مقفول دلوقتي · بيفتح الساعة ١٢ الظهر", worked out in the browser from the
 * shop's hours in Cairo time. The server renders an empty slot of the same size, so the cached
 * page never shows a stale status, and the line updates every minute.
 */
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatClock, openStatus, type OpeningHours, type OpenStatus as Status } from '@newlook/core/shop';
import type { AppLocale } from '@/i18n/routing';
import s from './site.module.css';

export function useOpenStatus(hours: OpeningHours, timezone: string): Status | null {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    const tick = () => setStatus(openStatus(hours, timezone, new Date()));
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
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
