/**
 * GET /admin/api/uploads/status?ids=a,b,…: the add form's photo tags (P6). The phone asks every
 * 2 s while one of its photos is being cleaned. proxy.ts lets /admin/api/* through without a login
 * redirect, so this route checks the session itself (under /admin, the session cookie's path).
 *
 *   401 no session · 400 a malformed id, or more than 40 · 200 [{ id, styleStatus }]
 *
 * Only the person's own uploads are answered; an upload a save has consumed is simply left out.
 * `styleStatus` is the one to show (effectiveStyleStatus): a PENDING the 2026-12-07 rule fails is
 * FAILED, and with no worker heartbeat every PENDING is FAILED at once.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { uploadStyles } from '@newlook/db/ai';
import { isWorkerAlive } from '@/lib/admin/ai';
import { getCurrentUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Five colours' worth of photos (8 each): more than any screen holds. */
const MAX_IDS = 40;
const noStore = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'session' }, { status: 401, headers: noStore });
  const ids = [
    ...new Set(
      (req.nextUrl.searchParams.get('ids') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  if (ids.length > MAX_IDS || !ids.every((id) => UUID.test(id))) {
    return NextResponse.json({ error: 'ids' }, { status: 400, headers: noStore });
  }
  return NextResponse.json(await uploadStyles(getDb(), user.id, ids, new Date(), await isWorkerAlive()), {
    headers: noStore,
  });
}
