import { formatClock, openStatus, periodStart, previousPeriodStart, yearsOfExpertise } from './shop';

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

test('periods start at midnight Cairo: day, Saturday week, month', () => {
  const now = new Date('2026-07-15T21:30:00Z'); // Thursday 00:30 Cairo summer time, 16 July
  expect(periodStart('day', now, 'Africa/Cairo')!.toISOString()).toBe('2026-07-15T21:00:00.000Z');
  expect(periodStart('week', now, 'Africa/Cairo')!.toISOString()).toBe('2026-07-10T21:00:00.000Z');
  expect(periodStart('month', now, 'Africa/Cairo')!.toISOString()).toBe('2026-06-30T21:00:00.000Z');
  expect(periodStart('all', now, 'Africa/Cairo')).toBeNull();
});

test('periods in winter, on a Saturday, and across a month', () => {
  const sat = new Date('2026-01-10T10:00:00Z'); // Saturday 12:00 Cairo, UTC+2
  expect(periodStart('day', sat, 'Africa/Cairo')!.toISOString()).toBe('2026-01-09T22:00:00.000Z');
  expect(periodStart('week', sat, 'Africa/Cairo')!.toISOString()).toBe('2026-01-09T22:00:00.000Z');
  const friday = new Date('2026-01-02T08:00:00Z'); // Friday 2 January: the week began 27 December
  expect(periodStart('week', friday, 'Africa/Cairo')!.toISOString()).toBe('2025-12-26T22:00:00.000Z');
  expect(periodStart('month', friday, 'Africa/Cairo')!.toISOString()).toBe('2025-12-31T22:00:00.000Z');
});

test('the day summer time starts, when midnight does not exist, starts at its first minute', () => {
  // Egypt moves 00:00 → 01:00 on the last Friday of April (24 April 2026, at 22:00 UTC on the 23rd).
  const noon = new Date('2026-04-24T09:00:00Z');
  expect(periodStart('day', noon, 'Africa/Cairo')!.toISOString()).toBe('2026-04-23T22:00:00.000Z');
});

test('the period before: last week from Saturday, last month from the 1st, at midnight Cairo', () => {
  const now = new Date('2026-07-15T21:30:00Z'); // Thursday 16 July, Cairo summer time
  expect(previousPeriodStart('week', now, 'Africa/Cairo')!.toISOString()).toBe('2026-07-03T21:00:00.000Z');
  expect(previousPeriodStart('month', now, 'Africa/Cairo')!.toISOString()).toBe('2026-05-31T21:00:00.000Z');
  // Across the year and into winter time (UTC+2): January's month before is December.
  const friday = new Date('2026-01-02T08:00:00Z');
  expect(previousPeriodStart('month', friday, 'Africa/Cairo')!.toISOString()).toBe(
    '2025-11-30T22:00:00.000Z',
  );
  expect(previousPeriodStart('week', friday, 'Africa/Cairo')!.toISOString()).toBe('2025-12-19T22:00:00.000Z');
  expect(previousPeriodStart('all', now, 'Africa/Cairo')).toBeNull();
});
