'use client';
/**
 * Colour, size and the WhatsApp order (Product board), plus the sold-out colour (StateSoldOut).
 * Starts on the first colour in stock, or on ?color=<variant id> so a shared link opens on it.
 * Choosing a colour swaps the photos and the sizes, and keeps ?color= in the address.
 */
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { orderMessage, whatsappLink } from '@newlook/core/order';
import { Icon } from '@/components/site/Icon';
import s from '@/components/site/site.module.css';
import type { AppLocale } from '@/i18n/routing';
import { Gallery } from './Gallery';
import p from './product.module.css';
import { comma } from '@/lib/site/format';

export type PickerVariant = {
  id: string;
  name: string;
  /** True on /en when the colour has no English name yet: the Arabic name is shown, marked as Arabic. */
  arabicName: boolean;
  hex: string;
  sizes: { size: string; available: boolean }[];
  images: string[];
};

const inStock = (v: PickerVariant) => v.sizes.some((x) => x.available);

/** For t.rich: <c>{color}</c> in the messages, marked as Arabic when it is the Arabic fallback on /en. */
function marked(v: PickerVariant) {
  return function MarkedColour(chunks: ReactNode) {
    return v.arabicName ? (
      <span lang="ar" dir="rtl">
        {chunks}
      </span>
    ) : (
      chunks
    );
  };
}

/** A colour name in running text, marked as Arabic when it is the Arabic fallback on /en. */
const colourName = (v: PickerVariant) =>
  v.arabicName ? (
    <span lang="ar" dir="rtl">
      {v.name}
    </span>
  ) : (
    v.name
  );

const noSubscribe = () => () => {};
const colorFromUrl = () => new URLSearchParams(window.location.search).get('color');
/** A colour in the URL is its hex, without "#", lower case: ?color=f4f2ec. */
const colorKey = (hex: string) => hex.replace(/^#/, '').toLowerCase();

export function ProductView({
  locale,
  code,
  name,
  isNew,
  variants,
  whatsappNumber,
  pageUrl,
  visitHref,
  info,
  details,
}: {
  locale: AppLocale;
  code: string;
  /** The product name as shown (Arabic when there is no English). */
  name: string;
  isNew: boolean;
  variants: PickerVariant[];
  whatsappNumber: string;
  /** This page's absolute URL, for the order message. */
  pageUrl: string;
  visitHref: string;
  info: ReactNode;
  details: ReactNode;
}) {
  const t = useTranslations('product');
  const tc = useTranslations('card');
  // The server has no address bar: it renders the first colour in stock, and the browser
  // switches to ?color= after hydration without a mismatch.
  const urlColor = useSyncExternalStore(noSubscribe, colorFromUrl, () => null);
  const [picked, setPicked] = useState<string | null>(null);
  const [size, setSize] = useState<string | null>(null);

  const fallback = variants.find(inStock) ?? variants[0]!;
  const current =
    variants.find((v) => v.id === picked) ??
    variants.find((v) => urlColor !== null && colorKey(v.hex) === colorKey(urlColor)) ??
    fallback;
  const soldOut = !inStock(current);
  const anySoldOut = variants.some((v) => !inStock(v));
  const alternative = soldOut ? variants.find(inStock) : undefined;

  const choose = (v: PickerVariant) => {
    setPicked(v.id);
    if (size && !v.sizes.some((x) => x.size === size && x.available)) setSize(null);
    const url = new URL(window.location.href);
    url.searchParams.set('color', colorKey(v.hex));
    window.history.replaceState(null, '', url);
  };

  // The link opens the product on the colour that was ordered.
  const orderUrl = `${pageUrl}?color=${colorKey(current.hex)}`;
  const message = size
    ? orderMessage({ locale, name, code, color: current.name, size, url: orderUrl })
    : null;
  const available = (v: PickerVariant) => v.sizes.filter((x) => x.available).map((x) => x.size);

  return (
    <div className={p.layout}>
      <Gallery
        key={current.id}
        images={current.images}
        alt={`${name}${comma(locale)}${current.name}`}
        locale={locale}
        badge={
          soldOut ? { text: t('soldOutBadge'), dark: true } : isNew ? { text: tc('new'), dark: false } : null
        }
      />
      <div className={p.side}>
        {info}

        <section className={p.block}>
          <div className={p.line}>
            <span className={p.muted}>{t('color')}</span> {colourName(current)}
          </div>
          <div role="group" aria-label={t('color')} className={p.colours}>
            {variants.map((v) => (
              <button
                key={v.id}
                type="button"
                className={p.colour}
                style={{ backgroundColor: v.hex }}
                aria-label={anySoldOut && inStock(v) ? t('colorInStock', { color: v.name }) : v.name}
                // The label is the name alone: say it in Arabic when that is what it is.
                lang={v.arabicName && !(anySoldOut && inStock(v)) ? 'ar' : undefined}
                aria-pressed={v.id === current.id}
                onClick={() => choose(v)}
              />
            ))}
          </div>
        </section>

        <section className={p.block}>
          {!soldOut ? (
            <div className={p.lineBetween}>
              <span>
                <span className={p.muted}>{t('size')}</span> <span dir="ltr">{size ?? ''}</span>
              </span>
              {current.sizes.some((x) => !x.available) ? (
                <span className={p.muted}>{t('soldOutHint')}</span>
              ) : null}
            </div>
          ) : null}
          <div id="sizes" role="group" aria-label={t('size')} className={p.sizes}>
            {current.sizes.map((x) => (
              <button
                key={x.size}
                type="button"
                className={p.size}
                dir="ltr"
                aria-pressed={x.available ? size === x.size : undefined}
                aria-disabled={x.available ? undefined : true}
                aria-label={x.available ? x.size : t('sizeSoldOut', { size: x.size })}
                onClick={() => {
                  if (x.available) setSize(x.size === size ? null : x.size);
                }}
              >
                {x.size}
              </button>
            ))}
          </div>
        </section>

        {soldOut && alternative ? (
          <section role="status" className={p.soldOut}>
            <div className={p.soldOutTitle}>
              {t.rich('soldOutTitle', { color: current.name, c: marked(current) })}
            </div>
            <div className={p.soldOutText}>
              {t.rich('soldOutBody', {
                color: alternative.name,
                c: marked(alternative),
                from: available(alternative)[0]!,
                to: available(alternative).at(-1)!,
              })}
            </div>
            <div className={p.soldOutActions}>
              <button type="button" className={s.buttonSecondaryDark} onClick={() => choose(alternative)}>
                {t.rich('soldOutSee', { color: alternative.name, c: marked(alternative) })}
              </button>
              <a
                href={whatsappLink(whatsappNumber)}
                className={s.buttonPrimary}
                target="_blank"
                rel="noopener"
              >
                <Icon name="whatsapp" size={20} />
                {t('soldOutAsk')}
              </a>
            </div>
          </section>
        ) : (
          <section className={p.block}>
            {message ? (
              <a
                href={whatsappLink(whatsappNumber, message)}
                className={`${s.buttonPrimary} ${p.cta}`}
                target="_blank"
                rel="noopener"
              >
                <Icon name="whatsapp" />
                {t('order', { size: size! })}
              </a>
            ) : (
              <a
                href="#sizes"
                className={`${s.buttonPrimary} ${p.cta}`}
                onClick={(e) => {
                  e.preventDefault();
                  document.querySelector<HTMLButtonElement>('#sizes button:not([aria-disabled])')?.focus();
                }}
              >
                <Icon name="whatsapp" />
                {t('pickSize')}
              </a>
            )}
            <a href={visitHref} className={`${s.buttonSecondaryDark} ${p.tryOn}`}>
              <Icon name="map" size={20} />
              {t('tryInStore')}
            </a>
            <div className={p.alterations}>
              <Icon name="alterations" size={20} className={p.accent} />
              {t('alterations')}
            </div>
          </section>
        )}

        {message ? (
          <section className={p.preview}>
            <div className={p.previewLabel}>{t('preview')}</div>
            <div className={p.previewText}>{message}</div>
          </section>
        ) : null}

        {details}
      </div>
    </div>
  );
}
