import { formatPrice, orderMessage, whatsappLink } from './order';

test('order message is the frozen one, and the link survives & # and new lines', () => {
  const text = orderMessage({
    locale: 'ar',
    name: 'قميص كلاسيك قطن',
    code: 'NL-0142',
    color: 'أبيض',
    size: '42',
    url: 'https://x.test/p/NL-0142',
  });
  expect(text).toBe(
    'السلام عليكم، عايز:\nقميص كلاسيك قطن (NL-0142)\nاللون: أبيض · المقاس: 42\nhttps://x.test/p/NL-0142',
  );
  const link = whatsappLink('+20 100 000 0000', 'A & B #1\nline');
  expect(link).toBe('https://wa.me/201000000000?text=A%20%26%20B%20%231%0Aline');
  expect(decodeURIComponent(link.split('?text=')[1]!)).toBe('A & B #1\nline');
});

test('the English order message', () => {
  expect(
    orderMessage({
      locale: 'en',
      name: 'Classic cotton shirt',
      code: 'NL-0142',
      color: 'White',
      size: '42',
      url: 'https://x.test/en/p/NL-0142',
    }),
  ).toBe(
    'Hello, I’d like to order:\nClassic cotton shirt (NL-0142)\nColour: White · Size: 42\nhttps://x.test/en/p/NL-0142',
  );
});

test('a WhatsApp link with no text opens an empty chat', () => {
  expect(whatsappLink('201000000000')).toBe('https://wa.me/201000000000');
  expect(whatsappLink('201000000000', '')).toBe('https://wa.me/201000000000');
});

test('prices', () => {
  expect(formatPrice(1250, 'ar')).toBe('١٬٢٥٠ ج.م');
  expect(formatPrice(1250, 'en')).toBe('EGP 1,250');
  expect(formatPrice(950, 'ar')).toBe('٩٥٠ ج.م');
});
