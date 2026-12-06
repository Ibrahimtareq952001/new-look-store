import { randomBytes } from 'node:crypto';
import { uploads, users } from '@newlook/db';
import { createTestDb, type TestDb } from '@newlook/db/test-utils';
import { eq } from 'drizzle-orm';
import { startStyleExpiry } from './expiry';

let t: TestDb;
let userId: string;

beforeAll(async () => {
  t = await createTestDb();
  const [u] = await t.db
    .insert(users)
    .values({ username: 'abdelrahman', name: 'عبدالرحمن', role: 'EDITOR', passwordHash: 'x' })
    .returning();
  userId = u!.id;
});
afterAll(async () => {
  await t.close();
});

const until = async (check: () => Promise<boolean>, ms = 5_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('timed out waiting');
};

async function pendingUpload(minutesAgo: number) {
  const k = randomBytes(6).toString('hex');
  const [u] = await t.db
    .insert(uploads)
    .values({
      userId,
      originalKey: `o/${k}.jpg`,
      publicKey: `p/${k}.webp`,
      width: 800,
      height: 1000,
      styleStatus: 'PENDING',
      stylePendingAt: new Date(Date.now() - minutesAgo * 60_000),
    })
    .returning();
  return u!.id;
}
const statusOf = async (id: string) =>
  (await t.db.select().from(uploads).where(eq(uploads.id, id)))[0]!.styleStatus;

describe('the style expiry timer', () => {
  it('the worker expires stale styling on a timer', async () => {
    const stale = await pendingUpload(11);
    const fresh = await pendingUpload(1);
    const logs: string[] = [];
    const timer = startStyleExpiry({ db: t.db, intervalMs: 50, log: (m) => logs.push(m) });
    try {
      await until(async () => (await statusOf(stale)) === 'FAILED');
      expect(await statusOf(fresh)).toBe('PENDING');
      expect(logs.join('\n')).toMatch(/1 upload/);
      // A photo that goes stale later is caught by a later run, not only the first.
      const later = await pendingUpload(11);
      await until(async () => (await statusOf(later)) === 'FAILED');
    } finally {
      timer.stop();
    }
  });

  it('an error is logged, never thrown, and the timer keeps going; stop() ends it', async () => {
    const logs: string[] = [];
    let calls = 0;
    const broken = {
      update: () => {
        calls++;
        throw new Error('db down');
      },
      transaction: () => {
        calls++;
        throw new Error('db down');
      },
    } as unknown as typeof t.db;
    const timer = startStyleExpiry({ db: broken, intervalMs: 20, log: (m) => logs.push(m) });
    await until(async () => calls >= 3);
    expect(logs.some((m) => m.includes('db down'))).toBe(true);
    timer.stop();
    const after = calls;
    await new Promise((r) => setTimeout(r, 100));
    expect(calls).toBe(after);
  });
});
