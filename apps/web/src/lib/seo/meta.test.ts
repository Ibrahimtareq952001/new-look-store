import { describe, expect, it } from 'vitest';
import { excerpt, openGraph } from './meta';

describe('excerpt', () => {
  it('keeps a short description as it is', () => {
    expect(excerpt('قميص بقصّة كلاسيك.')).toBe('قميص بقصّة كلاسيك.');
  });
  it('cuts a long one at a word, within 155 characters', () => {
    const long = 'كلمة '.repeat(60).trim();
    const out = excerpt(long);
    expect(out.length).toBeLessThanOrEqual(155);
    expect(out.endsWith('…')).toBe(true);
    expect(out.slice(0, -1).endsWith('كلمة')).toBe(true);
  });
  it('folds line breaks into spaces', () => {
    expect(excerpt('سطر\nسطر')).toBe('سطر سطر');
  });
});

describe('open graph', () => {
  it('uses the page language and the brand photo by default', () => {
    expect(openGraph('en', { title: 'T', url: '/en' })).toMatchObject({
      type: 'website',
      locale: 'en_US',
      alternateLocale: ['ar_EG'],
      siteName: 'New Look',
      images: [{ url: '/photos/og.jpg', width: 1200, height: 630 }],
    });
  });
  it('takes a page image when there is one', () => {
    expect(openGraph('ar', { title: 'T', url: '/p/NL-0001', image: 'https://x/a.jpg' }).images).toEqual([
      { url: 'https://x/a.jpg' },
    ]);
  });
});
