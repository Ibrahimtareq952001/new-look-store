import type { Metadata } from 'next';
import { listSizeSystems } from '@newlook/db/admin';
import { requireUser } from '@/lib/auth/current';
import { getDb } from '@/lib/server/clients';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { copy } from '@/lib/admin/copy';
import styles from '../settings.module.css';
import { SizeSystems } from './SizeSystems';

// It checks the session first, so a navigation here blocks (see the layout).
export const instant = false;

export const metadata: Metadata = { title: `${copy.sizes.title} · لوحة التحكم` };

/** "أنظمة المقاسات": each system and its sizes in order; one in use can't change. */
export default async function SizeSystemsPage() {
  await requireUser(); // every admin page checks the session itself (see the layout)
  const systems = await listSizeSystems(getDb());
  return (
    <>
      <AdminHeader title={copy.sizes.title} back={{ href: '/admin/settings', label: copy.settings.title }} />
      <main className={styles.main}>
        <SizeSystems systems={systems.map(({ key, nameAr, values, inUse }) => ({ key, nameAr, values, inUse }))} />
      </main>
    </>
  );
}
