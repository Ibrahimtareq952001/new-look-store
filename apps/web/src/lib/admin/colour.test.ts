/** A colour's name, as typing it does (P5): a ready colour's name picks its circle. */
import { colourNamed } from './colour';

const none = { nameAr: '', nameEn: '', hex: '' };

test('a ready colour picks its circle and its English name', () => {
  expect(colourNamed(none, 'سماوي')).toEqual({ nameAr: 'سماوي', nameEn: 'Sky blue', hex: '#BFD4EA' });
});

test('any other name only changes the name', () => {
  expect(colourNamed({ ...none, hex: '#123456' }, 'لون غريب')).toEqual({
    nameAr: 'لون غريب',
    nameEn: '',
    hex: '#123456',
  });
});

test('an English name someone typed stays; one that came from a circle follows the new one', () => {
  expect(colourNamed({ ...none, nameEn: 'Sea' }, 'سماوي').nameEn).toBe('Sea');
  expect(colourNamed({ ...none, nameEn: 'White' }, 'سماوي').nameEn).toBe('Sky blue');
});
