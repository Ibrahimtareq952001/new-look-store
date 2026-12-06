/**
 * Is the site able to do its job: Postgres, Redis and the photo store answer. For an uptime
 * monitor or a compose healthcheck. The body says which part is down, never why.
 */
import { connection } from 'next/server';
import { HeadBucketCommand } from '@aws-sdk/client-s3';
import { sql } from 'drizzle-orm';
import { getDb, getRedis, getS3 } from '@/lib/server/clients';
import { runChecks } from '@/lib/server/health';

export async function GET() {
  await connection();
  const { ok, checks } = await runChecks({
    db: () => getDb().execute(sql`select 1`),
    redis: () => getRedis().ping(),
    s3: () => {
      const { s3, cfg } = getS3();
      return s3.send(new HeadBucketCommand({ Bucket: cfg.publicBucket }));
    },
  });
  return Response.json({ ok, checks }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
