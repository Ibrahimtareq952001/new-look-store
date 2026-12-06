import 'server-only';
import { periodStart } from '@newlook/core';
import { countWalkIns, getSettings } from '@newlook/db/admin';
import { getDb } from '@/lib/server/clients';

/** Today's walk-ins, from midnight in the shop's time zone. Callers check the session. */
export async function walkInsToday(): Promise<number> {
  const db = getDb();
  const { timezone } = await getSettings(db);
  return countWalkIns(db, periodStart('day', new Date(), timezone || 'Africa/Cairo'));
}
