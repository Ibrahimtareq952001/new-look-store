import { formatClock, openStatus, yearsOfExpertise } from './shop';

const hours = { daily: { open: '12:00', close: '24:00' } };
const cairo = 'Africa/Cairo';

// Winter: UTC+2. Summer time (late April to late October): UTC+3. (Review Focus 1)
test.each([
  ['2026-01-10T09:59:00Z', { open: false, opensAt: '12:00' }], // 11:59 Cairo
  ['2026-01-10T10:00:00Z', { open: true, closesAt: '24:00' }], // 12:00
  ['2026-01-10T21:59:00Z', { open: true, closesAt: '24:00' }], // 23:59
  ['2026-01-10T22:00:00Z', { open: false, opensAt: '12:00' }], // 00:00
  ['2026-07-10T20:59:00Z', { open: true, closesAt: '24:00' }], // 23:59 summer
  ['2026-07-10T21:00:00Z', { open: false, opensAt: '12:00' }], // 00:00 summer
  ['2026-07-15T21:30:00Z', { open: false, opensAt: '12:00' }], // 00:30 summer (21:30 UTC, 23:30 on a UTC+2 clock)
  ['2026-07-15T21:59:00Z', { open: false, opensAt: '12:00' }], // 00:59 summer
])('open status at %s', (iso, expected) => {
  expect(openStatus(hours, cairo, new Date(iso))).toEqual(expected);
});

test('hours past midnight', () => {
  const late = { daily: { open: '12:00', close: '02:00' } };
  expect(openStatus(late, cairo, new Date('2026-01-10T23:30:00Z'))).toEqual({
    open: true,
    closesAt: '02:00',
  }); // 01:30
  expect(openStatus(late, cairo, new Date('2026-01-11T00:00:00Z'))).toEqual({
    open: false,
    opensAt: '12:00',
  }); // 02:00
  expect(openStatus(late, cairo, new Date('2026-01-10T15:00:00Z'))).toEqual({
    open: true,
    closesAt: '02:00',
  }); // 17:00
});

test('the server time zone does not matter', () => {
  vi.stubEnv('TZ', 'America/Los_Angeles');
  try {
    expect(openStatus(hours, cairo, new Date('2026-01-10T21:59:00Z'))).toEqual({
      open: true,
      closesAt: '24:00',
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

test('clock labels', () => {
  expect(formatClock('12:00', 'ar')).toBe('١٢ الظهر');
  expect(formatClock('24:00', 'ar')).toBe('١٢ بالليل');
  expect(formatClock('00:00', 'ar')).toBe('١٢ بالليل');
  expect(formatClock('09:00', 'ar')).toBe('٩ الصبح');
  expect(formatClock('15:30', 'ar')).toBe('٣:٣٠ العصر');
  expect(formatClock('20:00', 'ar')).toBe('٨ بالليل');
  expect(formatClock('12:00', 'en')).toBe('12 noon');
  expect(formatClock('24:00', 'en')).toBe('midnight');
  expect(formatClock('09:00', 'en')).toBe('9 am');
  expect(formatClock('15:30', 'en')).toBe('3:30 pm');
});

test('years of expertise follow the Cairo calendar', () => {
  expect(yearsOfExpertise(new Date('2026-06-01T12:00:00Z'))).toBe(40);
  expect(yearsOfExpertise(new Date('2026-12-31T22:30:00Z'))).toBe(41); // already 2027 in Cairo
});
