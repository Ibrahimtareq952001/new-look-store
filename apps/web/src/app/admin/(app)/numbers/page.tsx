import type { Metadata } from 'next';
import Link from 'next/link';
import { periodStart, previousPeriodStart } from '@newlook/core';
import { countListedProducts, countWalkIns, getSettings } from '@newlook/db/admin';
import { requireUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { copy, num } from '@/lib/admin/copy';
import styles from './numbers.module.css';

// It checks the session first, so a navigation here blocks (see the layout).
export const instant = false;

export const metadata: Metadata = { title: `${copy.numbers.title} · لوحة التحكم` };

const PERIODS = [
  { key: 'week', label: copy.numbers.week },
  { key: 'month', label: copy.numbers.month },
  { key: 'all', label: copy.numbers.sinceLaunch },
] as const;
type Shown = (typeof PERIODS)[number]['key'];

/**
 * "الأرقام" (frozen AdminDashboard), with the numbers we have now (Choice 13): walk-ins and the
 * products on the site, for this week (from Saturday), this month and since launch. WhatsApp
 * messages, site visits and the most-asked pieces come with P7's analytics. The goal card waits
 * for the launch date. Its baseline (NLK-20, docs/decisions.md 2026-12-06): 2–3 customers a day
 * on ordinary days and 10–15 in seasons; "double" compares like with like (4–6 on ordinary days,
 * 20–30 in seasons). Until launch, "من الإطلاق" counts from the start.
 */
export default async function AdminNumbers({ searchParams }: PageProps<'/admin/numbers'>) {
  await requireUser();
  const raw = (await searchParams).p;
  const asked = Array.isArray(raw) ? raw[0] : raw;
  const period: Shown = PERIODS.some((x) => x.key === asked) ? (asked as Shown) : 'month';

  const db = getDb();
  const timeZone = (await getSettings(db)).timezone || 'Africa/Cairo';
  const now = new Date();
  const start = periodStart(period, now, timeZone);
  const before = previousPeriodStart(period, now, timeZone);
  const [walkIns, walkInsSinceBefore, listed, listedAdded] = await Promise.all([
    countWalkIns(db, start),
    before ? countWalkIns(db, before) : Promise.resolve(0),
    countListedProducts(db, null),
    start ? countListedProducts(db, start) : Promise.resolve(0),
  ]);
  const change = period === 'all' ? null : walkIns - (walkInsSinceBefore - walkIns);

  return (
    <>
      <AdminHeader title={copy.numbers.title} />
      <main className={styles.main}>
        <div role="tablist" aria-label={copy.numbers.period} className={styles.tabs}>
          {PERIODS.map((x) => (
            <Link
              key={x.key}
              href={`/admin/numbers?p=${x.key}`}
              role="tab"
              aria-selected={x.key === period}
              className={styles.tab}
              replace
            >
              {x.label}
            </Link>
          ))}
        </div>
        <div className={styles.tiles}>
          <Tile
            id="walk-ins"
            label={copy.numbers.walkIns}
            value={walkIns}
            line={period === 'all' || change === null ? null : copy.numbers.vsBefore(change, period)}
            up={change !== null && change > 0}
          />
          <Tile
            id="listed"
            label={copy.numbers.listed}
            value={listed}
            line={period === 'all' ? null : copy.numbers.addedIn(listedAdded, period)}
          />
        </div>
      </main>
    </>
  );
}

function Tile({
  id,
  label,
  value,
  line,
  up = false,
}: {
  id: string;
  label: string;
  value: number;
  line: string | null;
  up?: boolean;
}) {
  return (
    <section className={styles.tile} aria-labelledby={`tile-${id}`}>
      <h2 id={`tile-${id}`} className={styles.tileLabel}>
        {label}
      </h2>
      <data value={value} className={styles.tileValue}>
        {num(value)}
      </data>
      {line ? <p className={up ? `${styles.tileLine} ${styles.tileUp}` : styles.tileLine}>{line}</p> : null}
    </section>
  );
}
