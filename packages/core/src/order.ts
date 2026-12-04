/** The WhatsApp order: the frozen message text, the wa.me link, and prices. */

export type OrderLocale = 'ar' | 'en';

export type OrderInput = {
  locale: OrderLocale;
  name: string;
  code: string;
  color: string;
  size: string;
  url: string;
};

/** The frozen order text (Product board, message preview). */
export function orderMessage(i: OrderInput): string {
  return i.locale === 'ar'
    ? `السلام عليكم، عايز:\n${i.name} (${i.code})\nاللون: ${i.color} · المقاس: ${i.size}\n${i.url}`
    : `Hello, I’d like to order:\n${i.name} (${i.code})\nColour: ${i.color} · Size: ${i.size}\n${i.url}`;
}

export function whatsappLink(number: string, text?: string): string {
  const base = `https://wa.me/${number.replace(/\D/g, '')}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

const arNumber = new Intl.NumberFormat('ar-EG');
const enNumber = new Intl.NumberFormat('en-US');

/** Whole Egyptian pounds: "١٬٢٥٠ ج.م" / "EGP 1,250". */
export function formatPrice(price: number, locale: OrderLocale): string {
  return locale === 'ar' ? `${arNumber.format(price)} ج.م` : `EGP ${enNumber.format(price)}`;
}
