/** startSuggestionsAction: the add screen's door to a suggestion job (P6, Tasks 7–8). */
vi.mock('server-only', () => ({}));

const h = vi.hoisted(() => ({
  user: null as { id: string; role: 'EDITOR' } | null,
  startSuggestions: vi.fn(),
}));
vi.mock('@/lib/auth/current', () => ({ getCurrentUser: async () => h.user }));
vi.mock('@/lib/server/clients', () => ({ getDb: () => 'db' }));
vi.mock('@/lib/admin/ai', () => ({ startSuggestions: h.startSuggestions }));
vi.mock('next/cache', () => ({ updateTag: vi.fn() }));
vi.mock('@/lib/site/warm-site', () => ({ warmSiteFor: vi.fn() }));

const ID = '0b6f3a52-8c1e-4f0e-9d7a-2a1c5e9b7f10';
const me = { id: 'user-1', role: 'EDITOR' as const };

beforeEach(() => {
  h.user = me;
  h.startSuggestions.mockReset();
  h.startSuggestions.mockResolvedValue({ jobId: 'job-1' });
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
