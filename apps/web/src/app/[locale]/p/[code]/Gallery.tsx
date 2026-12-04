'use client';
/**
 * The colour's photos. Phones: a swipeable scroll-snap strip with a "١ / ٤" counter.
 * Desktop: the same strip as the big photo, with a thumbnail column (DeskProduct board).
 * Photos keep their true colours: no filters, contain on the product background.
 */
import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { comma, num } from '@/lib/site/format';
import p from './product.module.css';

export function Gallery({
  images,
  alt,
  locale,
  badge,
}: {
  images: string[];
  alt: string;
  locale: AppLocale;
  /** "جديد", or "اللون ده خلصان" (dark) when the colour is sold out. */
  badge: { text: string; dark: boolean } | null;
}) {
  const t = useTranslations('product');
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);

  const show = (i: number) => {
    const el = strip.current;
    if (!el) return;
    // In a right-to-left page scrollLeft runs from 0 down to negative values.
    const rtl = getComputedStyle(el).direction === 'rtl';
    el.scrollTo({ left: (rtl ? -1 : 1) * i * el.clientWidth, behavior: 'smooth' });
    setAt(i);
  };

  return (
    <div className={p.gallery} data-gallery>
      <div
        ref={strip}
        className={p.strip}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAt(Math.round(Math.abs(el.scrollLeft) / Math.max(1, el.clientWidth)));
        }}
      >
        {images.map((src, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- photos come from our own S3; P6 adds sizes
          <img
            key={src}
            src={src}
            alt={`${alt}${comma(locale)}${t('photo', { n: num(i + 1, locale) })}`}
            width={800}
            height={1000}
            loading={i === 0 ? 'eager' : 'lazy'}
            fetchPriority={i === 0 ? 'high' : undefined}
            decoding="async"
            className={p.photo}
          />
        ))}
      </div>
      {badge ? <span className={badge.dark ? p.badgeDark : p.badge}>{badge.text}</span> : null}
      {images.length > 1 ? (
        <>
          <span className={p.counter} aria-hidden="true">
            {t('photoCount', { n: num(at + 1, locale), total: num(images.length, locale) })}
          </span>
          <div className={p.dots} aria-hidden="true">
            {images.map((src, i) => (
              <span key={src} className={i === at ? p.dotOn : p.dot} />
            ))}
          </div>
          <div className={p.thumbs}>
            {images.map((src, i) => (
              <button
                key={src}
                type="button"
                className={p.thumb}
                aria-label={t('photo', { n: num(i + 1, locale) })}
                aria-pressed={i === at}
                onClick={() => show(i)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- thumbnail of the same photo */}
                <img src={src} alt="" loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
