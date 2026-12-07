/** startSuggestionsAction and startTranslationAction: the doors to an AI job (P6, Tasks 7–8, 10). */
vi.mock('server-only', () => ({}));

const h = vi.hoisted(() => ({
  user: null as { id: string; role: 'EDITOR' } | null,
  startSuggestions: vi.fn(),
  startTranslation: vi.fn(),
}));
vi.mock('@/lib/auth/current', () => ({ getCurrentUser: async () => h.user }));
vi.mock('@/lib/server/clients', () => ({ getDb: () => 'db' }));
vi.mock('@/lib/admin/ai', () => ({
  startSuggestions: h.startSuggestions,
  startTranslation: h.startTranslation,
}));
vi.mock('next/cache', () => ({ updateTag: vi.fn() }));
vi.mock('@/lib/site/warm-site', () => ({ warmSiteFor: vi.fn() }));

const ID = '0b6f3a52-8c1e-4f0e-9d7a-2a1c5e9b7f10';
const me = { id: 'user-1', role: 'EDITOR' as const };

beforeEach(() => {
  h.user = me;
  h.startSuggestions.mockReset();
  h.startSuggestions.mockResolvedValue({ jobId: 'job-1', queued: true });
  h.startTranslation.mockReset();
  h.startTranslation.mockResolvedValue({ jobId: 'job-2', queued: true });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

const action = async () => (await import('./actions')).startSuggestionsAction;

test('no session: login, and no job is made', async () => {
  h.user = null;
  expect(await (await action())([ID])).toEqual({ ok: false, reason: 'login' });
  expect(h.startSuggestions).not.toHaveBeenCalled();
});

test.each([
  ['not a list', ID],
  ['a number in the list', [ID, 7]],
  ['nothing', undefined],
  ['an object', { 0: ID }],
])('anything but a list of strings (%s) is an error, and no job is made', async (_, input) => {
  expect(await (await action())(input as unknown as string[])).toEqual({ ok: false, reason: 'error' });
  expect(h.startSuggestions).not.toHaveBeenCalled();
});

test('the ids go to startSuggestions with the person who is logged in', async () => {
  expect(await (await action())([ID])).toEqual({ ok: true, jobId: 'job-1' });
  expect(h.startSuggestions).toHaveBeenCalledExactlyOnceWith('db', me.id, [ID]);
});

test('uploads that are not theirs (null), or a database error, answer error', async () => {
  h.startSuggestions.mockResolvedValueOnce(null);
  expect(await (await action())([ID])).toEqual({ ok: false, reason: 'error' });
  h.startSuggestions.mockRejectedValueOnce(new Error('db down'));
  expect(await (await action())([ID])).toEqual({ ok: false, reason: 'error' });
});

test('with the worker or the queue down, the answer itself is the failure: no job to poll (2026-12-07)', async () => {
  h.startSuggestions.mockResolvedValueOnce({ jobId: 'job-1', queued: false });
  expect(await (await action())([ID])).toEqual({ ok: false, reason: 'unavailable' });
});

describe('startTranslationAction', () => {
  const translate = async () => (await import('./actions')).startTranslationAction;
  const source = { productId: ID };

  test('no session: login, and no job is made', async () => {
    h.user = null;
    expect(await (await translate())(source)).toEqual({ ok: false, reason: 'login' });
    expect(h.startTranslation).not.toHaveBeenCalled();
  });

  test('a job for the person, from the source as sent (startTranslation checks it)', async () => {
    expect(await (await translate())(source)).toEqual({ ok: true, jobId: 'job-2' });
    expect(h.startTranslation).toHaveBeenCalledExactlyOnceWith('db', me.id, source);
  });

  test('with the worker or the queue down, the answer itself is the failure (2026-12-07)', async () => {
    h.startTranslation.mockResolvedValueOnce({ jobId: 'job-2', queued: false });
    expect(await (await translate())(source)).toEqual({ ok: false, reason: 'unavailable' });
  });

  test('a source startTranslation refuses, or a database error, is an error', async () => {
    h.startTranslation.mockResolvedValueOnce(null);
    expect(await (await translate())(source)).toEqual({ ok: false, reason: 'error' });
    h.startTranslation.mockRejectedValueOnce(new Error('db down'));
    expect(await (await translate())(source)).toEqual({ ok: false, reason: 'error' });
  });
});
