/**
 * GET /admin/api/ai/jobs/[id]: the phone polls a suggestion or translation job it started.
 * proxy.ts lets /admin/api/* through without a login redirect, so this route checks the session
 * itself (under /admin, because the session cookie's path is /admin).
 *
 *   401 no session · 404 no such job, or another person's · 200 { status, result?, error? }
 *
 * `result` is what the worker stored, as is: a bare Suggestion or a bare AiTranslation.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { getJob } from '@newlook/db/ai';
import { getCurrentUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const noStore = { 'Cache-Control': 'no-store' };

export async function GET(_req: NextRequest, ctx: RouteContext<'/admin/api/ai/jobs/[id]'>) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'session' }, { status: 401, headers: noStore });
  const { id } = await ctx.params;
  const job = UUID.test(id) ? await getJob(getDb(), id) : null;
  if (!job || job.createdBy !== user.id) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
  }
  return NextResponse.json(
    {
      status: job.status,
      ...(job.status === 'DONE' ? { result: job.result } : {}),
      ...(job.status === 'FAILED' ? { error: job.error } : {}),
    },
    { headers: noStore },
  );
}
