import {
  CLOCK_STEPS,
  validateShopSettings,
  COLOUR_PRESETS,
  normalizeUsername,
  normalizeWhatsapp,
  parsePrice,
  parseSizeList,
  passwordProblem,
  presetForName,
  reconcileSizes,
  translationStatusOf,
  nextSource,
  isStale,
  staleFieldsOf,
  validateProductEdits,
  validateProductForm,
  type ProductFormInput,
} from './admin';
import { NUMBERS } from './sizes';

/** A complete form: a shirt in white, sizes 38–46, 42 and 44 marked available. */
function validInput(): ProductFormInput {
  return {
    nameAr: '  قميص كلاسيك قطن ',
    descriptionAr: '',
    materialAr: ' قطن ١٠٠٪ ',
    nameEn: '',
    descriptionEn: '',
    materialEn: '',
    typeKey: 'shirt',
    occasions: ['WORK', 'WEDDINGS'],
    colour: { nameAr: ' أبيض ', nameEn: 'White', hex: '#F4F2EC' },
    uploadIds: ['u1', 'u2'],
    system: { key: NUMBERS.key, values: [...NUMBERS.values] },
    rangeFrom: '٣٨',
    rangeTo: '46',
    available: ['42', '٤٤'],
    price: '٩٥٠',
    isNew: true,
  };
}

test.each([
  ['', null],
  ['  ', null],
  ['950', 950],
  ['٩٥٠', 950],
  ['١٬٢٥٠', 1250],
  ['1,250', 1250],
  [' 950 ج.م ', 950],
  ['999999', 999999],
  ['٩٥٠.٥', 'invalid'],
  ['1,25', 'invalid'],
  ['0', 'invalid'],
  ['-5', 'invalid'],
  ['1000000', 'invalid'],
  ['abc', 'invalid'],
])('parsePrice(%j)', (input, expected) => expect(parsePrice(input)).toBe(expected));

test.each([
  ['01001234567', '201001234567'],
  ['+20 100 123 4567', '201001234567'],
  ['00201001234567', '201001234567'],
  ['٠١٠٠١٢٣٤٥٦٧', '201001234567'],
  ['201551234567', '201551234567'],
  ['0122-123-4567', '201221234567'],
  ['1234', null],
  ['01301234567', null],
  ['0100123456', null],
  ['', null],
])('normalizeWhatsapp(%j)', (input, expected) => expect(normalizeWhatsapp(input)).toBe(expected));

test('size lists: cleaned, in order, no duplicates', () => {
  expect(parseSizeList('28, 29 ،30\n31')).toEqual(['28', '29', '30', '31']);
  expect(parseSizeList('s, m, xxl')).toEqual(['S', 'M', '2XL']);
  expect(parseSizeList('٣٨، ٤٠')).toEqual(['38', '40']);
  expect(parseSizeList('40, 40')).toBe('invalid');
  expect(parseSizeList('xxl, 2XL')).toBe('invalid');
  expect(parseSizeList(' , ')).toBe('invalid');
  expect(parseSizeList('')).toBe('invalid');
  expect(parseSizeList(Array.from({ length: 41 }, (_, i) => String(i + 1)).join(','))).toBe('invalid');
  expect(parseSizeList(Array.from({ length: 40 }, (_, i) => String(i + 1)).join(','))).toHaveLength(40);
});

test('a size keeps its state through a narrower and a wider range; new sizes start closed', () => {
  const now = [
    { size: '40', available: true },
    { size: '41', available: false },
    { size: '42', available: true },
  ];
  const narrow = reconcileSizes(now, ['41', '42']);
  expect(narrow).toEqual([
    { size: '41', available: false },
    { size: '42', available: true },
  ]);
  expect(reconcileSizes(narrow, ['40', '41', '42', '43'])).toEqual([
    { size: '40', available: false },
    { size: '41', available: false },
    { size: '42', available: true },
    { size: '43', available: false },
  ]);
});

test('colour presets: 16, unique, demo colours included; names match however they are spelled', () => {
  expect(COLOUR_PRESETS).toHaveLength(16);
  expect(new Set(COLOUR_PRESETS.map((c) => c.hex)).size).toBe(16);
  expect(new Set(COLOUR_PRESETS.map((c) => c.key)).size).toBe(16);
  // The demo colours (packages/db/src/demo.ts), with the same values.
  const demo = {
    أبيض: '#F4F2EC',
    'أزرق غامق': '#22324F',
    أسود: '#1C1C1C',
    بيج: '#D9C9A8',
    'رمادي فحمي': '#3A3A3C',
    رمادي: '#8A8D91',
    كحلي: '#1F2A44',
    نبيتي: '#6B1E2E',
  };
  for (const [name, hex] of Object.entries(demo)) expect(presetForName(name)?.hex, name).toBe(hex);
  expect(presetForName(' كحلى ')?.hex).toBe('#1F2A44');
  expect(presetForName('ابيض')?.nameEn).toBe('White');
  expect(presetForName('فوشيا')).toBeNull();
  expect(presetForName('')).toBeNull();
});

test('publish needs photo, size and occasion; hidden needs only name, type and colour', () => {
  const base = validInput();
  expect(validateProductForm(base, 'publish').ok).toBe(true);
  const bare = { ...base, uploadIds: [], available: [], occasions: [] };
  expect(validateProductForm(bare, 'publish')).toEqual({
    ok: false,
    errors: { photos: 'photo', sizes: 'size', occasions: 'occasion' },
  });
  expect(validateProductForm(bare, 'hidden').ok).toBe(true);
  expect(validateProductForm({ ...base, nameAr: '  ' }, 'hidden')).toMatchObject({
    errors: { nameAr: 'name' },
  });
  expect(validateProductForm({ ...base, typeKey: '' }, 'hidden')).toMatchObject({
    errors: { typeKey: 'type' },
  });
  expect(
    validateProductForm({ ...base, colour: { nameAr: 'أبيض', nameEn: '', hex: '' } }, 'hidden'),
  ).toMatchObject({ errors: { colour: 'colour' } });
  expect(
    validateProductForm({ ...base, colour: { nameAr: ' ', nameEn: '', hex: '#F4F2EC' } }, 'hidden'),
  ).toMatchObject({ errors: { colour: 'colour' } });
  expect(validateProductForm({ ...base, rangeFrom: '46', rangeTo: '38' }, 'hidden')).toMatchObject({
    errors: { range: 'range' },
  });
  expect(validateProductForm({ ...base, rangeFrom: 'XL', rangeTo: '46' }, 'hidden')).toMatchObject({
    errors: { range: 'range' },
  });
  expect(validateProductForm({ ...base, price: '٩٥٠.٥' }, 'hidden')).toMatchObject({
    errors: { price: 'price' },
  });
});

test('an available size outside the range does not count for publishing', () => {
  const input = { ...validInput(), available: ['30'] };
  expect(validateProductForm(input, 'publish')).toEqual({ ok: false, errors: { sizes: 'size' } });
});

test('the draft holds trimmed, typed values and every size of the range', () => {
  const result = validateProductForm(validInput(), 'publish');
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  const d = result.value;
  expect(d.nameAr).toBe('قميص كلاسيك قطن');
  expect([d.descriptionAr, d.materialAr, d.nameEn, d.descriptionEn, d.materialEn]).toEqual([
    null,
    'قطن ١٠٠٪',
    null,
    null,
    null,
  ]);
  expect(d.colour).toEqual({ nameAr: 'أبيض', nameEn: 'White', hex: '#F4F2EC' });
  expect(d.price).toBe(950);
  expect(d.occasions).toEqual(['WORK', 'WEDDINGS']);
  expect([d.systemKey, d.rangeFrom, d.rangeTo]).toEqual(['numbers', '38', '46']);
  expect(d.sizes).toEqual(
    ['38', '39', '40', '41', '42', '43', '44', '45', '46'].map((size) => ({
      size,
      available: size === '42' || size === '44',
    })),
  );
});

test('unknown occasions are dropped, not stored', () => {
  const result = validateProductForm({ ...validInput(), occasions: ['WORK', 'PARTY', 'WORK'] }, 'hidden');
  expect(result.ok && result.value.occasions).toEqual(['WORK']);
});

test('translation status', () => {
  const p = {
    nameEn: 'Shirt',
    descriptionAr: 'وصف',
    descriptionEn: null,
    materialAr: null,
    materialEn: null,
  };
  expect(translationStatusOf(p, [{ colorNameEn: 'White' }])).toBe('MISSING');
  expect(translationStatusOf({ ...p, descriptionEn: 'A shirt' }, [{ colorNameEn: 'White' }])).toBe(
    'COMPLETE',
  );
  expect(translationStatusOf({ ...p, descriptionEn: 'A shirt' }, [{ colorNameEn: null }])).toBe('MISSING');
  expect(translationStatusOf({ ...p, nameEn: ' ', descriptionEn: 'A shirt' }, [])).toBe('MISSING');
  expect(translationStatusOf({ ...p, descriptionEn: 'A shirt', materialAr: 'قطن' }, [])).toBe('MISSING');
});

test.each([
  [' Tarek ', 'tarek'],
  ['abdelrahman.t', 'abdelrahman.t'],
  ['ab', null],
  ['a'.repeat(31), null],
  ['طارق', null],
  ['ta rek', null],
])('normalizeUsername(%j)', (input, expected) => expect(normalizeUsername(input)).toBe(expected));

test('passwords need 10 characters', () => {
  expect(passwordProblem('123456789')).toBe('short');
  expect(passwordProblem('١٢٣٤٥٦٧٨٩٠')).toBeNull();
  expect(passwordProblem('a'.repeat(10))).toBeNull();
});

test('the edit form: no colour, photos or sizes to check; a product on the site needs an occasion', () => {
  const i = validInput();
  const shown = {
    nameAr: i.nameAr,
    descriptionAr: i.descriptionAr,
    materialAr: i.materialAr,
    nameEn: i.nameEn,
    descriptionEn: i.descriptionEn,
    materialEn: i.materialEn,
    typeKey: i.typeKey,
    occasions: i.occasions,
    system: i.system,
    rangeFrom: i.rangeFrom,
    rangeTo: i.rangeTo,
    price: i.price,
    isNew: i.isNew,
    isVisible: true,
  };
  const ok = validateProductEdits(shown);
  expect(ok).toEqual({
    ok: true,
    value: {
      nameAr: 'قميص كلاسيك قطن',
      descriptionAr: null,
      materialAr: 'قطن ١٠٠٪',
      nameEn: null,
      descriptionEn: null,
      materialEn: null,
      typeKey: 'shirt',
      occasions: ['WORK', 'WEDDINGS'],
      systemKey: 'numbers',
      rangeFrom: '38',
      rangeTo: '46',
      price: 950,
      isNew: true,
      isVisible: true,
    },
  });
  expect(validateProductEdits({ ...shown, occasions: [] })).toEqual({
    ok: false,
    errors: { occasions: 'occasion' },
  });
  expect(validateProductEdits({ ...shown, occasions: [], isVisible: false }).ok).toBe(true);
  expect(validateProductEdits({ ...shown, rangeFrom: '46', rangeTo: '38' })).toEqual({
    ok: false,
    errors: { range: 'range' },
  });
  expect(validateProductEdits({ ...shown, nameAr: ' ', typeKey: '', price: '٩٥٠٫٥' })).toEqual({
    ok: false,
    errors: { nameAr: 'name', typeKey: 'type', price: 'price' },
  });
});

describe('shop settings (Task 8)', () => {
  const base = {
    whatsapp: '01001234567',
    addressAr: '  العجمي، الهانوفيل  ',
    addressEn: 'Hanoville, Agami',
    mapsUrl: '',
    open: '12:00',
    close: '24:00',
  };

  test('clean values: number for wa.me, trimmed text, no map link is null', () => {
    expect(validateShopSettings(base, { owner: true })).toEqual({
      ok: true,
      value: {
        whatsappNumber: '201001234567',
        addressAr: 'العجمي، الهانوفيل',
        addressEn: 'Hanoville, Agami',
        mapsUrl: null,
        openingHours: { daily: { open: '12:00', close: '24:00' } },
      },
    });
  });

  test('an editor never sends the number, whatever the form holds', () => {
    const r = validateShopSettings({ ...base, whatsapp: 'nonsense' }, { owner: false });
    expect(r.ok && 'whatsappNumber' in r.value).toBe(false);
  });

  test.each([
    [{ whatsapp: '1234' }, 'whatsapp'],
    [{ addressAr: ' ' }, 'addressAr'],
    [{ addressEn: '' }, 'addressEn'],
    [{ mapsUrl: 'http://maps.example/x' }, 'mapsUrl'],
    [{ mapsUrl: 'javascript:alert(1)' }, 'mapsUrl'],
    [{ mapsUrl: 'https://' }, 'mapsUrl'],
    [{ open: '12:15' }, 'hours'],
    [{ close: '25:00' }, 'hours'],
    [{ open: '18:00', close: '18:00' }, 'hours'],
  ])('%o is refused as %s', (patch, key) => {
    const r = validateShopSettings({ ...base, ...patch }, { owner: true });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors).toHaveProperty(key);
  });

  test('a https map link is kept; hours may run past midnight', () => {
    const r = validateShopSettings(
      { ...base, mapsUrl: ' https://maps.app.goo.gl/abc ', open: '18:00', close: '02:00' },
      { owner: true },
    );
    expect(r.ok && r.value.mapsUrl).toBe('https://maps.app.goo.gl/abc');
    expect(r.ok && r.value.openingHours.daily).toEqual({ open: '18:00', close: '02:00' });
  });

  test('the hour choices are half hours, 00:00 to 24:00', () => {
    expect(CLOCK_STEPS).toHaveLength(49);
    expect(CLOCK_STEPS.slice(0, 3)).toEqual(['00:00', '00:30', '01:00']);
    expect(CLOCK_STEPS.at(-1)).toBe('24:00');
  });
});

describe('translation sources', () => {
  test('nextSource keeps, replaces or clears the record', () => {
    expect(nextSource('Shirt', 'a', 'Shirt', 'b')).toBe('a');
    expect(nextSource('Shirt', 'a', 'Classic shirt', 'b')).toBe('b');
    expect(nextSource('Shirt', 'a', '', 'b')).toBeNull();
    expect(nextSource('Shirt', 'a', null, 'b')).toBeNull();
  });

  test('isStale needs a filled English text and a record that differs', () => {
    expect(isStale('Shirt', 'a', 'b')).toBe(true);
    expect(isStale('Shirt', null, 'b')).toBe(false);
    expect(isStale('', 'a', 'b')).toBe(false);
    expect(isStale('Shirt', 'a', 'a')).toBe(false);
  });

  test('an emptied Arabic text makes its filled English stale', () => {
    expect(isStale('Shirt', 'a', null)).toBe(true);
  });
});

describe('a translation older than its Arabic (STALE)', () => {
  /** A product whose every English text was translated from the Arabic fingerprinted "a". */
  const p = {
    nameEn: 'Shirt',
    nameEnFrom: 'a',
    descriptionAr: 'وصف',
    descriptionEn: 'A shirt',
    descriptionEnFrom: 'a',
    materialAr: 'قطن',
    materialEn: 'Cotton',
    materialEnFrom: 'a',
  };
  const colours = [{ colorNameEn: 'White', colorNameEnFrom: 'a' }];
  const now = { nameAr: 'a', descriptionAr: 'a', materialAr: 'a', colours: ['a'] };

  test('the same Arabic: COMPLETE', () => {
    expect(translationStatusOf(p, colours, now)).toBe('COMPLETE');
    expect(staleFieldsOf(p, now)).toEqual([]);
  });

  test('any English field older than its Arabic: STALE', () => {
    expect(translationStatusOf(p, colours, { ...now, nameAr: 'b' })).toBe('STALE');
    expect(staleFieldsOf(p, { ...now, nameAr: 'b' })).toEqual(['nameEn']);
    expect(translationStatusOf(p, colours, { ...now, descriptionAr: 'b' })).toBe('STALE');
    expect(translationStatusOf(p, colours, { ...now, materialAr: 'b' })).toBe('STALE');
    expect(staleFieldsOf(p, { ...now, descriptionAr: 'b', materialAr: 'b' })).toEqual([
      'descriptionEn',
      'materialEn',
    ]);
  });

  test("a colour's English name older than its Arabic name: STALE", () => {
    expect(translationStatusOf(p, colours, { ...now, colours: ['b'] })).toBe('STALE');
    expect(staleFieldsOf(p, { ...now, colours: ['b'] })).toEqual([]);
  });

  test('MISSING wins over STALE', () => {
    const stale = { ...now, nameAr: 'b' };
    expect(translationStatusOf({ ...p, materialEn: null }, colours, stale)).toBe('MISSING');
    expect(translationStatusOf(p, [...colours, { colorNameEn: null, colorNameEnFrom: null }], stale)).toBe(
      'MISSING',
    );
  });

  test('an emptied English text is MISSING, not STALE', () => {
    const stale = { ...now, nameAr: 'b' };
    expect(translationStatusOf({ ...p, nameEn: '' }, colours, stale)).toBe('MISSING');
    expect(staleFieldsOf({ ...p, nameEn: '' }, stale)).toEqual([]);
  });

  test('no record (null) is unknown, never stale', () => {
    const unknown = {
      ...p,
      nameEnFrom: null,
      descriptionEnFrom: null,
      materialEnFrom: null,
    };
    const changed = { nameAr: 'b', descriptionAr: 'b', materialAr: 'b', colours: ['b'] };
    expect(translationStatusOf(unknown, [{ colorNameEn: 'White', colorNameEnFrom: null }], changed)).toBe(
      'COMPLETE',
    );
    expect(staleFieldsOf(unknown, changed)).toEqual([]);
  });

  test('without fingerprints only COMPLETE or MISSING, as before', () => {
    expect(translationStatusOf(p, colours)).toBe('COMPLETE');
    expect(translationStatusOf({ ...p, nameEn: null }, colours)).toBe('MISSING');
  });
});
