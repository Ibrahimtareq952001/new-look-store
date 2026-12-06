import { photoTag, toPoll } from './styled';

describe('photoTag: the words on each photo (AdminAddPhotos, p2-admin-copy.md:36)', () => {
  it('PENDING is "بتتنضّف…"', () => {
    expect(photoTag({ styleStatus: 'PENDING', useOriginal: false })).toBe('cleaning');
  });
  it('READY is "اتنضّفت" unless the family kept the original', () => {
    expect(photoTag({ styleStatus: 'READY', useOriginal: false })).toBe('cleaned');
    expect(photoTag({ styleStatus: 'READY', useOriginal: true })).toBe('original');
  });
  it.each(['NONE', 'FAILED', 'COLOR_CHANGED'] as const)('%s is "صورة أصلية"', (styleStatus) => {
    expect(photoTag({ styleStatus, useOriginal: false })).toBe('original');
  });
  it('a photo whose status is not known yet has no tag', () => {
    expect(photoTag({})).toBeNull();
  });
});

describe('toPoll: the uploads the add form still asks about', () => {
  it('asks about uploads not heard of yet and those still PENDING, in order', () => {
    expect(toPoll(['a', 'b', 'c', 'd'], { b: 'PENDING', c: 'READY', d: null })).toEqual(['a', 'b']);
  });
  it('stops once every upload has a final status or is gone', () => {
    expect(toPoll(['a', 'b'], { a: 'FAILED', b: null })).toEqual([]);
  });
});
