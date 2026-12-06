/** GET /admin/api/ai/jobs/[id]: the phone polls the job it started. */
import { NextRequest } from 'next/server';
import { users } from '@newlook/db';
import { createJob, failJob, finishJob, startJob } from '@newlook/db/ai';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';
import type { Suggestion } from '@newlook/core/ai';

vi.mock('server-only', () => ({}));

const h = vi.hoisted(() => ({
  db: undefined as unknown,
  user: null as { id: string; role: 'EDITOR' } | null,
}));
vi.mock('@/lib/auth/current', () => ({ getCurrentUser: async () => h.user }));
vi.mock('@/lib/server/clients', () => ({ getDb: () => h.db }));

let t: TestDb;
let me: { id: string; role: 'EDITOR' };
let other: { id: string; role: 'EDITOR' };

beforeAll(async () => {
  t = await createTestDb();
  h.db = t.db;
  const rows = await t.db
    .insert(users)
    .values([
      { username: 'abdelrahman', name: 'عبدالرحمن', role: 'EDITOR', passwordHash: 'x' },
      { username: 'other', name: 'تاني', role: 'EDITOR', passwordHash: 'x' },
    ])
    .returning({ id: users.id });
  me = { id: rows[0]!.id, role: 'EDITOR' };
  other = { id: rows[1]!.id, role: 'EDITOR' };
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => {
  h.user = me;
});

const suggestion: Suggestion = {
  nameAr: 'قميص أكسفورد',
  descriptionAr: null,
  typeKey: 'shirt',
  occasions: ['work'],
  colorNameAr: 'سماوي',
  materialAr: null,
  nameEn: 'Oxford shirt',
  descriptionEn: null,
  materialEn: null,
  colorNameEn: 'Sky blue',
};

async function read(id: string) {
  const { GET } = await import('./route');
  const res = await GET(new NextRequest(`http://localhost:3000/admin/api/ai/jobs/${id}`), {
    params: Promise.resolve({ id }),
  });
  return { status: res.status, cache: res.headers.get('cache-control'), body: await res.json() };
}

const aJob = (by: string) => createJob(t.db, by, 'SUGGEST', { kind: 'SUGGEST', keys: ['products/a.webp'] });

test('no session is 401', async () => {
  const { id } = await aJob(me.id);
  h.user = null;
  expect(await read(id)).toMatchObject({ status: 401, cache: 'no-store' });
});

test('a waiting job answers its status only', async () => {
  const { id } = await aJob(me.id);
  expect(await read(id)).toEqual({ status: 200, cache: 'no-store', body: { status: 'QUEUED' } });
  await startJob(t.db, id);
  expect((await read(id)).body).toEqual({ status: 'RUNNING' });
});

test('a done job answers the suggestion as stored, not wrapped', async () => {
  const { id } = await aJob(me.id);
  await startJob(t.db, id);
  await finishJob(t.db, id, suggestion);
  expect(await read(id)).toEqual({
    status: 200,
    cache: 'no-store',
    body: { status: 'DONE', result: suggestion },
  });
});

test('a failed job answers why', async () => {
  const { id } = await aJob(me.id);
  await failJob(t.db, id, 'bad_output');
  expect((await read(id)).body).toEqual({ status: 'FAILED', error: 'bad_output' });
});

test("someone else's job, an unknown id and a malformed id are 404", async () => {
  const { id } = await aJob(other.id);
  expect(await read(id)).toMatchObject({ status: 404, cache: 'no-store' });
  expect((await read('00000000-0000-4000-8000-000000000000')).status).toBe(404);
  expect((await read('not-a-uuid')).status).toBe(404);
});
