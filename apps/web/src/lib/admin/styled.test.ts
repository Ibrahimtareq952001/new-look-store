import { copy } from './copy';
import { photoFailureLine, photoTag, toPoll } from './styled';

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
  it('follows what the site shows: a styled copy that is not turned down is "اتنضّفت", whatever the status (NLK-114)', () => {
    for (const styleStatus of ['PENDING', 'FAILED', 'COLOR_CHANGED', 'NONE'] as const) {
      expect(photoTag({ styleStatus, styledKey: 's.webp', useOriginal: false })).toBe('cleaned');
      expect(photoTag({ styleStatus, styledKey: 's.webp', useOriginal: true })).not.toBe('cleaned');
    }
    expect(photoTag({ styleStatus: 'FAILED', styledKey: null, useOriginal: false })).toBe('original');
    expect(photoTag({ styleStatus: 'PENDING', styledKey: null, useOriginal: false })).toBe('cleaning');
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

describe('photoFailureLine: what a photo button that did not go through says', () => {
  it('the cleaning is not available (no worker): the line approved on 2026-12-07 (35110ee)', () => {
    expect(copy.styled.unavailable).toBe('المعالجة مش متاحة دلوقتي. جرّب تاني بعد شوية.');
    expect(photoFailureLine('unavailable')).toBe(copy.styled.unavailable);
  });
  it('a press that never got its answer, or any other error, is still "النت ضعيف"', () => {
    expect(photoFailureLine('network')).toBe(copy.toast.offline);
    expect(photoFailureLine('error')).toBe(copy.toast.offline);
  });
  it('too many photos is the photo limit', () => {
    expect(photoFailureLine('limit')).toBe(copy.photo.limit);
  });
});
