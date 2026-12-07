/** confirmTranslationAction: "الترجمة لسه صح" on the edit screen (NLK-101, Task 17). */
import type { EditResult } from './actions';

vi.mock('server-only', () => ({}));

const h = vi.hoisted(() => ({
  user: null as { id: string; role: 'EDITOR' } | null,
  confirmTranslation: vi.fn(),
  restyle: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock('@/lib/auth/current', () => ({ getCurrentUser: async () => h.user }));
vi.mock('@/lib/server/clients', () => ({ getDb: () => 'db' }));
vi.mock('@/lib/admin/ai', () => ({ restyle: h.restyle }));
vi.mock('@newlook/db/admin', async (actual) => ({
  ...(await actual<typeof import('@newlook/db/admin')>()),
  confirmTranslation: h.confirmTranslation,
}));
vi.mock('next/cache', () => ({ updateTag: h.updateTag }));
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('@/lib/site/warm-site', () => ({ warmSiteFor: vi.fn() }));

const KEY = '0b6f3a52-8c1e-4f0e-9d7a-2a1c5e9b7f10';
/** What the screen showed: each stale field's English and the Arabic beside it. */
const SEEN = {
  fields: [{ field: 'nameEn' as const, en: 'Old shirt', ar: 'قميص جديد' }],
  colours: [{ variantId: KEY, en: 'White', ar: 'أبيض' }],
};
const me = { id: 'user-1', role: 'EDITOR' as const };

beforeEach(() => {
  h.user = me;
  h.confirmTranslation.mockReset();
  h.confirmTranslation.mockResolvedValue({ code: 'NL-0001' });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

const confirm = async () => (await import('./actions')).confirmTranslationAction;

test('no session: login, and nothing is written', async () => {
  h.user = null;
  expect(await (await confirm())('NL-0001', SEEN, KEY)).toEqual({ ok: false, reason: 'login' });
  expect(h.confirmTranslation).not.toHaveBeenCalled();
});

test('the person logged in confirms, with the press key', async () => {
  const ok: EditResult = { ok: true };
  expect(await (await confirm())('NL-0001', SEEN, KEY)).toEqual(ok);
  expect(h.confirmTranslation).toHaveBeenCalledExactlyOnceWith('db', me, 'NL-0001', SEEN, KEY);
});

test('a key that is not a string is left out', async () => {
  expect(await (await confirm())('NL-0001', SEEN, 7 as unknown as string)).toEqual({ ok: true });
  expect(h.confirmTranslation).toHaveBeenCalledExactlyOnceWith('db', me, 'NL-0001', SEEN, undefined);
});

test('a database error is an error', async () => {
  h.confirmTranslation.mockRejectedValueOnce(new Error('db down'));
  expect(await (await confirm())('NL-0001', SEEN, KEY)).toEqual({ ok: false, reason: 'error' });
});

test('what the screen showed goes as strings only; anything else is dropped', async () => {
  const odd = {
    fields: [{ field: 'nameEn', en: 7, ar: null }, { field: 'priceEn', en: 'x', ar: 'y' }, 'junk'],
    colours: { 0: 'not a list' },
  } as unknown as typeof SEEN;
  expect(await (await confirm())('NL-0001', odd, KEY)).toEqual({ ok: true });
  expect(h.confirmTranslation).toHaveBeenCalledExactlyOnceWith(
    'db',
    me,
    'NL-0001',
    { fields: [{ field: 'nameEn', en: '7', ar: '' }], colours: [] },
    KEY,
  );
});

test('the database no longer matches the screen: "changed", nothing more', async () => {
  const { TranslationChangedError } = await import('@newlook/db/admin');
  h.confirmTranslation.mockRejectedValueOnce(new TranslationChangedError());
  expect(await (await confirm())('NL-0001', SEEN, KEY)).toEqual({ ok: false, reason: 'changed' });
  expect(console.error).not.toHaveBeenCalled();
});

describe('restyleAction ("جرّب المعالجة تاني", decision 2026-12-07, 35110ee)', () => {
  const restyleAction = async () => (await import('./actions')).restyleAction;
  beforeEach(() => {
    h.restyle.mockReset();
    h.updateTag.mockReset();
  });

  test('with the worker down nothing was written: "unavailable", and the site is not touched', async () => {
    h.restyle.mockResolvedValueOnce({ code: null, queued: false });
    expect(await (await restyleAction())(KEY)).toEqual({ ok: false, reason: 'unavailable' });
    expect(h.updateTag).not.toHaveBeenCalled();
  });

  test('queued: ok; the add failing after the heartbeat was seen is "unavailable" too', async () => {
    h.restyle.mockResolvedValueOnce({ code: 'NL-0001', queued: true });
    expect(await (await restyleAction())(KEY)).toEqual({ ok: true });
    h.restyle.mockResolvedValueOnce({ code: 'NL-0001', queued: false });
    expect(await (await restyleAction())(KEY)).toEqual({ ok: false, reason: 'unavailable' });
  });
});
