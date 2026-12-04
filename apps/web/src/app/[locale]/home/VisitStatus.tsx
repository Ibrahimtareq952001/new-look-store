'use client';
/**
 * The live part of "زورنا": the open/closed badge and, when closed (StateClosed board), the
 * "we'll reply when we open" line with "ابعت رسالة" in place of "كلّمنا واتساب".
 */
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { OpeningHours } from '@newlook/core/shop';
import { Icon } from '@/components/site/Icon';
import { OpenStatus, useOpenStatus } from '@/components/site/OpenStatus';
import s from '@/components/site/site.module.css';
import type { AppLocale } from '@/i18n/routing';
import h from './home.module.css';

export function VisitStatus({
  locale,
  hours,
  timezone,
  whatsappHref,
  mapButton,
}: {
  locale: AppLocale;
  hours: OpeningHours;
  timezone: string;
  whatsappHref: string;
  mapButton: ReactNode;
}) {
  const t = useTranslations('visit');
  const status = useOpenStatus(hours, timezone);
  const closed = status?.open === false;
  return (
    <>
      <OpenStatus hours={hours} timezone={timezone} locale={locale} variant="badge" />
      {closed ? <p className={h.closedText}>{t('closedBody')}</p> : null}
      <div className={h.visitActions}>
        <a href={whatsappHref} className={s.buttonPrimary} target="_blank" rel="noopener">
          <Icon name="whatsapp" size={20} />
          {closed ? t('closedCta') : t('whatsapp')}
        </a>
        {mapButton}
      </div>
    </>
  );
}
