/**
 * Shop facts that depend on the clock: open now, clock labels, years of expertise.
 * Everything reads the wall-clock time in the shop's time zone, never the server's.
 */

/** Times are "HH:MM". `close` may be "24:00". A close earlier than open means after midnight. */
export type OpeningHours = { daily: { open: string; close: string } };

export type OpenStatus = { open: true; closesAt: string } | { open: false; opensAt: string };

export type ClockLocale = 'ar' | 'en';

const FOUNDED = 1986;
const SHOP_TIME_ZONE = 'Africa/Cairo';

function minutesOf(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) throw new Error(`Invalid time "${hhmm}", expected HH:MM`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) throw new Error(`Invalid time "${hhmm}"`);
  return h * 60 + min;
}

function wallClock(timeZone: string, now: Date): { year: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), minutes: get('hour') * 60 + get('minute') };
}

export function openStatus(hours: OpeningHours, timeZone: string, now: Date): OpenStatus {
  const { open, close } = hours.daily;
  const o = minutesOf(open);
  const c = minutesOf(close);
  const m = wallClock(timeZone, now).minutes;
  const isOpen = c > o ? m >= o && m < c : m >= o || m < c;
  return isOpen ? { open: true, closesAt: close } : { open: false, opensAt: open };
}

const arDigits = new Intl.NumberFormat('ar-EG', { useGrouping: false });
const arTwoDigits = new Intl.NumberFormat('ar-EG', { useGrouping: false, minimumIntegerDigits: 2 });

function arabicPeriod(h: number): string {
  if (h < 5) return 'بالليل';
  if (h < 12) return 'الصبح';
  if (h < 15) return 'الظهر';
  if (h < 18) return 'العصر';
  return 'بالليل';
}

/** "12:00" → "١٢ الظهر" / "12 noon"; "24:00" → "١٢ بالليل" / "midnight". */
export function formatClock(hhmm: string, locale: ClockLocale): string {
  const total = minutesOf(hhmm) % (24 * 60);
  const h = Math.floor(total / 60);
  const min = total % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;

  if (locale === 'ar') {
    const time = min === 0 ? arDigits.format(h12) : `${arDigits.format(h12)}:${arTwoDigits.format(min)}`;
    return `${time} ${arabicPeriod(h)}`;
  }
  if (min === 0 && h === 0) return 'midnight';
  if (min === 0 && h === 12) return '12 noon';
  const time = min === 0 ? `${h12}` : `${h12}:${String(min).padStart(2, '0')}`;
  return `${time} ${h < 12 ? 'am' : 'pm'}`;
}

/** The current year in Cairo minus 1986, so "٤٠ سنة" stays true in later years. */
export function yearsOfExpertise(now: Date): number {
  return wallClock(SHOP_TIME_ZONE, now).year - FOUNDED;
}

export type Period = 'day' | 'week' | 'month' | 'all';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function wallDate(timeZone: string, at: Date): { y: number; m: number; d: number; dow: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    y: Number(get('year')),
    m: Number(get('month')),
    d: Number(get('day')),
    dow: WEEKDAYS.indexOf(get('weekday')),
  };
}

/** Minutes the zone's wall clock is ahead of UTC at `at`. */
function offsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** The first instant of a local calendar day. When midnight is skipped (summer time), the first minute after it. */
function startOfLocalDay(timeZone: string, y: number, m: number, d: number): Date {
  const base = Date.UTC(y, m - 1, d);
  const first = base - offsetMinutes(timeZone, new Date(base)) * 60_000;
  return new Date(base - offsetMinutes(timeZone, new Date(first)) * 60_000);
}

/**
 * The start of the period that holds `now`, at midnight in `timeZone`: today, this week
 * (weeks start on Saturday, as in Egypt) or this month. `all` has no start.
 */
export function periodStart(period: Period, now: Date, timeZone: string): Date | null {
  if (period === 'all') return null;
  const { y, m, d, dow } = wallDate(timeZone, now);
  if (period === 'month') return startOfLocalDay(timeZone, y, m, 1);
  const back = period === 'week' ? (dow + 1) % 7 : 0; // Saturday is 6
  const day = new Date(Date.UTC(y, m - 1, d - back));
  return startOfLocalDay(timeZone, day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate());
}

/** The start of the period just before the one that holds `now` (last week, last month). `all` has none. */
export function previousPeriodStart(period: Period, now: Date, timeZone: string): Date | null {
  const start = periodStart(period, now, timeZone);
  return start ? periodStart(period, new Date(start.getTime() - 1), timeZone) : null;
}
