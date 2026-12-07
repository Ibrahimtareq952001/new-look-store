/**
 * GET /admin/api/ai/jobs/[id]: the phone polls a suggestion or translation job it started.
 * proxy.ts lets /admin/api/* through without a login redirect, so this route checks the session
 * itself (under /admin, because the session cookie's path is /admin).
 *
 *   401 no session · 404 no such job, or another person's · 200 { status, result?, error?, runningMs? }
 *
 * `result` is what the worker stored, as is: a bare Suggestion or a bare AiTranslation.
 * Server and phone agree on the limits (decision 2026-12-07): this read fails a job that the one
 * rule fails (checkJob: no worker heartbeat → `unavailable`, running past its limit → `timeout`, a
 * queue stalled for 10 minutes → `stalled`) and answers it FAILED. A RUNNING job also says how long it
 * has run (`runningMs`), so the phone's own give-up counts from the worker's start, not its own.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { checkJob, getJob } from '@newlook/db/ai';
import { isWorkerAlive } from '@/lib/admin/ai';
import { getCurrentUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const noStore = { 'Cache-Control': 'no-store' };

export async function GET(_req: NextRequest, ctx: RouteContext<'/admin/api/ai/jobs/[id]'>) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'session' }, { status: 401, headers: noStore });
  const { id } = await ctx.params;
  const owned = UUID.test(id) ? await getJob(getDb(), id) : null;
  if (!owned || owned.createdBy !== user.id) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
  }
  const open = owned.status === 'QUEUED' || owned.status === 'RUNNING';
  // A finished job is answered as stored: no Redis read for it.
  const job = open ? (await checkJob(getDb(), id, await isWorkerAlive(), new Date()))! : owned;
  return NextResponse.json(
    {
      status: job.status,
      ...(job.status === 'DONE' ? { result: job.result } : {}),
      ...(job.status === 'FAILED' ? { error: job.error } : {}),
      ...('runningMs' in job && job.runningMs !== null ? { runningMs: job.runningMs } : {}),
    },
    { headers: noStore },
  );
}
