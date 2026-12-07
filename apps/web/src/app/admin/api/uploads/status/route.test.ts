/** GET /admin/api/uploads/status?ids=…: the add form's photo tags (P6, preflight A22). */
import { randomBytes, randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { AI_QUEUE_STALL_MS, type StyleStatus } from '@newlook/core/ai';
import { uploads, users } from '@newlook/db';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';

vi.mock('server-only', () => ({}));

const h = vi.hoisted(() => ({
  db: undefined as unknown,
  user: null as { id: string; role: 'EDITOR' } | null,
  alive: true,
}));
vi.mock('@/lib/auth/current', () => ({ getCurrentUser: async () => h.user }));
vi.mock('@/lib/server/clients', () => ({ getDb: () => h.db }));
// The worker's heartbeat, as the route reads it from Redis.
vi.mock('@/lib/admin/ai', () => ({ isWorkerAlive: async () => ({ alive: h.alive }) }));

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
  h.alive = true;
});

async function upload(
  owner: { id: string },
  styleStatus: StyleStatus,
  stylePendingAt: Date | null = null,
): Promise<string> {
  const k = randomBytes(6).toString('hex');
  const [row] = await t.db
    .insert(uploads)
    .values({
      userId: owner.id,
      originalKey: `o/${k}.jpg`,
      publicKey: `p/${k}.webp`,
      width: 800,
      height: 1000,
      styleStatus,
      // A READY photo has its styled copy (the 0010 CHECK).
      styledKey: styleStatus === 'READY' ? `styled/${k}.webp` : null,
      stylePendingAt,
    })
    .returning({ id: uploads.id });
  return row!.id;
}

async function read(ids: string) {
  const { GET } = await import('./route');
  const res = await GET(new NextRequest(`http://localhost:3000/admin/api/uploads/status?ids=${ids}`));
  return { status: res.status, cache: res.headers.get('cache-control'), body: await res.json() };
}

test('without a session: 401, not stored', async () => {
  const id = await upload(me, 'READY');
  h.user = null;
  expect(await read(id)).toEqual({ status: 401, cache: 'no-store', body: { error: 'session' } });
});

test("each of the person's own uploads with the status to show; a stale PENDING is FAILED", async () => {
  const cleaning = await upload(me, 'PENDING', new Date());
  const stale = await upload(me, 'PENDING', new Date(Date.now() - AI_QUEUE_STALL_MS - 60_000));
  const ready = await upload(me, 'READY');
  const moved = await upload(me, 'COLOR_CHANGED');
  const theirs = await upload(other, 'READY');
  const gone = randomUUID();

  const res = await read([cleaning, stale, ready, moved, theirs, gone].join(','));
  expect(res.status).toBe(200);
  expect(res.cache).toBe('no-store');
  const byId = Object.fromEntries((res.body as { id: string; styleStatus: string }[]).map((r) => [r.id, r]));
  expect(byId).toEqual({
    [cleaning]: { id: cleaning, styleStatus: 'PENDING' },
    [stale]: { id: stale, styleStatus: 'FAILED' },
    [ready]: { id: ready, styleStatus: 'READY' },
    [moved]: { id: moved, styleStatus: 'COLOR_CHANGED' },
  });
});

test('no ids answers an empty list; a malformed id or too many ids is a 400', async () => {
  expect(await read('')).toEqual({ status: 200, cache: 'no-store', body: [] });
  expect((await read('not-a-uuid')).status).toBe(400);
  expect((await read(Array.from({ length: 41 }, () => randomUUID()).join(','))).status).toBe(400);
});

test('with no worker heartbeat, a photo still cleaning shows FAILED at once (decision 2026-12-07)', async () => {
  const cleaning = await upload(me, 'PENDING', new Date());
  const ready = await upload(me, 'READY');
  h.alive = false;
  expect((await read(`${cleaning},${ready}`)).body).toEqual(
    expect.arrayContaining([
      { id: cleaning, styleStatus: 'FAILED' },
      { id: ready, styleStatus: 'READY' },
    ]),
  );
});
